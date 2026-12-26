import { expect, type Page, test } from "@playwright/test";

const POST = "/posts/hello/";

/** Fill the row of the post with items, in the markup of single.html. */
async function setItems(page: Page, direction: string, items: string[]) {
  await page.evaluate(
    ({ direction, items }) => {
      document.documentElement.dir = direction;
      const row = document.querySelector(".ananke-post-meta > *");
      row?.replaceChildren(
        ...items.map((text) => {
          const item = document.createElement("span");
          item.textContent = text;
          return item;
        }),
      );
    },
    { direction, items },
  );
}

/** Per item: is it first on its line, and is its dash outside the row? */
function readItems(page: Page) {
  return page.locator(".ananke-post-meta").evaluate((meta) => {
    const box = meta.getBoundingClientRect();
    const rtl = getComputedStyle(meta).direction === "rtl";
    let top = Number.NaN;
    return [...(meta.firstElementChild?.children ?? [])].map((item) => {
      const rect = item.getBoundingClientRect();
      const gap = Number.parseFloat(getComputedStyle(item, "::before").width);
      const first = rect.top !== top;
      top = rect.top;
      const hidden = rtl
        ? rect.right - gap >= box.right - 0.5
        : rect.left + gap <= box.left + 0.5;
      return { first, hidden };
    });
  });
}

const rows = {
  ltr: [
    "15. September 2024",
    "Aktualisiert 20. September 2024",
    "12 Minuten Lesezeit",
    "2400 Wörter",
  ],
  rtl: ["15 בינואר 2024", "עודכן 20 במרץ 2024", "12 דקות קריאה", "2400 מילים"],
};

for (const [direction, items] of Object.entries(rows)) {
  test(`dashes show only between items on one line (${direction})`, async ({
    page,
  }) => {
    await page.goto(POST);
    await setItems(page, direction, items);
    const lineCounts = new Set<number>();
    for (let width = 280; width <= 1000; width += 20) {
      await page.setViewportSize({ width, height: 600 });
      const result = await readItems(page);
      expect(result).toHaveLength(items.length);
      for (const { first, hidden } of result) {
        expect(hidden, `${width}px`).toBe(first);
      }
      lineCounts.add(result.filter(({ first }) => first).length);
    }
    // The widths must cover one line and several wrapped lines.
    expect(lineCounts).toContain(1);
    expect(lineCounts.size).toBeGreaterThan(2);
  });
}

test("the start of a line has no visible dash", async ({ page }) => {
  await page.goto(POST);
  const meta = page.locator(".ananke-post-meta");
  const clip = await meta.evaluate((element) => {
    // Only the strip before the text: letter edges can change on a repaint.
    const { x, y, height } = element.getBoundingClientRect();
    return { x: x - 20, y, width: 18, height };
  });
  const withDash = await page.screenshot({ clip });
  await page.addStyleTag({
    content: ".ananke-post-meta > * > *::before { content: none !important; }",
  });
  expect((await page.screenshot({ clip })).equals(withDash)).toBe(true);
});
