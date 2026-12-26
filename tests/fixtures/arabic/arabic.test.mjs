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
import TOML from "@iarna/toml";
import { load } from "cheerio";
import { buildFixtureSite } from "../../support/prepare-site.mjs";

const strings = (language) =>
  TOML.parse(
    readFileSync(
      new URL(`../../../i18n/${language}.toml`, import.meta.url),
      "utf8",
    ),
  );

test("Arabic translates every string of the theme", () => {
  assert.deepEqual(
    Object.keys(strings("ar")).sort(),
    Object.keys(strings("en")).sort(),
  );
});

test("Arabic pages go from right to left and use the plural forms", () => {
  // Number of words, and its text: one, two, few, many, and other.
  const counts = {
    1: "كلمة واحدة",
    2: "كلمتان",
    5: "5 كلمات",
    20: "20 كلمة",
    100: "100 كلمة",
  };
  const source = mkdtempSync(join(tmpdir(), "ananke-arabic-"));
  try {
    mkdirSync(join(source, "content/posts"), { recursive: true });
    writeFileSync(
      join(source, "hugo.toml"),
      [
        'theme = "ananke"',
        'defaultContentLanguage = "ar"',
        "[params]",
        "show_reading_time = true",
        "[languages.ar]",
        'title = "موقع تجريبي"',
        'locale = "ar"',
        'direction = "rtl"',
        "",
      ].join("\n"),
    );
    for (const count of Object.keys(counts)) {
      writeFileSync(
        join(source, `content/posts/${count}.md`),
        `+++\ntitle = "مقال"\ndate = 2024-07-15\n+++\n\n${"كلمة ".repeat(count)}\n`,
      );
    }
    const output = buildFixtureSite({ source });
    for (const [count, expected] of Object.entries(counts)) {
      const $ = load(
        readFileSync(join(output, `posts/${count}/index.html`), "utf8"),
      );
      assert.equal($("html").attr("dir"), "rtl");
      assert.equal($("html").attr("lang"), "ar");
      const meta = $(".ananke-post-meta span")
        .map((_, item) => $(item).text().trim())
        .get();
      assert.deepEqual(meta, ["دقيقة قراءة واحدة", expected]);
    }
  } finally {
    rmSync(source, { recursive: true, force: true });
  }
});
