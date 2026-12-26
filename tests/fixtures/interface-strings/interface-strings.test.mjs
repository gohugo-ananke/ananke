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

/** Builds a site with `language` as its only language, and one own text. */
function build(language) {
  const source = mkdtempSync(join(tmpdir(), "ananke-strings-"));
  try {
    mkdirSync(join(source, "content/posts"), { recursive: true });
    mkdirSync(join(source, "i18n"));
    writeFileSync(
      join(source, "hugo.toml"),
      `theme = "ananke"
defaultContentLanguage = "${language}"
[languages.${language}]
title = "Test"
[params.ananke.social.follow]
networks = ["github"]
[params.ananke.social.github]
username = "example"
[params.ananke.social.share]
networks = ["facebook"]
`,
    );
    writeFileSync(
      join(source, `i18n/${language}.toml`),
      '[copyCodeLabel]\nother = "Own text"\n',
    );
    writeFileSync(
      join(source, "content/posts/page.md"),
      "+++\ntitle = 'Page'\n+++\n\n```sh\nls\n```\n",
    );
    const output = buildFixtureSite({ source });
    const $ = load(readFileSync(join(output, "posts/page/index.html"), "utf8"));
    const missing = load(readFileSync(join(output, "404.html"), "utf8"));
    return {
      copy: $(".code-copy").attr("aria-label"),
      copied: $(".code-copy").attr("data-copied"),
      label: $(".code-copy-label").text(),
      follow: $("a.github").first().attr("title"),
      share: $("#sharing a.facebook").attr("title"),
      notFound: missing("main h1").text().trim(),
    };
  } finally {
    rmSync(source, { recursive: true, force: true });
  }
}

test("a text without a translation shows in English, not empty", () => {
  // No translation file of the theme exists for Icelandic.
  assert.deepEqual(build("is"), {
    copy: "Copy code to clipboard",
    copied: "Copied",
    label: "Own text",
    follow: "follow on GitHub - Opens in a new window",
    share: "Share on Facebook",
    notFound: "This is not the page you were looking for",
  });
});

test("translated texts replace the English texts", () => {
  assert.deepEqual(build("ar"), {
    copy: "نسخ الشيفرة إلى الحافظة",
    copied: "تم النسخ",
    label: "Own text",
    follow: "المتابعة على GitHub - يفتح في نافذة جديدة",
    share: "المشاركة على Facebook",
    notFound: "هذه ليست الصفحة التي تبحث عنها",
  });
});
