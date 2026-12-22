import { expect, test } from "@playwright/test";

for (const width of [375, 1280]) {
  test(`footer shows the copyright at ${width}px (#449)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    const copyright = footer.getByRole("link", { name: /©/ });
    await expect(copyright).toBeVisible();
    const footerBox = await footer.boundingBox();
    const linkBox = await copyright.boundingBox();
    expect(linkBox).not.toBeNull();
    expect(footerBox).not.toBeNull();
    if (linkBox && footerBox) {
      expect(linkBox.x + linkBox.width).toBeLessThanOrEqual(
        footerBox.x + footerBox.width,
      );
    }
  });
}

for (const width of [375, 1280]) {
  test(`footer is at the bottom of a short page at ${width}px (#502)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1600 });
    await page.goto("/about/");
    const footer = await page.getByRole("contentinfo").boundingBox();
    expect(footer).not.toBeNull();
    if (footer) {
      expect(Math.round(footer.y + footer.height)).toBe(1600);
      expect(footer.width).toBe(width);
    }
    // The page fills the window, and does not scroll.
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight),
    ).toBe(1600);
  });
}

test("footer follows the content of a long page (#502)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 200 });
  await page.goto("/about/");
  const main = await page.getByRole("main").boundingBox();
  const footer = await page.getByRole("contentinfo").boundingBox();
  expect(main && footer && Math.round(main.y + main.height - footer.y)).toBe(0);
});

test("centred hook output keeps its full width (#502)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/about/");
  const widths = await page.evaluate(() =>
    ["mw7 center", "w-50 center"].map((classes) => {
      const block = document.createElement("div");
      block.className = classes;
      block.textContent = "Hook";
      document.querySelector("body > footer")?.before(block);
      return block.getBoundingClientRect().width;
    }),
  );
  expect(widths).toEqual([768, 640]);
});
