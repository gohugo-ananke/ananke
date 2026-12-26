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

const date = "date = 2024-01-15T08:00:00Z";
const later = "lastmod = 2024-03-20T08:00:00Z";
const on = ["[params.ananke]", "show_lastmod = true"];
const off = ["[params.ananke]", "show_lastmod = false"];

/** Build one site and return the header text and dates of each page. */
function build({ site = [], cascade = [], pages, config = [] }) {
  const source = mkdtempSync(join(tmpdir(), "ananke-lastmod-"));
  try {
    mkdirSync(join(source, "content/notes"), { recursive: true });
    writeFileSync(
      join(source, "hugo.toml"),
      [
        'theme = "ananke"',
        'title = "Lastmod fixture"',
        ...config,
        "[params.ananke.pages]",
        ...site,
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(source, "content/notes/_index.md"),
      ["+++", 'title = "Notes"', ...cascade, "+++", ""].join("\n"),
    );
    for (const [name, matter] of Object.entries(pages)) {
      writeFileSync(
        join(source, `content/notes/${name}.md`),
        ["+++", `title = "${name}"`, ...matter, "+++", "", "Text.", ""].join(
          "\n",
        ),
      );
    }
    const output = buildFixtureSite({ source });
    return Object.fromEntries(
      Object.keys(pages).map((name) => {
        const $ = load(
          readFileSync(join(output, `notes/${name}/index.html`), "utf8"),
        );
        const header = $("article > header");
        return [
          name,
          {
            text: header.text().replace(/\s+/g, " ").trim(),
            dates: header
              .find("time")
              .map((_, element) => $(element).attr("datetime"))
              .get(),
          },
        ];
      }),
    );
  } finally {
    rmSync(source, { recursive: true, force: true });
  }
}

test("the modification date is hidden by default (#247)", () => {
  const { modified, enabled } = build({
    pages: { modified: [date, later], enabled: [date, later, ...on] },
  });
  assert.deepEqual(modified.dates, ["2024-01-15T08:00:00Z"]);
  assert.doesNotMatch(modified.text, /Updated/);
  assert.equal(enabled.dates.length, 2);
});

test("a site can show the modification date (#247)", () => {
  const pages = build({
    site: ["show_lastmod = true"],
    pages: {
      modified: [date, later],
      unmodified: [date],
      "same-day": [date, "lastmod = 2024-01-15T20:00:00Z"],
      earlier: [date, "lastmod = 2024-01-10T08:00:00Z"],
      undated: [],
      "lastmod-only": [later],
      "date-hidden": [date, later, "[params.ananke]", "show_date = false"],
      disabled: [date, later, ...off],
    },
  });
  assert.deepEqual(pages.modified.dates, [
    "2024-01-15T08:00:00Z",
    "2024-03-20T08:00:00Z",
  ]);
  assert.match(
    pages.modified.text,
    /January 15, 2024 - Updated March 20, 2024$/,
  );
  for (const name of ["unmodified", "same-day", "earlier", "disabled"]) {
    assert.deepEqual(pages[name].dates, ["2024-01-15T08:00:00Z"], name);
  }
  assert.deepEqual(pages.undated.dates, []);
  // Hugo uses lastmod as the page date if there is no other date.
  assert.deepEqual(pages["lastmod-only"].dates, ["2024-03-20T08:00:00Z"]);
  assert.doesNotMatch(pages["lastmod-only"].text, /Updated/);
  assert.deepEqual(pages["date-hidden"].dates, ["2024-03-20T08:00:00Z"]);
  assert.match(pages["date-hidden"].text, /[^-] Updated March 20, 2024$/);
});

test("front matter overrides cascade, and cascade overrides the site (#247)", () => {
  const { inherited, page } = build({
    site: ["show_lastmod = true"],
    cascade: ["[cascade.params.ananke]", "show_lastmod = false"],
    pages: { inherited: [date, later], page: [date, later, ...on] },
  });
  assert.equal(inherited.dates.length, 1);
  assert.equal(page.dates.length, 2);
});

test("the label and date use the site language and date format (#247)", () => {
  const { modified } = build({
    config: [
      'defaultContentLanguage = "de"',
      "[params]",
      'date_format = "2. January 2006"',
    ],
    site: ["show_lastmod = true"],
    pages: { modified: [date, later] },
  });
  assert.match(
    modified.text,
    /15\. Januar 2024 - Aktualisiert 20\. März 2024$/,
  );
});
