#!/usr/bin/env node

/**
 * Synchronises the translation records with the templates and `i18n/` files,
 * or checks that everything is synchronised (`--check`, used in CI).
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  checkForms,
  hashForms,
  listLanguages,
  type Problem,
  ROOT,
  readCatalogue,
  SOURCE_LANGUAGE,
} from "./lib/catalogue.ts";
import { readIgnoredTexts, runCli } from "./lib/cli.ts";
import {
  formatStatus,
  readStatus,
  reconcile,
  statusPath,
  writeStatus,
} from "./lib/status.ts";
import { scanTheme } from "./lib/templates.ts";

const USAGE = `Usage: node scripts/localisation/sync.ts [options]

Update the translation records after a change of the English texts: new texts
become "missing", and translations of changed texts become "outdated".

Options:
  --check            Change nothing. Exit with status 1 if there are stray
                     texts in the templates, unknown keys, unrecorded
                     translations, or old records.
  --unchanged <key>  The new English text of this key has the same meaning, for
                     example after a spelling correction. Its translations stay
                     valid. Repeat the option for more keys.
  -h, --help         Show this help.`;

function checkTemplates(problems: Problem[]): void {
  const english = readCatalogue(SOURCE_LANGUAGE);
  const report = scanTheme(ROOT, readIgnoredTexts());
  for (const { file, line, place, text } of report.strays) {
    problems.push({
      level: "error",
      message: `${file}:${line}: stray ${place} "${text}". Run "npm run i18n:extract".`,
    });
  }
  for (const { file, line, key, fallback } of report.calls) {
    const message = english[key];
    if (!message) {
      problems.push({
        level: "error",
        message: `${file}:${line}: the key "${key}" is not in i18n/${SOURCE_LANGUAGE}.toml.`,
      });
    } else if (fallback !== undefined && fallback !== message["other"]) {
      problems.push({
        level: "error",
        message: `${file}:${line}: the fallback of "${key}" differs from i18n/${SOURCE_LANGUAGE}.toml.`,
      });
    }
  }
  const used = new Set(report.calls.map((call) => call.key));
  for (const key of Object.keys(english).filter((name) => !used.has(name))) {
    problems.push({
      level: "warning",
      message: `${SOURCE_LANGUAGE}/${key}: no template uses this text.`,
    });
  }
  for (const { file, text } of report.unusedIgnores) {
    problems.push({
      level: "warning",
      message: `ignore.json: "${text}" is not in ${file} anymore.`,
    });
  }
}

function main(): void {
  const { values } = parseArgs({
    options: {
      check: { type: "boolean", default: false },
      unchanged: { type: "string", multiple: true, default: [] },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  if (values.check && values.unchanged.length) {
    throw new Error("--check changes nothing, so do not use --unchanged.");
  }
  const english = readCatalogue(SOURCE_LANGUAGE);
  for (const key of values.unchanged) {
    if (!english[key]) throw new Error(`There is no English text "${key}".`);
  }

  const problems: Problem[] = [];
  checkTemplates(problems);

  const languages = listLanguages();
  let updated = 0;
  for (const language of languages) {
    const catalogue = readCatalogue(language);
    const current = readStatus(language);
    for (const key of values.unchanged) {
      const entry = current.entries[key];
      const source = english[key];
      if (entry?.source && source) entry.source = hashForms(source);
    }
    const { status, unrecorded } = reconcile(current, english, catalogue);
    for (const key of unrecorded) {
      problems.push({
        level: "error",
        message: `${language}/${key}: this translation has no current record. Run "npm run i18n:translate -- ${language} --record".`,
      });
    }
    for (const [key, forms] of Object.entries(catalogue)) {
      const source = english[key];
      if (source) problems.push(...checkForms(language, key, source, forms));
    }
    const obsolete = Object.keys(catalogue).filter((key) => !english[key]);
    if (obsolete.length) {
      problems.push({
        level: "warning",
        message: `${language}: the theme does not use ${obsolete.join(", ")}.`,
      });
    }
    const path = statusPath(language);
    const saved = existsSync(path) ? readFileSync(path, "utf8") : "";
    if (saved === formatStatus(status)) continue;
    updated += 1;
    if (values.check) {
      problems.push({
        level: "error",
        message: `${language}: the translation record is old. Run "npm run i18n:sync".`,
      });
    } else {
      writeStatus(status);
    }
  }

  const directory = join(ROOT, "data/ananke/localisation");
  const records = existsSync(directory) ? readdirSync(directory) : [];
  for (const file of records) {
    if (!languages.includes(file.replace(/\.json$/, ""))) {
      problems.push({
        level: "error",
        message: `data/ananke/localisation/${file} has no translation file. Delete it.`,
      });
    }
  }

  const errors = problems.filter(({ level }) => level === "error");
  for (const { level, message } of problems) {
    if (level === "error") console.error(`Error: ${message}`);
    else console.warn(`Warning: ${message}`);
  }
  if (!values.check) console.log(`Updated ${updated} translation record(s).`);
  if (errors.length) {
    console.error(`Found ${errors.length} localisation error(s).`);
    process.exitCode = 1;
  } else {
    console.log("The translations are synchronised.");
  }
}

await runCli(main);
