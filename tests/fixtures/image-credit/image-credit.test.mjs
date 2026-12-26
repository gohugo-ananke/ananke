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

const image = 'featured_image = "/images/cover.jpg"';
const credit =
  'featured_image_credit = "Photo: [Jane](https://example.org/jane)"';

/** Build a site and return the credit in the header of each page. */
function build(files) {
  const source = mkdtempSync(join(tmpdir(), "ananke-image-credit-"));
  try {
    writeFileSync(
      join(source, "hugo.toml"),
      'theme = "ananke"\ntitle = "Credit fixture"\n',
    );
    for (const [file, matter] of Object.entries(files)) {
      const path = join(source, "content", file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, ["+++", ...matter, "+++", "Text.", ""].join("\n"));
    }
    const output = buildFixtureSite({ source });
    return (path) => {
      const $ = load(readFileSync(join(output, path, "index.html"), "utf8"));
      return $("body > header .ananke-image-credit");
    };
  } finally {
    // The returned function reads files, so remove them after the test.
    test.after(() => rmSync(source, { recursive: true, force: true }));
  }
}

test("headers with an image show the credit (#406)", () => {
  const find = build({
    "_index.md": ['title = "Home"', image, credit],
    "notes/_index.md": ['title = "Notes"', image, credit],
    "notes/single.md": ['title = "Single"', image, credit],
    "notes/hidden.md": [
      'title = "Hidden"',
      image,
      credit,
      "omit_header_text = true",
    ],
    "page/plain.md": ['title = "Plain"', image, credit],
  });
  for (const path of [
    "",
    "notes",
    "notes/single",
    "notes/hidden",
    "page/plain",
  ]) {
    const element = find(path);
    assert.equal(element.length, 1, path);
    assert.equal(element.text(), "Photo: Jane", path);
    assert.equal(element.find("a").attr("href"), "https://example.org/jane");
  }
});

test("headers without an image or a credit show nothing (#406)", () => {
  const find = build({
    "notes/_index.md": ['title = "Notes"', credit],
    "notes/no-image.md": ['title = "No image"', credit],
    "notes/no-credit.md": ['title = "No credit"', image],
  });
  for (const path of ["notes", "notes/no-image", "notes/no-credit"]) {
    assert.equal(find(path).length, 0, path);
  }
});

test("a page replaces or removes the credit of a cascade (#406)", () => {
  const find = build({
    "notes/_index.md": ['title = "Notes"', "[cascade.params]", image, credit],
    "notes/inherited.md": ['title = "Inherited"'],
    "notes/own.md": ['title = "Own"', 'featured_image_credit = "Own"'],
    "notes/removed.md": ['title = "Removed"', 'featured_image_credit = ""'],
  });
  assert.equal(find("notes/inherited").text(), "Photo: Jane");
  assert.equal(find("notes/own").text(), "Own");
  assert.equal(find("notes/removed").length, 0);
});
