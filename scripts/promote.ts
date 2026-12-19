#!/usr/bin/env node

/**
 * Promotes `development` to `main` with a fast-forward push, or syncs
 * `development` with `main` after a release.
 *
 * A fast-forward keeps the same commits on both branches. GitHub's "Rebase and
 * merge" always creates new commits, so the branches would drift apart after
 * every promotion. This script never force-pushes: when a fast-forward is not
 * possible, it stops and explains why.
 *
 * The same script exists in gohugo-ananke/ananke and
 * gohugo-ananke/documentation. Keep both copies identical.
 */

import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

const USAGE = `Usage: node scripts/promote.ts [options]

Without options, push development to main as a fast-forward, after the CI
checks of the development head have passed.

Options:
  --sync-development  Push main to development as a fast-forward instead,
                      for example after a release commit on main.
  --allow-no-checks   Continue when the development head has no CI checks at
                      all. Only for repositories without CI on development.
                      Pending or failed checks still stop the promotion.
  --dry-run           Show what would happen; push nothing.
  --remote <name>     Git remote to use (default: origin). It must point to
                      a GitHub repository.
  -h, --help          Show this help.`;

const MAIN = "main";
const DEVELOPMENT = "development";

/** Check run conclusions that do not block a promotion. */
const PASSING_CONCLUSIONS = new Set(["success", "neutral", "skipped"]);

interface CommandResult {
  status: number;
  stdout: string;
  stderr: string;
}

interface Check {
  name: string;
  state: "passed" | "pending" | "failed";
  detail: string;
}

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function run(command: string, args: readonly string[]): CommandResult {
  const result = spawnSync(command, args, { encoding: "utf8" });

  if (result.error) {
    fail(`Could not run ${command}: ${result.error.message}`);
  }

  return {
    status: result.status ?? 1,
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
  };
}

function runOrFail(command: string, args: readonly string[]): string {
  const result = run(command, args);

  if (result.status !== 0) {
    fail(
      `${command} ${args.join(" ")} failed:\n${result.stderr || result.stdout}`,
    );
  }

  return result.stdout;
}

function isAncestor(ancestor: string, descendant: string): boolean {
  const result = run("git", [
    "merge-base",
    "--is-ancestor",
    ancestor,
    descendant,
  ]);

  if (result.status === 0) return true;
  if (result.status === 1) return false;

  return fail(`git merge-base failed:\n${result.stderr}`);
}

function commitList(from: string, to: string): string {
  return runOrFail("git", [
    "log",
    "--oneline",
    "--no-decorate",
    `${from}..${to}`,
  ]);
}

function lines(text: string): string[] {
  return text === "" ? [] : text.split("\n");
}

/**
 * Returns `owner/name` of the GitHub repository that the remote points to, so
 * that the CI checks come from the same repository as the push.
 */
function githubRepository(remote: string): string {
  const url = runOrFail("git", ["remote", "get-url", remote]);
  const match =
    /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(
      url,
    );

  if (!match) {
    fail(`Remote ${remote} (${url}) does not point to a GitHub repository.`);
  }

  return `${match[1]}/${match[2]}`;
}

/**
 * Reads the check runs (GitHub Actions and apps) and the commit statuses
 * (for example from deployment services) of a commit.
 */
function readChecks(repository: string, sha: string): Check[] {
  const checkRuns = runOrFail("gh", [
    "api",
    "--paginate",
    `repos/${repository}/commits/${sha}/check-runs`,
    "--jq",
    '.check_runs[] | [.name, .status, (.conclusion // "")] | @tsv',
  ]);

  const statuses = runOrFail("gh", [
    "api",
    `repos/${repository}/commits/${sha}/status`,
    "--jq",
    ".statuses[] | [.context, .state] | @tsv",
  ]);

  const checks: Check[] = [];

  for (const line of lines(checkRuns)) {
    const [name = "", status = "", conclusion = ""] = line.split("\t");

    if (status !== "completed") {
      checks.push({ name, state: "pending", detail: status });
    } else if (PASSING_CONCLUSIONS.has(conclusion)) {
      checks.push({ name, state: "passed", detail: conclusion });
    } else {
      checks.push({ name, state: "failed", detail: conclusion });
    }
  }

  for (const line of lines(statuses)) {
    const [name = "", state = ""] = line.split("\t");

    if (state === "pending") {
      checks.push({ name, state: "pending", detail: state });
    } else if (state === "success") {
      checks.push({ name, state: "passed", detail: state });
    } else {
      checks.push({ name, state: "failed", detail: state });
    }
  }

  return checks;
}

function requirePassingChecks(
  repository: string,
  sha: string,
  allowNoChecks: boolean,
): void {
  const checks = readChecks(repository, sha);

  if (checks.length === 0) {
    if (!allowNoChecks) {
      fail(
        `No CI checks found for ${sha.slice(0, 12)} in ${repository}. CI may not have started yet: wait and try again. Use --allow-no-checks only for a repository without CI on ${DEVELOPMENT}.`,
      );
    }

    console.warn(
      `Notice: no CI checks found for ${sha.slice(0, 12)} in ${repository}. Continuing, because --allow-no-checks is set.`,
    );
    return;
  }

  const blocking = checks.filter((check) => check.state !== "passed");

  if (blocking.length > 0) {
    const list = blocking
      .map((check) => `  ${check.name}: ${check.detail}`)
      .join("\n");
    fail(
      `CI checks of ${sha.slice(0, 12)} have not all passed:\n${list}\nWait for them to pass, or fix ${DEVELOPMENT} first.`,
    );
  }

  console.log(`CI: ${checks.length} checks passed for ${sha.slice(0, 12)}.`);
}

/**
 * Moves the local branch to the pushed commit, but only as a fast-forward and
 * only when this does not touch uncommitted work.
 */
function updateLocalBranch(branch: string, sha: string): void {
  const local = run("git", [
    "rev-parse",
    "--verify",
    "--quiet",
    `refs/heads/${branch}`,
  ]);

  if (local.status !== 0) return;

  if (local.stdout === sha) return;

  if (!isAncestor(local.stdout, sha)) {
    console.warn(
      `Notice: local ${branch} has commits that are not on the remote. It was not updated.`,
    );
    return;
  }

  const current = runOrFail("git", ["branch", "--show-current"]);

  if (current === branch) {
    const dirty = runOrFail("git", [
      "status",
      "--porcelain",
      "--untracked-files=no",
    ]);

    if (dirty !== "") {
      console.warn(
        `Notice: local ${branch} is checked out with uncommitted changes. Run "git merge --ff-only ${sha.slice(0, 12)}" later.`,
      );
      return;
    }

    runOrFail("git", ["merge", "--ff-only", "--quiet", sha]);
  } else {
    runOrFail("git", ["update-ref", `refs/heads/${branch}`, sha, local.stdout]);
  }

  console.log(`Local ${branch} is now at ${sha.slice(0, 12)}.`);
}

function main(): void {
  let values: {
    "sync-development": boolean;
    "allow-no-checks": boolean;
    "dry-run": boolean;
    remote: string;
    help: boolean;
  };

  try {
    ({ values } = parseArgs({
      options: {
        "sync-development": { type: "boolean", default: false },
        "allow-no-checks": { type: "boolean", default: false },
        "dry-run": { type: "boolean", default: false },
        remote: { type: "string", default: "origin" },
        help: { type: "boolean", short: "h", default: false },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`${message}\n\n${USAGE}`);
    process.exit(1);
  }

  if (values.help) {
    console.log(USAGE);
    return;
  }

  const sync = values["sync-development"];
  const dryRun = values["dry-run"];
  const remote = values.remote;
  const source = sync ? MAIN : DEVELOPMENT;
  const target = sync ? DEVELOPMENT : MAIN;

  // A remote name that starts with "-" would be read as a Git option.
  if (!/^[\w.][\w.-]*$/.test(remote)) {
    fail(`Invalid remote name: ${remote}`);
  }

  runOrFail("git", ["fetch", "--quiet", remote, MAIN, DEVELOPMENT]);

  const sourceSha = runOrFail("git", ["rev-parse", `${remote}/${source}`]);
  const targetSha = runOrFail("git", ["rev-parse", `${remote}/${target}`]);

  if (sourceSha === targetSha) {
    console.log(
      `${target} and ${source} are the same (${sourceSha.slice(0, 12)}). Nothing to do.`,
    );
    if (!dryRun) updateLocalBranch(target, sourceSha);
    return;
  }

  if (!isAncestor(targetSha, sourceSha)) {
    const mainSha = sync ? sourceSha : targetSha;
    const developmentSha = sync ? targetSha : sourceSha;

    if (isAncestor(mainSha, developmentSha)) {
      // Only reachable with --sync-development: development is ahead of main.
      console.log(`${DEVELOPMENT} already contains ${MAIN}. Nothing to sync.`);
      return;
    }

    if (isAncestor(developmentSha, mainSha)) {
      // Only reachable without --sync-development: main is ahead.
      fail(
        `${MAIN} has commits that ${DEVELOPMENT} does not have:\n${commitList(developmentSha, mainSha)}\nRun "npm run promote -- --sync-development" first.`,
      );
    }

    fail(
      `${MAIN} and ${DEVELOPMENT} have diverged. A fast-forward is not possible.\nOnly on ${MAIN}:\n${commitList(developmentSha, mainSha)}\nOnly on ${DEVELOPMENT}:\n${commitList(mainSha, developmentSha)}\nRebuild ${DEVELOPMENT} as ${MAIN} plus its own commits, check that the file tree is unchanged, and push it with --force-with-lease. See CONTRIBUTING.md.`,
    );
  }

  const commits = commitList(targetSha, sourceSha);
  const count = lines(commits).length;
  console.log(
    `Moving ${target} from ${targetSha.slice(0, 12)} to ${sourceSha.slice(0, 12)} (${count} ${count === 1 ? "commit" : "commits"}):\n${commits}`,
  );

  if (!sync) {
    requirePassingChecks(
      githubRepository(remote),
      sourceSha,
      values["allow-no-checks"],
    );
  }

  const pushArgs = ["push", remote, `${sourceSha}:refs/heads/${target}`];

  if (dryRun) {
    console.log(`Dry run: would run "git ${pushArgs.join(" ")}".`);
    return;
  }

  runOrFail("git", pushArgs);
  console.log(`${remote}/${target} is now at ${sourceSha.slice(0, 12)}.`);

  updateLocalBranch(target, sourceSha);
}

main();
