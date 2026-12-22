import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { load } from "cheerio";
import { buildFixtureSite } from "../../support/prepare-site.mjs";

const source = dirname(fileURLToPath(import.meta.url));
const output = buildFixtureSite({ source });
const page = (name) =>
  load(readFileSync(join(output, name, "index.html"), "utf8"));

test("`type: page` shows the table of contents with `toc` (#446)", () => {
  const $ = page("with");
  const links = $("main aside #TableOfContents a").toArray();
  assert.deepEqual(
    links.map((link) => $(link).attr("href")),
    ["#first-heading", "#nested-heading", "#second-heading"],
  );
  for (const link of links) {
    assert.equal($(`article ${$(link).attr("href")}`).length, 1);
  }
});

test("`type: page` without `toc` has no sidebar (#446)", () => {
  const $ = page("without");
  assert.equal($("aside").length, 0);
  assert.equal($("#TableOfContents").length, 0);
});

test("posts show the table of contents once (#446)", () => {
  assert.equal(page("posts/post")("aside #TableOfContents").length, 1);
});
