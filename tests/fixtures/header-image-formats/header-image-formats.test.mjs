import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { load } from "cheerio";
import { buildFixtureSite } from "../../support/prepare-site.mjs";

const source = dirname(fileURLToPath(import.meta.url));
const output = buildFixtureSite({ source });

/** The header style of a page, and the stylesheet with its image variants. */
function header(page) {
  const $ = load(readFileSync(join(output, page, "index.html"), "utf8"));
  const stylesheet = $('link[href*="/ananke/header-"]').attr("href");
  return {
    style: $("header").first().attr("style"),
    css: stylesheet ? readFileSync(join(output, stylesheet), "utf8") : "",
  };
}

test("AVIF header images get responsive variants (#1131)", () => {
  const { css } = header("avif");
  const images = [...css.matchAll(/url\('([^']+)'\)/g)].map(([, url]) => url);
  // 480 and 960 pixels, and the source with its 1200 pixels.
  assert.equal(images.length, 3);
  assert.equal(new Set(images).size, 3);
  for (const image of images) {
    assert.match(image, /\.avif$/);
    assert.ok(existsSync(join(output, image)), image);
  }
});

test("SVG header images keep their original file (#1027)", () => {
  const { style, css } = header("svg");
  assert.equal(css, "");
  assert.match(style, /url\('\/images\/header\.svg'\)/);
});
