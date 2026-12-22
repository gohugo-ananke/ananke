import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import TOML from "@iarna/toml";
import { load } from "cheerio";
import { buildFixtureSite } from "../../support/prepare-site.mjs";

const all = (text, section) => ({ text, href: `/${section}/` });
const cases = [
  {
    label: "one section with more posts than cards",
    sections: { posts: 4 },
    mainSections: ["posts"],
    links: [all("All Posts", "posts")],
  },
  {
    label: "no link when the cards show all posts",
    sections: { posts: 3 },
    mainSections: ["posts"],
    links: [],
  },
  {
    label: "one link for each main section",
    sections: { posts: 3, notes: 1, other: 5 },
    mainSections: ["posts", "notes"],
    links: [all("All Posts", "posts"), all("All Notes", "notes")],
  },
  {
    label: "no link for a section without posts or an unknown section",
    sections: { posts: 4, notes: 0 },
    mainSections: ["posts", "notes", "missing"],
    links: [all("All Posts", "posts")],
  },
  {
    label: "Hugo's default main section",
    sections: { blog: 4, notes: 1 },
    links: [all("All Blogs", "blog")],
  },
  {
    label: "mainSections as a string",
    sections: { posts: 4 },
    mainSections: "posts",
    links: [all("All Posts", "posts")],
  },
  {
    label: "translated, with the title of the section page",
    language: "de",
    sections: { posts: 4 },
    title: "Beiträge",
    mainSections: ["posts"],
    links: [all("Alle Beiträge", "posts")],
  },
  {
    label: "recent posts disabled",
    sections: { posts: 4 },
    mainSections: ["posts"],
    ananke: { show_recent_posts: false },
    links: [],
  },
];

for (const scenario of cases) {
  test(`all posts link: ${scenario.label} (#833)`, () => {
    const { sections, title, language = "en", mainSections, ananke } = scenario;
    const source = mkdtempSync(join(tmpdir(), "ananke-all-posts-"));
    try {
      writeFileSync(
        join(source, "hugo.toml"),
        TOML.stringify({
          theme: "ananke",
          title: "Homepage fixture",
          defaultContentLanguage: language,
          params: {
            ...(mainSections ? { mainSections } : {}),
            ...(ananke ? { ananke } : {}),
          },
        }),
      );
      for (const [section, count] of Object.entries(sections)) {
        const directory = join(source, "content", section);
        mkdirSync(directory, { recursive: true });
        if (title || count === 0) {
          writeFileSync(
            join(directory, "_index.md"),
            `+++\ntitle = "${title || section}"\n+++\n`,
          );
        }
        for (let i = 1; i <= count; i++) {
          writeFileSync(
            join(directory, `${section}-${i}.md`),
            `+++\ntitle = "${section} ${i}"\n+++\nText.\n`,
          );
        }
      }
      const output = buildFixtureSite({ source });
      const $ = load(readFileSync(join(output, "index.html"), "utf8"));
      const links = $("main a.ananke-all-posts")
        .toArray()
        .map((link) => ({
          text: $(link).text().trim(),
          href: $(link).attr("href"),
        }));
      assert.deepEqual(links, scenario.links);
    } finally {
      rmSync(source, { recursive: true, force: true });
    }
  });
}

test("every language file translates the more list and its links (#833)", () => {
  for (const file of readdirSync(resolve("i18n"))) {
    const strings = TOML.parse(readFileSync(resolve("i18n", file), "utf8"));
    assert.ok(strings.more?.other, `${file} has no "more" string`);
    assert.match(strings.allTitle?.other ?? "", /{{ ?\.Title ?}}/, file);
  }
});
