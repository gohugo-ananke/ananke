import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
// @ts-expect-error The helper has no type declarations.
import { buildFixtureSite } from "../support/prepare-site.mjs";

/**
 * The shared fixture site has no social networks, because its pages have
 * reviewed screenshots. Build a small site with a submenu and a social link.
 */
const CONFIG = `
theme = "ananke"
title = "Social links layer"

[[menus.main]]
name = "Topics"
identifier = "topics"

[[menus.main]]
name = "Home"
pageRef = "/"
parent = "topics"

[params.ananke.social.follow]
networks = ["mastodon"]

[params.ananke.social.mastodon]
profilelink = "https://example.org/@ananke"
`;

let source: string;
let output: string;

test.beforeAll(() => {
  source = mkdtempSync(join(tmpdir(), "ananke-social-links-layer-"));
  mkdirSync(join(source, "content"));
  writeFileSync(join(source, "hugo.toml"), CONFIG);
  writeFileSync(
    join(source, "content/_index.md"),
    '+++\ntitle = "Home"\n+++\nText.\n',
  );
  output = buildFixtureSite({ source });
});

test.afterAll(() => {
  if (source) rmSync(source, { recursive: true, force: true });
});

test("an open submenu is above the social links", async ({ page }) => {
  await page.route("**/*", (route) => {
    const { pathname } = new URL(route.request().url());
    return route.fulfill({
      path: join(output, pathname === "/" ? "index.html" : pathname),
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Topics" }).click();
  const submenu = page.locator("#ananke-submenu-0");
  await expect(submenu).toBeVisible();
  await expect(submenu).toHaveCSS("position", "absolute");
  const link = page.locator("header .ananke-social-link");
  await expect(link).toBeVisible();

  // The menu and the link do not overlap here, so move the submenu.
  const submenuIsOnTop = await link.evaluate((element) => {
    const menu = document.querySelector<HTMLElement>("#ananke-submenu-0");
    if (!menu) throw new Error("Submenu not found");
    const target = element.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    const x = target.x + target.width / 2;
    const y = target.y + target.height / 2;
    menu.style.translate = `${x - box.x - box.width / 2}px ${y - box.y - box.height / 2}px`;
    return menu.contains(document.elementFromPoint(x, y));
  });
  expect(submenuIsOnTop).toBe(true);
});
