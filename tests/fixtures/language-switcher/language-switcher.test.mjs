import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { load } from "cheerio";
import { buildFixtureSite } from "../../support/prepare-site.mjs";

const source = dirname(fileURLToPath(import.meta.url));

test("language switcher shows configured labels with language attributes (#707)", () => {
  const output = buildFixtureSite({ source });
  const $ = load(readFileSync(join(output, "page/index.html"), "utf8"));
  const links = $("header ul a[hreflang]")
    .map((_, el) => ({
      text: $(el).text().trim(),
      lang: $(el).attr("lang"),
      hreflang: $(el).attr("hreflang"),
      href: $(el).attr("href"),
    }))
    .get();
  assert.deepEqual(links, [
    { text: "Deutsch", lang: "de-DE", hreflang: "de-DE", href: "/de/page/" },
    { text: "fr", lang: "fr-FR", hreflang: "fr-FR", href: "/fr/page/" },
  ]);
});

test("language switcher heading is translated (#1167, #1168)", () => {
  const output = buildFixtureSite({ source });
  for (const [page, heading] of [
    ["page/index.html", "Translations"],
    ["de/page/index.html", "Übersetzungen"],
    ["fr/page/index.html", "Traductions"],
  ]) {
    const $ = load(readFileSync(join(output, page), "utf8"));
    const list = $("header ul:has(a[hreflang])");
    assert.equal(list.prev("h4").text().trim(), heading, page);
    // Without a colour class, the heading is black on the dark header.
    assert.ok(list.prev("h4").hasClass("white-70"), page);
  }
});

test("language switcher heading falls back to English", () => {
  // The theme has no translation file for Icelandic and Faroese. Hugo then
  // returns an empty text, because the default language also has no text.
  const site = mkdtempSync(join(tmpdir(), "ananke-switcher-"));
  try {
    mkdirSync(join(site, "content"));
    writeFileSync(
      join(site, "hugo.toml"),
      'theme = "ananke"\ndefaultContentLanguage = "is"\n[languages.is]\n[languages.fo]\n',
    );
    for (const language of ["is", "fo"]) {
      writeFileSync(
        join(site, `content/page.${language}.md`),
        "+++\ntitle = 'Page'\n+++\n",
      );
    }
    const output = buildFixtureSite({ source: site });
    for (const page of ["page/index.html", "fo/page/index.html"]) {
      const $ = load(readFileSync(join(output, page), "utf8"));
      const list = $("header ul:has(a[hreflang])");
      assert.equal(list.prev("h4").text().trim(), "Translations", page);
    }
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});
