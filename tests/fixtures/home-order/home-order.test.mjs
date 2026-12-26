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

// Every sort field gives a different order. Two main sections are mixed.
const posts = {
  "posts/apple": [
    "date = 2024-03-01",
    "publishDate = 2024-04-02",
    "lastmod = 2024-05-01",
  ],
  "posts/banana": [
    "date = 2024-01-01",
    "publishDate = 2024-04-03",
    "lastmod = 2024-05-04",
    "weight = 1",
  ],
  "notes/cherry": [
    "date = 2024-04-01",
    "publishDate = 2024-04-01",
    "lastmod = 2024-05-02",
  ],
  "notes/damson": [
    "date = 2024-02-01",
    "publishDate = 2024-04-04",
    "lastmod = 2024-05-03",
  ],
};

/** Build a site and return the post titles in homepage order. */
function order({ site = [], home = [], expectedWarnings = [] }) {
  const source = mkdtempSync(join(tmpdir(), "ananke-home-order-"));
  const write = (file, lines) => {
    mkdirSync(join(source, file, ".."), { recursive: true });
    writeFileSync(join(source, file), `${lines.join("\n")}\n`);
  };
  try {
    write("hugo.toml", [
      'theme = "ananke"',
      'title = "Home order fixture"',
      "[params]",
      'mainSections = ["posts", "notes"]',
      "recent_posts_number = 2",
      "[params.ananke.home]",
      ...site,
    ]);
    write("content/_index.md", ["+++", 'title = "Home"', ...home, "+++"]);
    for (const [path, matter] of Object.entries(posts)) {
      const title = path.split("/")[1];
      write(`content/${path}.md`, [
        "+++",
        `title = "${title}"`,
        ...matter,
        "+++",
        "Text.",
      ]);
    }
    const output = buildFixtureSite({ source, expectedWarnings });
    const $ = load(readFileSync(join(output, "index.html"), "utf8"));
    // Two cards, then two links in the "More" list.
    const slugs = $("main a[href*='/posts/'], main a[href*='/notes/']")
      .toArray()
      .map((link) => $(link).attr("href").split("/").filter(Boolean).at(-1))
      .filter((slug) => slug !== "posts" && slug !== "notes");
    return [...new Set(slugs)].join(" ");
  } finally {
    rmSync(source, { recursive: true, force: true });
  }
}

const by = (value) => `order_by = "${value}"`;
const direction = (value) => `order_direction = "${value}"`;
const defaultOrder = "banana cherry apple damson";

for (const [label, site, expected] of [
  ["the default is Hugo's order", [], defaultOrder],
  ["empty values use the default", [by(""), direction("")], defaultOrder],
  ["weight", [by("weight")], defaultOrder],
  [
    "weight desc",
    [by("weight"), direction("desc")],
    "damson apple cherry banana",
  ],
  ["date starts with the newest", [by("date")], "cherry apple damson banana"],
  ["date asc", [by("date"), direction("asc")], "banana damson apple cherry"],
  ["publishdate", [by("publishdate")], "damson banana apple cherry"],
  ["lastmod", [by("lastmod")], "banana damson cherry apple"],
  ["title", [by("title")], "apple banana cherry damson"],
  [
    "title desc",
    [by("title"), direction("desc")],
    "damson cherry banana apple",
  ],
]) {
  test(`homepage order: ${label} (#697)`, () => {
    assert.equal(order({ site }), expected);
  });
}

test("homepage front matter overrides each site option separately (#697)", () => {
  const site = [by("date"), direction("asc")];
  assert.equal(
    order({ site, home: ["[params.ananke.home]", by("title")] }),
    "apple banana cherry damson",
  );
  assert.equal(
    order({ site, home: ["[params.ananke.home]", direction("desc")] }),
    "cherry apple damson banana",
  );
});

test("invalid homepage order values warn and use the default (#697)", () => {
  assert.equal(
    order({
      site: [by("size")],
      expectedWarnings: [
        '[ananke] Invalid ananke.home.order_by "size"; using weight. Choose weight, date, publishdate, lastmod, or title.',
      ],
    }),
    defaultOrder,
  );
  assert.equal(
    order({
      site: [by("date"), direction("up")],
      expectedWarnings: [
        '[ananke] Invalid ananke.home.order_direction "up"; using desc. Choose asc or desc.',
      ],
    }),
    "cherry apple damson banana",
  );
});
