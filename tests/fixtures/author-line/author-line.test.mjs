import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import TOML from "@iarna/toml";
import { load } from "cheerio";
import { buildFixtureSite } from "../../support/prepare-site.mjs";

const jane = "[Jane Doe](https://example.com/jane)";
const cases = [
  { label: "no author", text: null },
  { label: "one name", page: "John Smith", text: "By John Smith" },
  { label: "a Markdown link", page: jane, text: "By Jane Doe", links: 1 },
  {
    label: "a list",
    page: [jane, "John Smith"],
    text: "By Jane Doe, John Smith",
    links: 1,
  },
  {
    label: "special characters",
    page: "Smith & **Sons** Ltd",
    text: "By Smith & Sons Ltd",
  },
  {
    label: "the site default",
    site: "Site Author",
    text: "By Site Author",
  },
  {
    label: "a page author over the site default",
    site: "Site Author",
    page: "John Smith",
    text: "By John Smith",
  },
  {
    label: "a translated word",
    language: "de",
    page: "John Smith",
    text: "Von John Smith",
  },
  {
    label: "a translated word in a language without it before",
    language: "nl",
    page: "John Smith",
    text: "Door John Smith",
  },
];

for (const { label, language = "en", site, page, text, links = 0 } of cases) {
  test(`author line: ${label} (#1143)`, () => {
    const source = mkdtempSync(join(tmpdir(), "ananke-author-line-"));
    try {
      mkdirSync(join(source, "content/posts"), { recursive: true });
      writeFileSync(
        join(source, "hugo.toml"),
        TOML.stringify({
          theme: "ananke",
          title: "Author fixture",
          defaultContentLanguage: language,
          params: site ? { author: site } : {},
        }),
      );
      writeFileSync(
        join(source, "content/posts/example.md"),
        `+++\n${TOML.stringify({ title: "Example", ...(page ? { author: page } : {}) })}+++\nText.\n`,
      );
      const output = buildFixtureSite({ source });
      const $page = load(
        readFileSync(join(output, "posts/example/index.html"), "utf8"),
      );
      // The metadata holds the same names as plain text, without the word.
      assert.equal(
        $page('meta[name="author"]').attr("content"),
        text?.replace(/^(By|Von|Door) /, ""),
      );
      // The home page shows recent posts as image cards.
      for (const [file, selector] of [
        ["posts/example/index.html", "article header p.tracked"],
        ["index.html", "article p.f6.lh-copy.mv0"],
      ]) {
        const $ = load(readFileSync(join(output, file), "utf8"));
        const line = $(selector);
        assert.equal(line.length, text ? 1 : 0, file);
        if (!text) continue;
        assert.equal(line.text().replace(/\s+/g, " ").trim(), text, file);
        assert.equal(
          line.find('a[href="https://example.com/jane"]').length,
          links,
          file,
        );
      }
    } finally {
      rmSync(source, { recursive: true, force: true });
    }
  });
}

test("every language file translates the author line (#1143)", () => {
  for (const file of readdirSync(resolve("i18n"))) {
    const { by } = TOML.parse(readFileSync(resolve("i18n", file), "utf8"));
    assert.ok(by?.other, `${file} has no "by" string`);
  }
});
