/**
 * Reads and writes the Hugo translation files in `i18n/`.
 *
 * The files stay normal Hugo translation files. Writing changes only the table
 * of one message, so comments and the order of the other messages stay.
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import TOML from "@iarna/toml";

/** Plural category to text, for example `{ one: "...", other: "..." }`. */
export type Forms = Record<string, string>;
/** Message key to its forms. */
export type Catalogue = Record<string, Forms>;

export const SOURCE_LANGUAGE = "en";
export const PLURAL_CATEGORIES = [
  "zero",
  "one",
  "two",
  "few",
  "many",
  "other",
] as const;

export const ROOT = resolve(
  process.env["ANANKE_I18N_ROOT"] ??
    join(dirname(fileURLToPath(import.meta.url)), "../../.."),
);

const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/;

export function assertLanguage(language: string): string {
  if (!LANGUAGE_PATTERN.test(language)) {
    throw new Error(
      `"${language}" is not a language slug. Use lower case, for example "de" or "zh-tw".`,
    );
  }
  return language;
}

export function cataloguePath(language: string, root = ROOT): string {
  return join(root, "i18n", `${assertLanguage(language)}.toml`);
}

/** All languages with a translation file, without English. */
export function listLanguages(root = ROOT): string[] {
  return readdirSync(join(root, "i18n"))
    .filter((file) => file.endsWith(".toml"))
    .map((file) => file.slice(0, -".toml".length))
    .filter((language) => language !== SOURCE_LANGUAGE)
    .sort();
}

export function parseCatalogue(source: string): Catalogue {
  const catalogue: Catalogue = {};
  for (const [key, value] of Object.entries(TOML.parse(source))) {
    const table = typeof value === "string" ? { other: value } : value;
    // Hugo also reads other spellings, nested tables, and own delimiters. The
    // checks do not see those, so they are errors and not only ignored.
    if (typeof table !== "object" || table === null || Array.isArray(table)) {
      throw new Error(`The message "${key}" is not a table with texts.`);
    }
    for (const [name, text] of Object.entries(table)) {
      if (
        !(PLURAL_CATEGORIES as readonly string[]).includes(name) ||
        typeof text !== "string"
      ) {
        throw new Error(`The message "${key}" has an unknown entry "${name}".`);
      }
    }
    const forms: Forms = {};
    for (const category of PLURAL_CATEGORIES) {
      const text = (table as Record<string, unknown>)[category];
      // Hugo prints nothing for an empty text, so it is not a translation.
      if (typeof text === "string" && text.trim()) forms[category] = text;
    }
    if (Object.keys(forms).length) catalogue[key] = forms;
  }
  return catalogue;
}

export function readCatalogue(language: string, root = ROOT): Catalogue {
  const path = cataloguePath(language, root);
  return existsSync(path) ? parseCatalogue(readFileSync(path, "utf8")) : {};
}

/** Returns the TOML source with one message added or replaced. */
export function setMessage(source: string, key: string, forms: Forms): string {
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(key)) {
    throw new Error(`"${key}" is not a valid message key.`);
  }
  const body = PLURAL_CATEGORIES.filter((category) => forms[category]).map(
    (category) => `${category} = ${JSON.stringify(forms[category])}`,
  );
  if (!body.length) throw new Error(`The message "${key}" has no text.`);
  const block = [`[${key}]`, ...body];

  const lines = source.split("\n");
  const start = lines.findIndex((line) => line.trim() === `[${key}]`);
  if (start < 0) {
    const text = source.trimEnd();
    return `${text}${text ? "\n\n" : ""}${block.join("\n")}\n`;
  }
  let end = start + 1;
  while (end < lines.length && !/^\s*\[/.test(lines[end] ?? "")) end += 1;
  // Keep comments and blank lines; replace only the text lines.
  const rest = lines
    .slice(start + 1, end)
    .filter((line) => !/^\s*(zero|one|two|few|many|other)\s*=/.test(line));
  lines.splice(start, end - start, ...block, ...rest);
  const result = lines.join("\n");
  // A multi-line string cannot be replaced line by line. Never write a file
  // that says something else than intended.
  const written = parseCatalogue(result)[key] ?? {};
  if (hashForms(written) !== hashForms(forms)) {
    throw new Error(`Cannot update "${key}" safely. Edit the file by hand.`);
  }
  return result;
}

export function writeMessages(
  language: string,
  messages: Catalogue,
  root = ROOT,
): void {
  const path = cataloguePath(language, root);
  let source = existsSync(path) ? readFileSync(path, "utf8") : "";
  for (const [key, forms] of Object.entries(messages)) {
    source = setMessage(source, key, forms);
  }
  writeFileSync(path, source);
}

/** Short fingerprint of a message, to find changed texts. */
export function hashForms(forms: Forms): string {
  const entries = PLURAL_CATEGORIES.filter((category) => forms[category]).map(
    (category) => [category, forms[category]],
  );
  return createHash("sha256")
    .update(JSON.stringify(entries))
    .digest("hex")
    .slice(0, 12);
}

const PLACEHOLDER = /{{-?\s*\.(\w+(?:\.\w+)*)\s*-?}}/g;

/** Names of the template values in a text: `{{ .Title }}` gives `Title`. */
export function placeholders(text: string): string[] {
  const names = [...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? "");
  return [...new Set(names)].sort();
}

/** `no` is an alias of Norwegian Bokmål that plural data does not contain. */
function pluralLocale(language: string): string {
  return language === "no" ? "nb" : language;
}

/**
 * Plural categories that a translation needs. English messages without a
 * singular form need only `other`.
 */
export function requiredCategories(language: string, source: Forms): string[] {
  if (Object.keys(source).length < 2) return ["other"];
  const { pluralCategories } = new Intl.PluralRules(
    pluralLocale(language),
  ).resolvedOptions();
  return PLURAL_CATEGORIES.filter(
    (category) =>
      pluralCategories.includes(category) &&
      // In Romance languages, "many" is only for counts of a million or more.
      !(category === "many" && /^(ca|es|fr|it|pt)\b/.test(language)),
  );
}

export function languageName(language: string): string {
  return (
    new Intl.DisplayNames(["en"], { type: "language" }).of(language) ?? language
  );
}

export interface Problem {
  level: "error" | "warning";
  message: string;
}

/** Checks the texts of one translated message against the English message. */
export function checkForms(
  language: string,
  key: string,
  source: Forms,
  target: Forms,
): Problem[] {
  const problems: Problem[] = [];
  const known = new Set(Object.values(source).flatMap(placeholders));
  for (const [category, text] of Object.entries(target)) {
    const unknown = placeholders(text).filter((name) => !known.has(name));
    if (unknown.length) {
      problems.push({
        level: "error",
        message: `${language}/${key} (${category}): unknown placeholder ${unknown.join(", ")}.`,
      });
    }
    // Hugo runs each text as a template, so a translation must not add code.
    if (/{{|}}/.test(text.replace(PLACEHOLDER, ""))) {
      problems.push({
        level: "error",
        message: `${language}/${key} (${category}): only placeholders such as {{ .Title }} are allowed.`,
      });
    }
  }
  if (!target["other"]) {
    problems.push({
      level: "error",
      message: `${language}/${key}: the form "other" is missing.`,
    });
  } else {
    const used = placeholders(target["other"]);
    const lost = placeholders(source["other"] ?? "").filter(
      (name) => !used.includes(name),
    );
    if (lost.length) {
      problems.push({
        level: "warning",
        message: `${language}/${key}: does not use the placeholder ${lost.join(", ")}.`,
      });
    }
  }
  const missing = requiredCategories(language, source).filter(
    (category) => category !== "other" && !target[category],
  );
  if (missing.length) {
    problems.push({
      level: "warning",
      message: `${language}/${key}: no plural form for ${missing.join(", ")}; Hugo uses "other".`,
    });
  }
  return problems;
}
