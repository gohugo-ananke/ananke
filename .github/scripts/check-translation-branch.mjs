#!/usr/bin/env node
/**
 * Checks that a translation branch, `i18n/<language>-updates`, changes only
 * the files of its language. Reads the branch name from the HEAD_REF
 * environment variable, and the changed files from the pull request's merge
 * commit. Other branches always pass.
 */
import { execFileSync } from "node:child_process";

/**
 * @param {string} branch Source branch of the pull request.
 * @param {string[]} files Changed files.
 * @returns {string[]} Problems; empty when the branch is correct.
 */
export function checkTranslationBranch(branch, files) {
  if (!branch.startsWith("i18n/")) return [];
  const language = /^i18n\/([a-z]{2,3}(?:-[a-z0-9]{2,8})*)-updates$/.exec(
    branch,
  )?.[1];
  if (!language) {
    return [
      `Name the branch "i18n/<language>-updates", for example "i18n/de-updates". Current name: "${branch}".`,
    ];
  }
  if (language === "en") {
    return [
      "English is the source language. Change its texts in a feat/ or fix/ branch.",
    ];
  }
  const allowed = [
    `i18n/${language}.toml`,
    `data/ananke/localisation/${language}.json`,
  ];
  return files
    .filter((file) => !allowed.includes(file))
    .map(
      (file) =>
        `"${file}" does not belong to the language "${language}". Move this change to another branch.`,
    );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // The first parent of the merge commit is the target branch.
  const files = execFileSync("git", ["diff", "--name-only", "HEAD^1", "HEAD"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
  const problems = checkTranslationBranch(process.env.HEAD_REF || "", files);
  for (const problem of problems) console.error(`::error::${problem}`);
  process.exit(problems.length ? 1 : 0);
}
