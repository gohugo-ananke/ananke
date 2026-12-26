/**
 * Keeps the origin and the state of each translation.
 *
 * The records are in one JSON file per language in `data/ananke/localisation/`,
 * so the `i18n/` files stay plain Hugo translation files. One file per language
 * avoids merge conflicts between language branches. The documentation site
 * reads the same files through the theme's `data` mount.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  assertLanguage,
  type Catalogue,
  type Forms,
  hashForms,
  languageName,
  ROOT,
} from "./catalogue.ts";

/**
 * - `human`: a person translated the text.
 * - `ai`: AI or another machine translation wrote the text.
 * - `unknown`: old translation without reliable information about its origin.
 */
export type Method = "human" | "ai" | "unknown";

export interface Entry {
  /** `outdated`: the English text changed after the translation. */
  state: "translated" | "outdated" | "missing";
  method?: Method;
  /** GitHub user who translated the text, or who ran the translation tool. */
  translator?: string;
  /** GitHub user who checked a text that no person translated. */
  reviewer?: string;
  /** Fingerprint of the English text at the time of the translation. */
  source?: string;
  /** Fingerprint of the translation, to find unrecorded edits. */
  target?: string;
}

export interface LanguageStatus {
  language: string;
  name: string;
  entries: Record<string, Entry>;
}

export type Light = "green" | "yellow" | "red";

export interface Summary {
  language: string;
  name: string;
  light: Light;
  total: number;
  translated: number;
  /** Translated texts that a person wrote or checked. */
  verified: number;
  outdated: number;
  percentage: number;
  contributors: string[];
}

export function statusPath(language: string, root = ROOT): string {
  return join(
    root,
    "data/ananke/localisation",
    `${assertLanguage(language)}.json`,
  );
}

export function readStatus(language: string, root = ROOT): LanguageStatus {
  const path = statusPath(language, root);
  return existsSync(path)
    ? (JSON.parse(readFileSync(path, "utf8")) as LanguageStatus)
    : { language, name: languageName(language), entries: {} };
}

export function formatStatus(status: LanguageStatus): string {
  return `${JSON.stringify(status, null, 2)}\n`;
}

export function writeStatus(status: LanguageStatus, root = ROOT): void {
  const path = statusPath(status.language, root);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, formatStatus(status));
}

export function assertGitHubUser(user: string): string {
  if (!/^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/.test(user)) {
    throw new Error(`"${user}" is not a GitHub username.`);
  }
  return user;
}

/** Records that a text is translated now, from the current English text. */
export function translatedEntry(
  source: Forms,
  target: Forms,
  method: Method,
  translator: string,
): Entry {
  return {
    state: "translated",
    method,
    translator: assertGitHubUser(translator),
    source: hashForms(source),
    target: hashForms(target),
  };
}

export function isVerified(entry: Entry): boolean {
  return (
    entry.state === "translated" &&
    (entry.method === "human" || Boolean(entry.reviewer))
  );
}

export interface Reconciliation {
  status: LanguageStatus;
  /** Texts in the TOML file that differ from the recorded translation. */
  unrecorded: string[];
}

/**
 * Compares the records with the translation files. New English messages become
 * `missing` and changed ones make the translation `outdated`. A changed
 * translation keeps its old record and is reported, because this function
 * cannot know who wrote it.
 */
export function reconcile(
  current: LanguageStatus,
  source: Catalogue,
  target: Catalogue,
): Reconciliation {
  const unrecorded: string[] = [];
  const entries: Record<string, Entry> = {};
  for (const [key, english] of Object.entries(source)) {
    const text = target[key];
    const entry = current.entries[key];
    if (!text) {
      entries[key] = { state: "missing" };
    } else if (!entry?.target || entry.target !== hashForms(text)) {
      unrecorded.push(key);
      entries[key] = entry ?? { state: "missing" };
    } else {
      const state =
        entry.source === hashForms(english) ? "translated" : "outdated";
      entries[key] = { ...entry, state };
    }
  }
  return { status: { ...current, entries }, unrecorded };
}

export function summarise(status: LanguageStatus): Summary {
  const entries = Object.values(status.entries);
  const done = entries.filter((entry) => entry.state === "translated");
  const verified = done.filter(isVerified).length;
  const total = entries.length;
  const complete = total > 0 && done.length === total;
  return {
    language: status.language,
    name: status.name,
    light: !complete ? "red" : verified === total ? "green" : "yellow",
    total,
    translated: done.length,
    verified,
    outdated: entries.filter((entry) => entry.state === "outdated").length,
    // Round down, so that only a complete translation shows 100%.
    percentage: total ? Math.floor((done.length / total) * 100) : 0,
    contributors: [
      ...new Set(
        entries.flatMap((entry) =>
          [entry.translator, entry.reviewer].filter(
            (user): user is string => user !== undefined,
          ),
        ),
      ),
    ].sort((a, b) => a.localeCompare(b, "en")),
  };
}
