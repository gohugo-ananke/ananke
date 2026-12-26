#!/usr/bin/env node

/**
 * Finds visible texts in the templates and moves them to `i18n/en.toml`.
 *
 * The replacement keeps the English text as a fallback. Hugo falls back to the
 * default language of the site, not to English, so a site in another language
 * would show nothing for a text that is not translated yet.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  type Catalogue,
  listLanguages,
  ROOT,
  readCatalogue,
  SOURCE_LANGUAGE,
  writeMessages,
} from "./lib/catalogue.ts";
import { readIgnoredTexts, runCli } from "./lib/cli.ts";
import { readStatus, reconcile, writeStatus } from "./lib/status.ts";
import { scanTheme } from "./lib/templates.ts";

const USAGE = `Usage: node scripts/localisation/extract.ts [options]

List the visible texts in layouts/ that are not translatable. With --write,
move them to i18n/en.toml and put translation calls in the templates.

Options:
  --write        Change the files.
  --file <path>  Only this template, for example layouts/404.html.
  --text <text>  Only this text.
  --key <key>    Key for the text. Requires --text. Default: made from the text.
  -h, --help     Show this help.`;

function makeKey(text: string): string {
  const words = text
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .slice(0, 5);
  const key = words
    .map((word, index) =>
      index ? word.charAt(0).toUpperCase() + word.slice(1) : word,
    )
    .join("");
  return /^[a-z]/.test(key) ? key : `text${key}`;
}

/** An existing key with the same English text, or a new unused key. */
function selectKey(
  text: string,
  requested: string | undefined,
  english: Catalogue,
  reserved: ReadonlySet<string>,
): string {
  const same = ([, forms]: [string, Record<string, string>]): boolean =>
    Object.keys(forms).length === 1 && forms["other"] === text;
  if (requested) {
    const forms = english[requested];
    if (forms ? !same([requested, forms]) : reserved.has(requested)) {
      throw new Error(`The key "${requested}" already has another text.`);
    }
    return requested;
  }
  const existing = Object.entries(english).find(same);
  if (existing) return existing[0];
  const base = makeKey(text);
  let key = base;
  for (let i = 2; english[key] || reserved.has(key); i += 1)
    key = `${base}${i}`;
  return key;
}

function goString(text: string): string {
  return /["\\]/.test(text) && !text.includes("`")
    ? `\`${text}\``
    : JSON.stringify(text);
}

function main(): void {
  const { values } = parseArgs({
    options: {
      write: { type: "boolean", default: false },
      file: { type: "string" },
      text: { type: "string" },
      key: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  if (values.key && !values.text) throw new Error("--key requires --text.");

  const strays = scanTheme(ROOT, readIgnoredTexts()).strays.filter(
    (stray) =>
      (!values.file || stray.file === values.file) &&
      (!values.text || stray.text === values.text),
  );
  if (!strays.length) {
    console.log("There are no stray texts.");
    return;
  }

  const english = readCatalogue(SOURCE_LANGUAGE);
  // Old translation files can contain keys that English does not have. A new
  // text must not get an old translation with another meaning.
  const reserved = new Set(
    listLanguages().flatMap((language) => Object.keys(readCatalogue(language))),
  );
  const added: Catalogue = {};
  const manual: typeof strays = [];
  const replacements = new Map<
    string,
    { start: number; end: number; call: string }[]
  >();
  for (const stray of strays) {
    const { file, line, text, place, start, end } = stray;
    if (!stray.automatic) {
      manual.push(stray);
      continue;
    }
    const key = selectKey(text, values.key, english, reserved);
    if (!english[key]) {
      english[key] = { other: text };
      added[key] = { other: text };
    }
    const call = `{{ lang.Translate "${key}" | compare.Default ${goString(text)} }}`;
    replacements.set(file, [
      ...(replacements.get(file) ?? []),
      { start, end, call },
    ]);
    console.log(
      `${values.write ? "Moved" : "Can move"} ${file}:${line} (${place}): "${text}" → ${key}`,
    );
  }

  if (values.write && replacements.size) {
    writeMessages(SOURCE_LANGUAGE, added);
    for (const [file, items] of replacements) {
      const path = join(ROOT, file);
      let source = readFileSync(path, "utf8");
      // From the end, so that the earlier positions stay correct.
      for (const { start, end, call } of items.sort(
        (a, b) => b.start - a.start,
      )) {
        source = source.slice(0, start) + call + source.slice(end);
      }
      writeFileSync(path, source);
    }
    for (const language of listLanguages()) {
      const { status } = reconcile(
        readStatus(language),
        english,
        readCatalogue(language),
      );
      writeStatus(status);
    }
  }

  for (const { file, line, place, text } of manual) {
    console.log(`Change by hand ${file}:${line} (${place}): ${text}`);
  }
  if (manual.length) {
    console.log(
      'These texts contain template values or are inside code. See "Texts that need a manual change" in scripts/localisation/README.md.',
    );
  }
  if (!values.write && replacements.size) {
    console.log("No file was changed. Add --write to move the texts.");
  }
}

await runCli(main);
