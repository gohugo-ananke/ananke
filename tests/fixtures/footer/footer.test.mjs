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
import { load } from "cheerio";
import { buildFixtureSite } from "../../support/prepare-site.mjs";

/** Build a site and return a function that loads the footer of a page. */
function build(config = [], files = {}) {
  const source = mkdtempSync(join(tmpdir(), "ananke-footer-"));
  const write = (file, content) => {
    mkdirSync(dirname(join(source, file)), { recursive: true });
    writeFileSync(join(source, file), content);
  };
  try {
    write(
      "hugo.toml",
      ['theme = "ananke"', 'title = "Footer fixture"', ...config, ""].join(
        "\n",
      ),
    );
    write("content/privacy.md", '+++\ntitle = "Privacy"\n+++\nText.\n');
    write("content/about.md", '+++\ntitle = "About"\n+++\nText.\n');
    for (const [file, content] of Object.entries(files)) write(file, content);
    const output = buildFixtureSite({ source });
    return Object.fromEntries(
      ["privacy", "about"].map((name) => [
        name,
        load(readFileSync(join(output, name, "index.html"), "utf8")),
      ]),
    );
  } finally {
    rmSync(source, { recursive: true, force: true });
  }
}

const menu = [
  "[[menus.footer]]",
  'name = "Imprint"',
  'url = "https://example.org/imprint"',
  "weight = 20",
  "[[menus.footer]]",
  'name = "Privacy"',
  'pageRef = "/privacy"',
  "weight = 10",
];

test("the footer has no additional elements by default (#349)", () => {
  const { about: $ } = build();
  assert.equal($("footer[role=contentinfo]").children().length, 1);
});

test("the footer menu shows its entries and marks the current page (#349)", () => {
  const pages = build(menu);
  const links = ($) =>
    $("footer .ananke-footer-menu a")
      .map((_, link) => [
        [
          $(link).text(),
          $(link).attr("href"),
          $(link).attr("aria-current") ?? "",
        ],
      ])
      .get();
  const imprint = ["Imprint", "https://example.org/imprint", ""];
  assert.deepEqual(links(pages.about), [["Privacy", "/privacy/", ""], imprint]);
  assert.deepEqual(links(pages.privacy), [
    ["Privacy", "/privacy/", "page"],
    imprint,
  ]);
  assert.equal(pages.about("header .ananke-nav-menu").length, 0);
});

test("the footer text renders Markdown, and a page can replace it (#349)", () => {
  const pages = build(
    [
      "[params.ananke.footer]",
      'text = "Made with [Hugo](https://gohugo.io/)."',
    ],
    {
      "content/about.md":
        '+++\ntitle = "About"\n[params.ananke.footer]\ntext = "Page text"\n+++\nText.\n',
    },
  );
  const text = pages.privacy("footer .ananke-footer-text");
  assert.equal(text.text(), "Made with Hugo.");
  assert.equal(text.find("a").attr("href"), "https://gohugo.io/");
  assert.equal(pages.about("footer .ananke-footer-text").text(), "Page text");
});

test("the footer-content hook runs inside the footer for each page (#349)", () => {
  const pages = build([], {
    "layouts/_partials/hooks/footer-content.html":
      '<p class="fixture-hook">{{ .Title }}</p>',
  });
  for (const [name, title] of [
    ["privacy", "Privacy"],
    ["about", "About"],
  ]) {
    assert.equal(pages[name]("footer > .fixture-hook").text(), title);
  }
});
