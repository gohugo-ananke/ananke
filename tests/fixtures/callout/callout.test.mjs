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

const types = ["note", "tip", "important", "warning", "caution", "danger"];

/** Build one page with the given Markdown and return it. */
function render(
  content,
  { locale = "en", config = "", files = {}, expectedWarnings = [] } = {},
) {
  const source = mkdtempSync(join(tmpdir(), "ananke-callout-"));
  try {
    mkdirSync(join(source, "content"));
    writeFileSync(
      join(source, "hugo.toml"),
      `theme = "ananke"\ntitle = "Callouts"\ndefaultContentLanguage = "${locale}"\n${config}\n`,
    );
    writeFileSync(
      join(source, "content/page.md"),
      `+++\ntitle = "Page"\nsince = "2.17.0"\n+++\n\n${content}\n`,
    );
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(source, file, ".."), { recursive: true });
      writeFileSync(join(source, file), text);
    }
    const output = buildFixtureSite({ source, expectedWarnings });
    return load(readFileSync(join(output, "page/index.html"), "utf8"));
  } finally {
    rmSync(source, { recursive: true, force: true });
  }
}

test("each callout type has its own class, icon, and name (#989)", () => {
  const $ = render(
    types
      .map((type) => `{{< callout "${type}" >}}Text.{{< /callout >}}`)
      .join("\n\n"),
  );
  const boxes = $(".ananke-callout").toArray();
  assert.equal(boxes.length, types.length);
  const icons = new Set();
  for (const [index, box] of boxes.entries()) {
    const name = types[index][0].toUpperCase() + types[index].slice(1);
    assert.ok($(box).hasClass(`ananke-callout-${types[index]}`));
    assert.equal($(box).attr("role"), "note");
    assert.equal($(box).attr("aria-label"), name);
    assert.equal($(box).find(".ananke-callout-title").text().trim(), name);
    assert.equal($(box).find("svg").attr("aria-hidden"), "true");
    icons.add($(box).find("svg").html());
  }
  // Caution and danger are the same level, and share an icon and a colour.
  assert.equal(icons.size, types.length - 1);
});

test("an unknown callout type warns and becomes a note (#989)", () => {
  const $ = render('{{< callout "hint" >}}Text.{{< /callout >}}', {
    expectedWarnings: [
      /^\[ananke\] Unknown callout type "hint"; using note\. .*page\.md:6:1"?$/,
    ],
  });
  assert.equal($(".ananke-callout-note").length, 1);
});

test("a callout type can have capital letters (#989)", () => {
  const $ = render('{{< callout type="Warning" >}}Text.{{< /callout >}}');
  assert.equal($(".ananke-callout-warning").length, 1);
});

test("a callout title is plain text (#989)", () => {
  const title = 'A \\"B\\" <b>C</b>';
  const $ = render(
    `{{< callout type="tip" title="${title}" >}}T.{{< /callout >}}`,
  );
  const text = 'A "B" <b>C</b>';
  assert.equal($(".ananke-callout-title").text().trim(), text);
  assert.equal($(".ananke-callout").attr("aria-label"), `Tip: ${text}`);
});

test("a callout renders Markdown and nested shortcodes (#989)", () => {
  const $ = render(
    [
      "* Item",
      "",
      '  {{< callout "note" >}}',
      "  Text with **bold** words.",
      "",
      "  ```toml",
      "  key = 1",
      "  ```",
      "",
      "  {{% since %}}",
      "  {{< /callout >}}",
    ].join("\n"),
    // Hugo removes the HTML of nested shortcodes without this setting.
    { config: "[markup.goldmark.renderer]\nunsafe = true" },
  );
  const content = $("li .ananke-callout-content");
  assert.equal(content.find("strong").text(), "bold");
  assert.match(content.find("pre code").text(), /^key = 1/);
  assert.match(content.text(), /since 2\.17\.0/);
});

test("every language has the callout names (#989)", () => {
  for (const file of readdirSync(resolve("i18n"))) {
    const strings = TOML.parse(readFileSync(resolve("i18n", file), "utf8"));
    for (const type of types) {
      const key = `callout${type[0].toUpperCase()}${type.slice(1)}`;
      assert.ok(strings[key]?.other, `${file}: ${key}`);
    }
  }
  const $ = render('{{< callout "warning" >}}Text.{{< /callout >}}', {
    locale: "de",
  });
  assert.equal($(".ananke-callout").attr("aria-label"), "Warnung");
});

test("GitHub alerts render as callouts (#989)", () => {
  const github = ["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"];
  const $ = render(
    github.map((type) => `> [!${type}]\n> Text with **bold**.`).join("\n\n"),
  );
  const boxes = $(".ananke-callout").toArray();
  assert.deepEqual(
    boxes.map((box) => $(box).attr("aria-label")),
    ["Note", "Tip", "Important", "Warning", "Caution"],
  );
  assert.equal($(".ananke-callout-content strong").length, github.length);
  assert.equal($("blockquote").length, 0);
  assert.doesNotMatch($("main").text(), /\[!/);
});

test("alerts support titles, fold signs, and other types (#989)", () => {
  const $ = render(
    [
      '> [!WARNING]- A *title* & "quote"',
      "> Text.",
      "",
      "> [!info]",
      "> Obsidian type.",
    ].join("\n"),
  );
  const [warning, info] = $(".ananke-callout").toArray();
  assert.equal($(warning).find(".ananke-callout-title em").text(), "title");
  assert.equal($(warning).attr("aria-label"), "Warning: A title & “quote”");
  assert.ok($(info).hasClass("ananke-callout-note"));
  assert.equal($(info).attr("aria-label"), "Info");
  assert.equal($(info).find(".ananke-callout-title").text().trim(), "Info");
});

const attributes = {
  config: "[markup.goldmark.parser.attribute]\nblock = true",
};

test("other blockquotes keep Hugo's default output (#989)", () => {
  const $ = render(
    [
      "> Quote",
      ">",
      "> > Nested",
      '{cite="https://example.org/?a=1&b=2" .one #quote data-x="a \\"b\\""}',
    ].join("\n"),
    attributes,
  );
  assert.equal($(".ananke-callout").length, 0);
  const quote = $("blockquote").first();
  assert.deepEqual(
    { ...quote.attr() },
    {
      cite: "https://example.org/?a=1&b=2",
      class: "one",
      "data-x": 'a "b"',
      id: "quote",
    },
  );
  assert.equal(quote.find("> p").text(), "Quote");
  assert.deepEqual({ ...quote.find("> blockquote").attr() }, {});
});

test("an alert keeps its id and classes (#989)", () => {
  const $ = render("> [!TIP]\n> Text.\n{.one #tip}", attributes);
  assert.ok($("#tip").hasClass("ananke-callout-tip"));
  assert.ok($("#tip").hasClass("one"));
});

test("a site's own blockquote template has priority (#989)", () => {
  const $ = render("> [!NOTE]\n> Text.", {
    files: {
      "layouts/_markup/render-blockquote.html":
        '<div class="own-{{ .Type }}">{{ .Text }}</div>',
    },
  });
  assert.equal($(".own-alert").length, 1);
  assert.equal($(".ananke-callout").length, 0);
});
