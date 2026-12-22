import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { load } from "cheerio";
import { buildFixtureSite } from "../../support/prepare-site.mjs";

const source = dirname(fileURLToPath(import.meta.url));
const defaults = buildFixtureSite({
  source,
  destination: join(source, "public", "defaults"),
});
const configured = buildFixtureSite({
  source,
  config: "hugo.toml,site-color.toml",
  destination: join(source, "public", "site-color"),
});

const colours = [
  "light-silver",
  "white-90",
  "white-80",
  "near-black",
  "navy",
  "gold",
];

/** The colour classes of the title and the description in the header. */
function header(output, page) {
  const $ = load(readFileSync(join(output, page, "index.html"), "utf8"));
  const colour = (selector) =>
    colours.filter((name) => $("header").first().find(selector).hasClass(name));
  return [...colour(".lh-title"), ...colour(".measure-wide-l")];
}

test("the header text keeps its default colours (#1079)", () => {
  assert.deepEqual(header(defaults, ""), ["light-silver", "white-80"]);
  assert.deepEqual(header(defaults, "plain"), ["light-silver", "white-80"]);
  assert.deepEqual(header(defaults, "image"), ["white-90", "white-80"]);
  assert.deepEqual(header(defaults, "posts/image"), ["white-90", "white-80"]);
});

test("the site value applies to headers without an image (#1079)", () => {
  assert.deepEqual(header(configured, ""), ["near-black", "near-black"]);
  assert.deepEqual(header(configured, "plain"), ["near-black", "near-black"]);
  assert.deepEqual(header(configured, "image"), ["white-90", "white-80"]);
  assert.deepEqual(header(configured, "posts/image"), ["white-90", "white-80"]);
});

test("the page value applies to every header (#1079)", () => {
  for (const output of [defaults, configured]) {
    assert.deepEqual(header(output, "custom"), ["navy", "navy"]);
    assert.deepEqual(header(output, "image-custom"), ["gold", "gold"]);
    assert.deepEqual(header(output, "posts/custom"), ["gold", "gold"]);
  }
});
