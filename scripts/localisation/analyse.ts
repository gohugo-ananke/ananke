#!/usr/bin/env node

/** Shows how much of the theme is translated for each language. */

import { parseArgs } from "node:util";
import {
  listLanguages,
  readCatalogue,
  SOURCE_LANGUAGE,
} from "./lib/catalogue.ts";
import { runCli } from "./lib/cli.ts";
import {
  type Entry,
  isVerified,
  type Light,
  readStatus,
  reconcile,
  summarise,
} from "./lib/status.ts";

const USAGE = `Usage: node scripts/localisation/analyse.ts [language] [options]

Without a language, show the status of all languages. With a language, also
show each text that needs work.

  green   All texts are translated, and a person wrote or checked each one.
  yellow  All texts are translated, but nobody checked some of them.
  red     Some translations are missing or outdated.

Options:
  --json      Print the data as JSON.
  -h, --help  Show this help.`;

const LIGHTS: Record<Light, string> = { green: "🟢", yellow: "🟡", red: "🔴" };

function describe(entry: Entry): string {
  if (entry.state === "missing") return "missing";
  const origin =
    entry.method === "ai"
      ? "AI translation"
      : entry.method === "unknown"
        ? "translation of unknown origin"
        : "translation";
  return `${entry.state === "outdated" ? "outdated" : "not checked"}: ${origin} by ${entry.translator}`;
}

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const all = listLanguages();
  const selected = positionals.length ? positionals : all;
  for (const language of selected) {
    if (!all.includes(language)) {
      throw new Error(`There is no translation file i18n/${language}.toml.`);
    }
  }

  const english = readCatalogue(SOURCE_LANGUAGE);
  const results = selected.map((language) => {
    const { status, unrecorded } = reconcile(
      readStatus(language),
      english,
      readCatalogue(language),
    );
    return { status, unrecorded, summary: summarise(status) };
  });

  if (values.json) {
    console.log(
      JSON.stringify(
        results.map(({ status, summary, unrecorded }) => ({
          ...summary,
          unrecorded,
          ...(positionals.length ? { entries: status.entries } : {}),
        })),
        null,
        2,
      ),
    );
    return;
  }

  for (const { status, summary, unrecorded } of results) {
    const { light, language, name, translated, total, percentage } = summary;
    console.log(
      [
        `${LIGHTS[light]} ${light.padEnd(6)}`,
        language.padEnd(6),
        name.padEnd(22),
        `${translated} of ${total}`.padStart(9),
        `${percentage}%`.padStart(5),
        `  ${summary.verified} checked by a person`,
        summary.outdated ? `, ${summary.outdated} outdated` : "",
        unrecorded.length ? `, ${unrecorded.length} not recorded` : "",
      ].join(" "),
    );
    if (!positionals.length) continue;
    for (const [key, entry] of Object.entries(status.entries)) {
      if (isVerified(entry) && !unrecorded.includes(key)) continue;
      const state = unrecorded.includes(key) ? "not recorded" : describe(entry);
      console.log(
        `    ${key.padEnd(20)} ${state}\n${" ".repeat(25)}English: ${english[key]?.["other"]}`,
      );
    }
  }
}

await runCli(main);
