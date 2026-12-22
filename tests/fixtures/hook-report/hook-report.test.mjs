import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { buildFixtureSite } from "../../support/prepare-site.mjs";

/** Build a site with two languages and return the lines of the hook report. */
function report(verbosity) {
  const source = mkdtempSync(join(tmpdir(), "ananke-hook-report-"));
  const write = (file, content) => {
    mkdirSync(dirname(join(source, file)), { recursive: true });
    writeFileSync(join(source, file), content);
  };
  try {
    write(
      "hugo.toml",
      [
        'theme = "ananke"',
        'title = "Hook fixture"',
        "[languages.en]",
        "[languages.de]",
        ...(verbosity
          ? ["[params.ananke.hooks]", `verbosity = "${verbosity}"`]
          : []),
        "",
      ].join("\n"),
    );
    write("layouts/_partials/hooks/content-after.html", "<p>Note</p>");
    for (const name of ["a", "b", "c"]) {
      const page = `+++\ntitle = "${name}"\n+++\nText.\n`;
      write(`content/posts/${name}.md`, page);
      write(`content/posts/${name}.de.md`, page);
    }
    let output = "";
    buildFixtureSite({
      source,
      ignoredWarnings: /^ananke\/(DEBG|INFO) /,
      onOutput: (log) => {
        output = stripVTControlCharacters(log);
      },
    });
    return output
      .split("\n")
      .map((line) => line.replace(/^WARN\s+ananke\/DEBG /, ""))
      .filter((line) => /^Hooks Collector|: (un)?used, pages: /.test(line));
  } finally {
    rmSync(source, { recursive: true, force: true });
  }
}

test("the hook report covers all pages of the build once (#965)", () => {
  const [heading, ...hooks] = report("debug");
  assert.equal(heading, `Hooks Collector: ${hooks.length} hooks`);
  const names = hooks.map((line) => line.split(":")[0]);
  assert.deepEqual(names, [...new Set(names)].sort());
  // Single pages only: three pages in two languages.
  assert.ok(hooks.includes("content-after: used, pages: 6"));
  assert.ok(hooks.includes("content-before: unused, pages: 6"));
  // Pages with a header title, and pages without one, are in the same report.
  assert.ok(hooks.some((line) => line.startsWith("header/title: used")));
  assert.ok(hooks.some((line) => line.startsWith("article/section-link:")));
});

test("the hook report is the same in every build (#965)", () => {
  assert.deepEqual(report("debug"), report("debug"));
});

for (const verbosity of [undefined, "info"]) {
  test(`no hook report with verbosity ${verbosity || "default"} (#965)`, () => {
    assert.deepEqual(report(verbosity), []);
  });
}
