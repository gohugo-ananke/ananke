import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { load } from "cheerio";
import { buildFixtureSite } from "../../support/prepare-site.mjs";

const deprecation =
  "[ananke] Parameter site.Params.custom_css is deprecated. Use site.Params.ananke.custom_css instead.";
const cases = [
  { label: "the shipped default adds nothing", rules: [] },
  {
    label: "ananke.custom_css is added",
    params: '[params.ananke]\ncustom_css = ["current.css"]',
    rules: ["current"],
  },
  {
    label: "the deprecated parameter still works and warns",
    params: '[params]\ncustom_css = ["deprecated.css"]',
    rules: ["deprecated"],
    expectedWarnings: [deprecation],
  },
  {
    label: "ananke.custom_css replaces the deprecated parameter",
    params:
      '[params]\ncustom_css = ["deprecated.css"]\n[params.ananke]\ncustom_css = ["current.css"]',
    rules: ["current"],
  },
  {
    label: "a missing stylesheet partial is skipped with its correct path",
    params: '[params.ananke]\ncustom_css = ["missing.html"]',
    rules: [],
    expectedWarnings: [
      '[ananke] Stylesheet partial "missing.html" was skipped because layouts/_partials/missing.html does not exist.',
    ],
  },
];

for (const { label, params = "", rules, expectedWarnings = [] } of cases) {
  test(`custom CSS: ${label} (#1024)`, () => {
    const source = mkdtempSync(join(tmpdir(), "ananke-custom-css-"));
    try {
      const styles = join(source, "assets/ananke/css");
      mkdirSync(styles, { recursive: true });
      for (const name of ["current", "deprecated"]) {
        writeFileSync(
          join(styles, `${name}.css`),
          `.fixture-${name} { color: red; }\n`,
        );
      }
      writeFileSync(
        join(source, "hugo.toml"),
        `theme = "ananke"\ntitle = "Custom CSS fixture"\n${params}\n`,
      );
      const output = buildFixtureSite({ source, expectedWarnings });
      const $ = load(readFileSync(join(output, "index.html"), "utf8"));
      const href = $('link[rel="stylesheet"][href*="/ananke/css/main"]').attr(
        "href",
      );
      assert.ok(href, "the page links the theme stylesheet");
      const css = readFileSync(join(output, href), "utf8");
      assert.deepEqual(
        ["current", "deprecated"].filter((name) =>
          css.includes(`.fixture-${name}`),
        ),
        rules,
      );
    } finally {
      rmSync(source, { recursive: true, force: true });
    }
  });
}
