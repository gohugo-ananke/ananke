import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./catalogue.ts";
import { assertGitHubUser } from "./status.ts";
import type { IgnoredText } from "./templates.ts";

/** Runs a command line tool and shows errors without a stack trace. */
export async function runCli(main: () => void | Promise<void>): Promise<void> {
  try {
    await main();
  } catch (error) {
    console.error(
      `Error: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}

export function readIgnoredTexts(): IgnoredText[] {
  // The list belongs to the tool, but a test can use its own theme directory.
  const path = join(ROOT, "scripts/localisation/ignore.json");
  return JSON.parse(readFileSync(path, "utf8")) as IgnoredText[];
}

/** The GitHub username from `--user`, Git, or the GitHub CLI. */
export function resolveGitHubUser(user: string | undefined): string {
  if (user) return assertGitHubUser(user.replace(/^@/, ""));
  for (const [command, ...args] of [
    ["git", "config", "--get", "github.user"],
    ["gh", "api", "user", "--jq", ".login"],
  ] as const) {
    const result = spawnSync(command, args, { encoding: "utf8" });
    const login = result.status === 0 ? result.stdout.trim() : "";
    if (login) return assertGitHubUser(login);
  }
  throw new Error("Cannot find your GitHub username. Add --user <username>.");
}
