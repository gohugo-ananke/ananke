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

const image = 'featured_image = "/images/cover.jpg"';
const off = ["[params.ananke]", "show_title_below_image = false"];
const on = ["[params.ananke]", "show_title_below_image = true"];
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';

/** Build one site and return where each page shows its title. */
function build({ site = [], cascade = [], pages, bundled = [] }) {
  const source = mkdtempSync(join(tmpdir(), "ananke-title-below-image-"));
  try {
    writeFileSync(
      join(source, "hugo.toml"),
      [
        'theme = "ananke"',
        'title = "Title fixture"',
        "[params.ananke.pages]",
        ...site,
        "",
      ].join("\n"),
    );
    mkdirSync(join(source, "content/notes"), { recursive: true });
    writeFileSync(
      join(source, "content/notes/_index.md"),
      ["+++", 'title = "Notes"', ...cascade, "+++", ""].join("\n"),
    );
    for (const [name, matter] of Object.entries(pages)) {
      mkdirSync(join(source, `content/notes/${name}`));
      writeFileSync(
        join(source, `content/notes/${name}/index.md`),
        ["+++", `title = "${name}"`, ...matter, "+++", "", "Text.", ""].join(
          "\n",
        ),
      );
      if (bundled.includes(name)) {
        writeFileSync(join(source, `content/notes/${name}/cover.svg`), svg);
      }
    }
    const output = buildFixtureSite({ source });
    return Object.fromEntries(
      Object.keys(pages).map((name) => {
        const $ = load(
          readFileSync(join(output, `notes/${name}/index.html`), "utf8"),
        );
        const titles = $("h1, header div")
          .filter(
            (_, element) =>
              $(element).children().length === 0 &&
              $(element).text().trim() === name,
          )
          .map((_, element) => {
            const place = $(element).closest("article").length
              ? "article"
              : "header";
            return `${place} ${element.tagName}`;
          })
          .get();
        assert.equal($("h1").length, 1, `${name} has one h1`);
        return [name, titles];
      }),
    );
  } finally {
    rmSync(source, { recursive: true, force: true });
  }
}

const repeated = ["header div", "article h1"];
const once = ["header h1"];
const article = ["article h1"];

test("the article repeats the title of the header image by default", () => {
  const pages = build({
    pages: { plain: [], image: [image], page: ['type = "page"', image] },
  });
  assert.deepEqual(pages, { plain: article, image: repeated, page: repeated });
});

test("a site can show the title only on the header image", () => {
  const pages = build({
    site: ["show_title_below_image = false"],
    bundled: ["bundle"],
    pages: {
      image: [image],
      images: ['images = ["/images/cover.jpg"]'],
      bundle: [],
      page: ['type = "page"', image],
    },
  });
  for (const [name, titles] of Object.entries(pages)) {
    assert.deepEqual(titles, once, name);
  }
});

test("the article keeps the title if the header does not show it", () => {
  const pages = build({
    site: ["show_title_below_image = false"],
    pages: {
      plain: [],
      "plain-page": ['type = "page"'],
      omitted: [image, "omit_header_text = true"],
      "no-title": [
        image,
        "[params.ananke.header]",
        'content = ["description"]',
      ],
    },
  });
  for (const [name, titles] of Object.entries(pages)) {
    assert.deepEqual(titles, article, name);
  }
});

test("front matter overrides cascade, and cascade overrides the site", () => {
  const pages = build({
    site: ["show_title_below_image = true"],
    cascade: ["[cascade.params.ananke]", "show_title_below_image = false"],
    pages: { inherited: [image], page: [image, ...on] },
  });
  assert.deepEqual(pages, { inherited: once, page: repeated });
  assert.deepEqual(build({ pages: { page: [image, ...off] } }).page, once);
});
