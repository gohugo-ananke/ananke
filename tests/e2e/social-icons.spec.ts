import { expect, test } from "@playwright/test";

for (const dir of ["ltr", "rtl"]) {
  test(`social icons have equal space between them (${dir}) (#1197)`, async ({
    page,
  }) => {
    await page.goto("/about/");
    // The fixture site has no networks, so add links to the footer row.
    const gaps = await page.evaluate((direction) => {
      document.documentElement.dir = direction;
      const row = document.querySelector("footer .ananke-socials");
      if (!row) return [];
      row.innerHTML = '<a href="#"><span class="icon"><svg/></span></a>'.repeat(
        4,
      );
      const boxes = [...row.querySelectorAll("a")]
        .map((link) => link.getBoundingClientRect())
        .sort((a, b) => a.left - b.left);
      return boxes
        .slice(1)
        .map((box, index) => Math.round(box.left - (boxes[index]?.right ?? 0)));
    }, dir);
    expect(gaps).toEqual([12, 12, 12]);
  });
}

test("an empty row of social icons takes no space (#1197)", async ({
  page,
}) => {
  await page.goto("/posts/hello/");
  await expect(page.locator("#sharing")).toHaveCount(1);
  await expect(page.locator("#sharing")).toBeHidden();
  expect(
    await page
      .locator("#sharing")
      .evaluate((row) => getComputedStyle(row).display),
  ).toBe("none");
});
