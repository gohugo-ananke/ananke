/**
 * Finds visible texts and translation calls in Hugo templates.
 *
 * This is a small scanner, not a full HTML or Go template parser. It replaces
 * template actions with markers of the same length, so positions in the
 * scanned text are positions in the file.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

export interface Stray {
  line: number;
  /** Position of the text in the file. */
  start: number;
  end: number;
  text: string;
  /** For example `text`, `aria-label`, `template string`, or `script`. */
  place: string;
  /** True when `extract --write` can replace the text without help. */
  automatic: boolean;
}

export interface TranslationCall {
  key: string;
  line: number;
  /** The plain English text in `| compare.Default "..."`, if there is one. */
  fallback?: string;
}

interface Action {
  start: number;
  end: number;
  body: string;
}

/** Marks an action that prints a value, and an action that prints no text. */
const VALUE = "\uE000";
const CONTROL = "\uE001";

const VISIBLE_ATTRIBUTES =
  /(?<![\w-])(title|alt|aria-label|aria-description|aria-roledescription|placeholder)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const STRING = /"(?:\\.|[^"\\\n])*"|`[^`]*`/g;
const TRANSLATE = /(?:\blang\.Translate|\bi18n|(?<![\w.$])T)\s+/;

function findActions(source: string): Action[] {
  const actions: Action[] = [];
  let position = source.indexOf("{{");
  while (position >= 0) {
    let end: number;
    const comment = /^{{-?\s*\/\*/.exec(source.slice(position, position + 40));
    if (comment) {
      const close = source.indexOf("*/", position + comment[0].length);
      end = close < 0 ? -1 : source.indexOf("}}", close);
    } else {
      end = position + 2;
      while (end < source.length && !source.startsWith("}}", end)) {
        const character = source[end];
        if (character === '"' || character === "`") {
          end += 1;
          while (end < source.length && source[end] !== character) {
            if (character === '"' && source[end] === "\\") end += 1;
            end += 1;
          }
        }
        end += 1;
      }
    }
    if (end < 0 || end >= source.length) {
      throw new Error("A template action has no closing }}.");
    }
    end += 2;
    const body = source
      .slice(position + 2, end - 2)
      .replace(/^-\s/, "")
      .replace(/\s-$/, "")
      .trim();
    actions.push({ start: position, end, body });
    position = source.indexOf("{{", end);
  }
  return actions;
}

function isControl(body: string): boolean {
  return (
    /^(\/\*|(if|else|end|with|range|define|block|template|break|continue|return)\b)/.test(
      body,
    ) ||
    /^\$\w+\s*:?=/.test(body) ||
    // Partials print markup, and messages go to the build log.
    /^(partials?(\.\w+)?|warnf|warnidf|errorf|erroridf|fmt\.(Warn|Error)\w*)\b/.test(
      body,
    )
  );
}

function hasWords(text: string): boolean {
  const visible = text
    .replace(/&(#\d+|#x[\da-f]+|\w+);/gi, " ")
    .replaceAll(VALUE, " ");
  return /\p{L}{2,}/u.test(visible);
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#34;": '"',
    "&#39;": "'",
    "&apos;": "'",
  };
  return text.replace(/&(amp|lt|gt|quot|apos|#34|#39);/g, (entity) => {
    return named[entity] ?? entity;
  });
}

function unquote(literal: string): string {
  if (literal.startsWith("`")) return literal.slice(1, -1);
  try {
    return JSON.parse(literal) as string;
  } catch {
    return literal.slice(1, -1);
  }
}

/** Visible text in a Go string: a capital letter, and more than one word. */
function isProse(text: string): boolean {
  return (
    /^\p{Lu}\p{L}*[ ,]+.*\p{L}/su.test(text) &&
    // Go date layouts, such as "January 2, 2006".
    !/\b(2006|Jan(uary)?|Mon(day)?)\b/.test(text)
  );
}

export function scanTemplate(source: string): {
  strays: Stray[];
  calls: TranslationCall[];
} {
  const actions = findActions(source);
  const strays: Stray[] = [];
  const calls: TranslationCall[] = [];
  const lineAt = (position: number): number =>
    source.slice(0, position).split("\n").length;

  let masked = "";
  let previous = 0;
  for (const { start, end, body } of actions) {
    masked += source.slice(previous, start);
    masked += (isControl(body) ? CONTROL : VALUE).repeat(end - start);
    previous = end;
  }
  masked += source.slice(previous);

  const add = (start: number, raw: string, place: string): void => {
    const text = raw.trim();
    if (!hasWords(text)) return;
    const from = start + raw.indexOf(text);
    const end = from + text.length;
    const mixed = /[\uE000\uE001]/.test(text);
    const decoded = decodeEntities(text).replace(/\s+/g, " ");
    strays.push({
      line: lineAt(from),
      start: from,
      end,
      text: mixed ? source.slice(from, end) : decoded,
      place,
      automatic: !mixed && !/&\w+;|&#/.test(decoded),
    });
  };

  // Markup: walk over comments, scripts, styles, tags, and text.
  const markup =
    /<!--[\s\S]*?-->|<(script|style)\b(?:"[^"]*"|'[^']*'|[^'">])*>([\s\S]*?)<\/\1\s*>|<[!/]?[a-zA-Z](?:"[^"]*"|'[^']*'|[^'">])*>/g;
  let textStart = 0;
  const addText = (end: number): void => {
    let position = textStart;
    for (const part of masked.slice(textStart, end).split(/(\uE001+)/)) {
      if (!part.startsWith(CONTROL)) add(position, part, "text");
      position += part.length;
    }
  };
  for (const match of masked.matchAll(markup)) {
    addText(match.index);
    textStart = match.index + match[0].length;
    if (match[0].startsWith("<!--") || match[1] === "style") continue;
    if (match[1] === "script") {
      const script = match[2] ?? "";
      const offset = match.index + match[0].lastIndexOf(script);
      const assigned =
        /(?:\.(?:textContent|innerText|title|ariaLabel|placeholder)\s*=\s*|\balert\(\s*|setAttribute\(\s*["'](?:title|aria-label|placeholder)["']\s*,\s*)(["'])(.*?)\1/g;
      for (const found of script.matchAll(assigned)) {
        const text = found[2] ?? "";
        const from = offset + found.index + found[0].length - text.length - 1;
        if (!hasWords(text) || text.includes(VALUE)) continue;
        strays.push({
          line: lineAt(from),
          start: from,
          end: from + text.length,
          text,
          place: "script",
          automatic: false,
        });
      }
      continue;
    }
    const attributes = [...match[0].matchAll(VISIBLE_ATTRIBUTES)];
    if (
      /^<input\b/i.test(match[0]) &&
      /type="(submit|button|reset)"/.test(match[0])
    ) {
      attributes.push(...match[0].matchAll(/(?<![\w-])(value)="([^"]*)"/g));
    }
    for (const attribute of attributes) {
      const value = attribute[2] ?? attribute[3] ?? "";
      const from =
        match.index + attribute.index + attribute[0].length - value.length - 1;
      add(from, value, attribute[1] ?? "attribute");
    }
  }
  addText(masked.length);

  // Template actions: translation calls, and visible texts in Go strings.
  for (const { start, body } of actions) {
    if (body.startsWith("/*")) continue;
    const offset = source.indexOf(body, start);
    if (TRANSLATE.test(body)) {
      const call =
        /(?:\blang\.Translate|\bi18n|(?<![\w.$])T)\s+("(?:\\.|[^"\\])*"|`[^`]*`)(\s*\|\s*(?:compare\.Default|default)\s+("(?:\\.|[^"\\])*"|`[^`]*`))?/g;
      for (const match of body.matchAll(call)) {
        calls.push({
          key: unquote(match[1] ?? ""),
          line: lineAt(offset + match.index),
          ...(match[3] ? { fallback: unquote(match[3]) } : {}),
        });
      }
      continue;
    }
    if (
      /\b(warnf|warnidf|errorf|erroridf|fmt\.(Warn|Error)\w*|debug-cli)\b/.test(
        body,
      )
    ) {
      continue;
    }
    for (const match of body.matchAll(STRING)) {
      const text = unquote(match[0]);
      if (!isProse(text)) continue;
      const from = offset + match.index;
      strays.push({
        line: lineAt(from),
        start: from,
        end: from + match[0].length,
        text,
        place: "template string",
        automatic: false,
      });
    }
  }
  strays.sort((a, b) => a.start - b.start);
  return { strays, calls };
}

export interface IgnoredText {
  file: string;
  text: string;
  reason: string;
}

export interface TemplateReport {
  strays: (Stray & { file: string })[];
  calls: (TranslationCall & { file: string })[];
  /** Rules in `ignore.json` that match nothing anymore. */
  unusedIgnores: IgnoredText[];
}

export function listTemplates(root: string): string[] {
  return readdirSync(join(root, "layouts"), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".html"))
    .map((entry) =>
      relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"),
    )
    .sort();
}

export function scanTheme(
  root: string,
  ignored: readonly IgnoredText[],
): TemplateReport {
  const report: TemplateReport = { strays: [], calls: [], unusedIgnores: [] };
  const used = new Set<IgnoredText>();
  for (const file of listTemplates(root)) {
    let result: ReturnType<typeof scanTemplate>;
    try {
      result = scanTemplate(readFileSync(join(root, file), "utf8"));
    } catch (error) {
      throw new Error(`${file}: ${(error as Error).message}`);
    }
    for (const call of result.calls) report.calls.push({ ...call, file });
    for (const stray of result.strays) {
      const rule = ignored.find(
        (item) => item.file === file && item.text === stray.text,
      );
      if (rule) used.add(rule);
      else report.strays.push({ ...stray, file });
    }
  }
  report.unusedIgnores = ignored.filter((rule) => !used.has(rule));
  return report;
}
