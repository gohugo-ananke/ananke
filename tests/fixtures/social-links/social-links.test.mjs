import assert from "node:assert/strict";
import {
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
function render(social, expectedWarnings = [], files = {}) {
  const source = mkdtempSync(join(tmpdir(), "ananke-social-links-"));
  try {
    mkdirSync(join(source, "content/posts"), { recursive: true });
    writeFileSync(
      join(source, "hugo.toml"),
      TOML.stringify({
        theme: "ananke",
        title: "Social fixture",
        params: { ananke: { social } },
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

test("every built-in network has its icon file (#1142)", () => {
  for (const [slug, { icon }] of networks) {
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
