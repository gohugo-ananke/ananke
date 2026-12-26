#!/usr/bin/env node

/**
 * Records the translations of another Git commit, for example the head of a
 * pull request that somebody made in the browser.
 *
 * The commit can come from anybody, so this script reads its files only as
 * data. It never checks out the commit and never runs its code.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  assertLanguage,
  parseCatalogue,
  ROOT,
  SOURCE_LANGUAGE,
} from "./lib/catalogue.ts";
import { runCli } from "./lib/cli.ts";
import { assertGitHubUser } from "./lib/status.ts";

const USAGE = `Usage: node scripts/localisation/record-branch.ts --head <commit> --user <name> [--machine]

Copy the translations of one language from another commit into the working tree,
and record them. The workflow "Record translations" uses this script.

Options:
  --head <commit>  Commit with the translations.
  --user <name>    GitHub username of the translator.
  --machine        AI or another machine translation tool wrote the texts.
  -h, --help       Show this help.`;

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
}

function main(): void {
  const { values } = parseArgs({
    options: {
      head: { type: "string" },
      user: { type: "string" },
      machine: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  if (!values.head || !values.user) {
    throw new Error("Give --head and --user. See --help.");
  }
  const user = assertGitHubUser(values.user);
  const head = git(
    "rev-parse",
    "--verify",
    "--end-of-options",
    `${values.head}^{commit}`,
  ).trim();
  const base = git("merge-base", "HEAD", head).trim();

  const changes = git("diff", "--no-renames", "--name-status", "-z", base, head)
    .split("\0")
    .filter(Boolean);
  const files: string[] = [];
  for (let i = 0; i < changes.length; i += 2) {
    const file = changes[i + 1] ?? "";
    if (changes[i] === "D") throw new Error(`The change deletes "${file}".`);
    files.push(file);
  }
  const languages = files.flatMap(
    (file) => /^i18n\/([^/]+)\.toml$/.exec(file)?.[1] ?? [],
  );
  const [slug] = languages;
  if (!slug || languages.length > 1) {
    throw new Error(
      `The change must contain one language file, but it contains ${languages.length}.`,
    );
  }
  const language = assertLanguage(slug);
  if (language === SOURCE_LANGUAGE) {
    throw new Error("The change edits the English source texts.");
  }
  const allowed = [
    `i18n/${language}.toml`,
    `data/ananke/localisation/${language}.json`,
  ];
  const other = files.filter((file) => !allowed.includes(file));
  if (other.length) {
    throw new Error(`The change also edits other files: ${other.join(", ")}.`);
  }
  // Copying a complete file must not undo a newer change of the same file.
  if (git("diff", "--name-only", base, "HEAD", "--", ...allowed).trim()) {
    throw new Error(
      `The language "${language}" changed after this branch started. Update the branch first.`,
    );
  }

  // The records of the commit are not used: they could name a false translator
  // or reviewer. All changed texts get the values of --user and --machine.
  const catalogue = `i18n/${language}.toml`;
  const content = git("show", `${head}:${catalogue}`);
  parseCatalogue(content);
  writeFileSync(join(ROOT, catalogue), content);
  if (files.length > 1) {
    console.log("Ignored the translation records of the other commit.");
  }

  const tool = join(dirname(fileURLToPath(import.meta.url)), "translate.ts");
  const result = spawnSync(
    process.execPath,
    [
      tool,
      language,
      "--record",
      "--user",
      user,
      ...(values.machine ? ["--machine"] : []),
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0) throw new Error("The translations have errors.");

  const output = process.env["GITHUB_OUTPUT"];
  if (output) appendFileSync(output, `language=${language}\n`);
}

await runCli(main);
