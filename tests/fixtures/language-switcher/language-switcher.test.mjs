import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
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

test("every language file defines the language switcher heading", () => {
  const directory = join(source, "../../../i18n");
  for (const file of readdirSync(directory)) {
    assert.match(
      readFileSync(join(directory, file), "utf8"),
      /^\[translations\]\nother = ".+"$/m,
      file,
    );
  }
});
