import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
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

const { ananke } = TOML.parse(
  readFileSync(resolve("config/_default/params.toml"), "utf8"),
);
const networks = Object.entries(ananke.social.networks);
const slugs = (filter) =>
  networks.filter(([, setup]) => filter(setup)).map(([slug]) => slug);

/** Build a site with the given `params.ananke.social` table. */
function render(social, expectedWarnings = [], files = {}, params = {}) {
  const source = mkdtempSync(join(tmpdir(), "ananke-social-links-"));
  try {
    mkdirSync(join(source, "content/posts"), { recursive: true });
    writeFileSync(
      join(source, "hugo.toml"),
      TOML.stringify({
        theme: "ananke",
        title: "Social fixture",
        params: { ...params, ananke: { social } },
      }),
    );
    writeFileSync(
      join(source, "content/posts/example.md"),
      '+++\ntitle = "Example"\n+++\nText.\n',
    );
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(join(source, file, ".."), { recursive: true });
      writeFileSync(join(source, file), content);
    }
    const output = buildFixtureSite({ source, expectedWarnings });
    return load(readFileSync(join(output, "posts/example/index.html"), "utf8"));
  } finally {
    rmSync(source, { recursive: true, force: true });
  }
}

/** Every link needs a valid address, visible content, and a name. */
function assertUsable($, selector, expected) {
  const links = $(selector).toArray();
  assert.deepEqual(
    links.map((link) =>
      $(link)
        .attr("class")
        .split(/\s+/)
        .find((name) => name in ananke.social.networks),
    ),
    expected,
  );
  for (const link of links) {
    const href = $(link).attr("href");
    assert.doesNotMatch(href, /%!|%s|ZgotmplZ|nil/, href);
    assert.ok(URL.canParse(href), href);
    const visible =
      $(link).find("svg path").length || $(link).text().trim() !== "";
    assert.ok(visible, `${href} has no visible content`);
    assert.ok($(link).attr("aria-label")?.trim(), `${href} has no name`);
  }
}

const followWarning = (slug) => {
  // A username is no help for a network without a profile address.
  const missing = ananke.social.networks[slug]?.profile
    ? "username or profilelink"
    : "profilelink";
  return `[ananke] No address for the "${slug}" follow link, so it is not shown. Set ${missing} in params.ananke.social.${slug}, or remove the network from params.ananke.social.follow.networks.`;
};
const shareWarning = (slug) =>
  new RegExp(`^\\[ananke\\] The network "${slug}" has no share address`);

test("every built-in network except LinkedIn has its icon file (#1142)", () => {
  for (const [slug, { icon }] of networks) {
    if (slug === "linkedin") continue;
    const file = resolve(`assets/ananke/socials/${icon}.svg`);
    assert.match(readFileSync(file, "utf8"), /<svg/, slug);
  }
});

test("follow links are usable for all networks with a username (#1142)", () => {
  const all = networks.map(([slug]) => slug);
  const usable = slugs(({ profile }) => profile);
  const $ = render(
    {
      follow: { networks: all },
      // A number is a natural value for the Stack Overflow user ID.
      ...Object.fromEntries(
        all.map((slug) => [
          slug,
          { username: slug === "stackoverflow" ? 12345 : "jdoe" },
        ]),
      ),
    },
    all.filter((slug) => !usable.includes(slug)).map(followWarning),
  );
  assertUsable($, "footer .ananke-socials a", usable);
  assert.equal(
    $("footer a.stackoverflow").attr("href"),
    "https://stackoverflow.com/users/12345",
  );
});

test("follow links accept a complete address (#1142)", () => {
  const $ = render({
    follow: { networks: ["mastodon", "github"] },
    mastodon: {
      username: "jdoe",
      profilelink: "https://mastodon.social/@jdoe",
    },
    github: { profilelink: "https://github.com/orgs/example" },
  });
  assertUsable($, "footer .ananke-socials a", ["mastodon", "github"]);
  assert.equal(
    $("footer a.mastodon").attr("href"),
    "https://mastodon.social/@jdoe",
  );
});

test("a network without a username or an address is skipped (#1142)", () => {
  const $ = render({ follow: { networks: ["github"] } }, [
    followWarning("github"),
  ]);
  assertUsable($, "footer .ananke-socials a", []);
});

test("an unknown network is skipped (#1142)", () => {
  const $ = render(
    { follow: { networks: ["typo"] }, share: { networks: ["typo"] } },
    [followWarning("typo"), shareWarning("typo")],
  );
  assert.equal($(".ananke-socials a").length, 0);
});

test("share links are usable for all networks with an address (#1142)", () => {
  const usable = slugs(({ link }) => link);
  const $ = render(
    { share: { networks: networks.map(([slug]) => slug) } },
    slugs(({ link }) => !link).map(shareWarning),
  );
  assertUsable($, "#sharing a", usable);
});

for (const icons of [true, false]) {
  for (const sharetext of [true, false]) {
    test(`share links have content with icons=${icons}, sharetext=${sharetext} (#1142)`, () => {
      const $ = render({
        share: { networks: ["facebook"], icons, sharetext },
      });
      assertUsable($, "#sharing a", ["facebook"]);
      const label = sharetext ? "Share on Facebook" : "Facebook";
      assert.equal($("#sharing a").attr("aria-label"), label);
      assert.equal($("#sharing svg").length, icons ? 1 : 0);
      if (!icons) assert.equal($("#sharing a").text().trim(), label);
    });
  }
}

test("LinkedIn shows its label until the site adds an icon (#1056)", () => {
  // The theme must not ship this icon: LinkedIn does not allow its free use.
  assert.equal(
    existsSync(resolve("assets/ananke/socials/linkedin.svg")),
    false,
  );
  const social = {
    follow: { networks: ["linkedin"] },
    share: { networks: ["linkedin"] },
    linkedin: { username: "jdoe" },
  };
  let $ = render(social);
  assert.equal($("footer a.linkedin").text().trim(), "LinkedIn");
  assert.equal($("#sharing a.linkedin").text().trim(), "Share on LinkedIn");
  $ = render(social, [], {
    "assets/ananke/socials/linkedin.svg": icon("own"),
  });
  assert.equal($("a.linkedin svg.fixture-own").length, 3);
});

test("a missing icon file falls back to the network label (#1142)", () => {
  const $ = render({
    networks: { facebook: { icon: "does-not-exist" } },
    follow: { networks: ["facebook"] },
    share: { networks: ["facebook"] },
    facebook: { username: "jdoe" },
  });
  assert.equal($("footer a.facebook").text().trim(), "Facebook");
  assert.equal($("#sharing a.facebook").text().trim(), "Share on Facebook");
});

/** The query parameters of one share link on a page with this front matter. */
function shareQuery(network, frontMatter, body, files = {}, params = {}) {
  const page = `+++\n${frontMatter}\n+++\n${body}\n`;
  const $ = render(
    { share: { networks: [network] } },
    [],
    { "content/posts/example.md": page, ...files },
    params,
  );
  const href = $("#sharing a").attr("href");
  return { href, query: new URL(href).searchParams };
}
const image = "<svg xmlns='http://www.w3.org/2000/svg'/>";
const site = "http://localhost:4321";

test("Pinterest shares the title and the featured image (#812)", () => {
  const { query } = shareQuery(
    "pinterest",
    'title = "Example"\nfeatured_image = "/images/hero.svg"',
    "A long summary.",
    { "static/images/hero.svg": image },
  );
  assert.equal(query.get("description"), "Example");
  assert.equal(query.get("media"), `${site}/images/hero.svg`);
  assert.equal(query.get("url"), `${site}/posts/example/`);
});

test("Pinterest shares a processed asset image with a complete address (#812)", () => {
  const { query } = shareQuery(
    "pinterest",
    'title = "Example"\nfeatured_image = "images/hero.svg"',
    "Text.",
    { "assets/images/hero.svg": image },
  );
  assert.equal(query.get("media"), `${site}/images/hero.svg`);
});

test("Pinterest omits the image when the page has none (#812)", () => {
  const { query } = shareQuery("pinterest", 'title = "Example"', "Text.");
  assert.equal(query.has("media"), false);
  assert.equal(query.get("description"), "Example");
});

test("Pinterest uses the site's default image as a fallback (#812)", () => {
  const { query } = shareQuery(
    "pinterest",
    'title = "Example"',
    "Text.",
    {},
    { images: ["/images/default.png"] },
  );
  assert.equal(query.get("media"), `${site}/images/default.png`);
});

test("share links encode special characters once (#812)", () => {
  const title = 'Fish & \\"Chips\\" <1+1> 100% #é';
  const { href, query } = shareQuery(
    "linkedin",
    `title = "${title}"`,
    "It's *R&D* &lt;here&gt;.",
  );
  assert.equal(query.get("title"), 'Fish & "Chips" <1+1> 100% #é');
  assert.equal(query.get("summary").trim(), "It’s R&D <here>.");
  assert.doesNotMatch(href, /\+/);
});

test("email subjects use %20 for spaces (#812)", () => {
  const { href } = shareQuery("email", 'title = "Two words"', "Text.");
  assert.match(href, /subject=Two%20words$/);
});

const icon = (name) =>
  `<svg xmlns="http://www.w3.org/2000/svg" class="fixture-${name}"><path d="M0 0"/></svg>`;

test("icon_path selects the site's own icon folder (#1141)", () => {
  const $ = render(
    {
      icon_path: "brand/%s.svg",
      share: { networks: ["facebook", "reddit"] },
      follow: { networks: ["facebook"] },
      facebook: { username: "jdoe" },
    },
    [],
    { "assets/brand/facebook.svg": icon("own") },
  );
  assert.equal($("#sharing a.facebook svg.fixture-own").length, 1);
  assert.equal($("footer a.facebook svg.fixture-own").length, 1);
  // An icon that the folder does not contain comes from the theme.
  assert.equal($("#sharing a.reddit svg title").text(), "Reddit");
});

test("an icon_path without a placeholder is ignored with a warning (#1141)", () => {
  const $ = render({ icon_path: "brand/", share: { networks: ["facebook"] } }, [
    '[ananke] params.ananke.social.icon_path is "brand/", but it needs "%s" in place of the icon name, for example "brand/%s.svg". Using the theme icons.',
  ]);
  assert.equal($("#sharing a.facebook svg title").text(), "Facebook");
});
