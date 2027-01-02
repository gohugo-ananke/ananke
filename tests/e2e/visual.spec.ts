import { expect, test } from "@playwright/test";
import { fixedTime } from "../support/clock.ts";
import { pageTypes } from "../support/pages.ts";

for (const [name, path] of Object.entries(pageTypes)) {
  for (const width of [375, 1280]) {
    test(`${name} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.clock.setFixedTime(new Date(fixedTime));
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot(`${name}-${width}.png`, {
        fullPage: true,
      });
    });
  }
}
