#!/usr/bin/env node

/** Adds, records, and reviews translations, and keeps track of their origin. */

import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import {
  assertLanguage,
  type Catalogue,
  checkForms,
  type Forms,
  languageName,
  readCatalogue,
  requiredCategories,
  SOURCE_LANGUAGE,
  writeMessages,
} from "./lib/catalogue.ts";
import { resolveGitHubUser, runCli } from "./lib/cli.ts";
import {
  isVerified,
  type LanguageStatus,
  type Method,
  readStatus,
  reconcile,
  summarise,
  translatedEntry,
  writeStatus,
} from "./lib/status.ts";

const USAGE = `Usage: node scripts/localisation/translate.ts <language> [mode] [options]

Modes:
  (none)      Ask for each missing or outdated translation.
  --record    Record the changes that you made in i18n/<language>.toml.
  --review    Show each text that no person checked. Confirm or correct it.
  --ai        Translate all missing and outdated texts with Claude. This sends
              the English texts and the current translations to the Anthropic
              API, which costs money. Needs ANTHROPIC_API_KEY or "ant auth login".

Options:
  --machine      With --record: an AI or another machine translation tool wrote
                 the changes.
  --key <key>    Only this text. Repeat the option for more texts.
  --user <name>  Your GitHub username. Default: the "github.user" setting of
                 Git, or the user of the GitHub CLI.
  -h, --help     Show this help.

A new language starts with its first translation. Use the slug that sites use
as the language key, for example "da" or "pt-br".`;

type Question = (prompt: string) => Promise<string | undefined>;

/** Reads answers line by line, also from a pipe. Undefined means no more input. */
function openPrompt(): { ask: Question; close: () => void } {
  const input = createInterface({ input: process.stdin });
  const lines = input[Symbol.asyncIterator]();
  return {
    ask: async (prompt) => {
      process.stdout.write(prompt);
      const { value, done } = await lines.next();
      return done ? undefined : (value as string).trim();
    },
    close: () => input.close(),
  };
}

function show(key: string, source: Forms, target: Forms | undefined): void {
  console.log(`\n${key}`);
  for (const [category, text] of Object.entries(source)) {
    console.log(`  English (${category}): ${text}`);
  }
  for (const [category, text] of Object.entries(target ?? {})) {
    console.log(`  Current (${category}): ${text}`);
  }
}

/** Asks for all forms. Undefined: skip this text. */
async function askForms(
  ask: Question,
  language: string,
  key: string,
  source: Forms,
): Promise<Forms | undefined> {
  for (;;) {
    const forms: Forms = {};
    for (const category of requiredCategories(language, source)) {
      const answer = await ask(`  ${category} (empty to skip): `);
      if (!answer) return undefined;
      forms[category] = answer;
    }
    const problems = checkForms(language, key, source, forms);
    for (const { message } of problems) console.log(`  ${message}`);
    if (!problems.some(({ level }) => level === "error")) return forms;
  }
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      record: { type: "boolean", default: false },
      review: { type: "boolean", default: false },
      ai: { type: "boolean", default: false },
      machine: { type: "boolean", default: false },
      key: { type: "string", multiple: true, default: [] },
      user: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const [slug, ...extra] = positionals;
  if (!slug || extra.length) {
    throw new Error("Give one language, for example: translate.ts de");
  }
  if ([values.record, values.review, values.ai].filter(Boolean).length > 1) {
    throw new Error("Use only one of --record, --review, and --ai.");
  }
  if (values.machine && !values.record) {
    throw new Error("--machine requires --record.");
  }
  const language = assertLanguage(slug);
  if (language === SOURCE_LANGUAGE) {
    throw new Error(
      'English is the source language. Edit i18n/en.toml, then run "npm run i18n:sync".',
    );
  }

  const english = readCatalogue(SOURCE_LANGUAGE);
  const catalogue = readCatalogue(language);
  for (const key of values.key) {
    if (!english[key]) throw new Error(`There is no English text "${key}".`);
  }
  const reconciled = reconcile(readStatus(language), english, catalogue);
  const status: LanguageStatus = reconciled.status;
  const { unrecorded } = reconciled;
  if (unrecorded.length && !values.record) {
    throw new Error(
      `First record the changes in i18n/${language}.toml with --record: ${unrecorded.join(", ")}.`,
    );
  }
  const user = resolveGitHubUser(values.user);
  const selected = Object.keys(english).filter(
    (key) => !values.key.length || values.key.includes(key),
  );
  const open = selected.filter(
    (key) => status.entries[key]?.state !== "translated",
  );

  const save = (messages: Catalogue, method: Method): void => {
    writeMessages(language, messages);
    for (const [key, forms] of Object.entries(messages)) {
      const source = english[key];
      if (source) {
        status.entries[key] = translatedEntry(source, forms, method, user);
      }
    }
    writeStatus(status);
  };

  if (values.record) {
    const keys = selected.filter((key) => unrecorded.includes(key));
    const problems = keys.flatMap((key) =>
      checkForms(language, key, english[key] ?? {}, catalogue[key] ?? {}),
    );
    for (const { level, message } of problems) {
      console.log(`${level === "error" ? "Error" : "Warning"}: ${message}`);
    }
    if (problems.some(({ level }) => level === "error")) {
      throw new Error("Nothing was recorded. Correct the errors first.");
    }
    for (const key of keys) {
      status.entries[key] = translatedEntry(
        english[key] ?? {},
        catalogue[key] ?? {},
        values.machine ? "ai" : "human",
        user,
      );
    }
    writeStatus(status);
    console.log(`Recorded ${keys.length} translation(s) by ${user}.`);
  } else if (values.ai) {
    if (open.length) {
      const { translateWithClaude } = await import("./lib/ai.ts");
      const messages = await translateWithClaude({
        language,
        english,
        existing: catalogue,
        keys: open,
      });
      save(messages, "ai");
      const failed = open.filter((key) => !messages[key]);
      console.log(`Added ${Object.keys(messages).length} AI translation(s).`);
      if (failed.length) {
        throw new Error(`No usable translation for ${failed.join(", ")}.`);
      }
    } else {
      console.log("There is nothing to translate.");
    }
  } else {
    const keys = values.review
      ? selected.filter((key) => {
          const entry = status.entries[key];
          return entry && entry.state !== "missing" && !isVerified(entry);
        })
      : open;
    const { ask, close } = openPrompt();
    for (const key of keys) {
      const source = english[key] ?? {};
      const target = catalogue[key];
      show(key, source, target);
      if (target) {
        const answer = await ask("  [c]onfirm, [e]dit, [s]kip, or [q]uit? ");
        if (answer === undefined || answer === "q") break;
        const entry = status.entries[key];
        if (answer === "c" && entry) {
          status.entries[key] = {
            ...translatedEntry(
              source,
              target,
              entry.method ?? "unknown",
              entry.translator ?? user,
            ),
            reviewer: user,
          };
          writeStatus(status);
          continue;
        }
        if (answer !== "e") continue;
      }
      const forms = await askForms(ask, language, key, source);
      // Save each answer, so that an interruption loses nothing.
      if (forms) save({ [key]: forms }, "human");
    }
    close();
    if (!keys.length) console.log("There is nothing to do.");
  }

  const { light, translated, total, percentage, verified } = summarise(status);
  console.log(
    `\n${languageName(language)}: ${translated} of ${total} (${percentage}%) translated, ${verified} checked by a person, ${light}.`,
  );
}

await runCli(main);
