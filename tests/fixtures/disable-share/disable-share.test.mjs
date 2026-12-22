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

// TOML values for `disable_share` at each level, and whether links must show.
const cases = [
  { label: "defaults", shown: true },
  { label: "site true", site: "true", shown: false },
  { label: "site false", site: "false", shown: true },
  { label: "page true", page: "true", shown: false },
  { label: "page false", page: "false", shown: true },
  {
    label: "page false over site true",
    site: "true",
    page: "false",
    shown: true,
  },
  {
    label: "page true over site false",
    site: "false",
    page: "true",
    shown: false,
  },
  { label: "cascade true", cascade: "true", shown: false },
  {
    label: "cascade false over site true",
    site: "true",
    cascade: "false",
    shown: true,
  },
  {
    label: "page false over cascade true",
    cascade: "true",
    page: "false",
    shown: true,
  },
  { label: "page string false", page: '"false"', shown: true },
  { label: "page string true", page: '"true"', shown: false },
];
const setting = (value) => (value ? [`disable_share = ${value}`] : []);

for (const { label, site, cascade, page, shown } of cases) {
  test(`share links: ${label} (#1140)`, () => {
    const source = mkdtempSync(join(tmpdir(), "ananke-disable-share-"));
    try {
      mkdirSync(join(source, "content/posts"), { recursive: true });
      writeFileSync(
        join(source, "hugo.toml"),
        [
          'theme = "ananke"',
          'title = "Share fixture"',
          "[params.ananke.social.share]",
          'networks = ["facebook"]',
          ...setting(site),
          "",
        ].join("\n"),
      );
      writeFileSync(
        join(source, "content/posts/_index.md"),
        [
          "+++",
          'title = "Posts"',
          ...(cascade ? ["[cascade.params]", ...setting(cascade)] : []),
          "+++",
          "",
        ].join("\n"),
      );
      writeFileSync(
        join(source, "content/posts/example.md"),
        ["+++", 'title = "Example"', ...setting(page), "+++", ""].join("\n"),
      );
      const output = buildFixtureSite({ source });
      const $ = load(
        readFileSync(join(output, "posts/example/index.html"), "utf8"),
      );
      assert.equal($("#sharing").length, shown ? 1 : 0);
      assert.equal($("#sharing a.facebook").length, shown ? 1 : 0);
    } finally {
      rmSync(source, { recursive: true, force: true });
    }
  });
}
