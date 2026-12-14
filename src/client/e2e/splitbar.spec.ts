import { test, expect, type Page } from "@playwright/test";

// Only what needs real layout, a real pointer or real :focus-visible. The jsdom
// twin is __tests__/mflNewSplitBar.test.tsx.

const HARNESS = "/e2e/harness/splitbar/";
const FIRST_BAR = '[data-testid="row-0"] [role="img"]';
const PANEL = '[data-testid="split-tooltip"]';

test.beforeEach(async ({ page }) => {
  await page.goto(HARNESS);
});

const panelIsUnclipped = (page: Page) =>
  page.evaluate((selector) => {
    const panel = document.querySelector(selector)!;
    const box = panel.getBoundingClientRect();
    const corners = [
      [box.left + 2, box.top + 2],
      [box.right - 2, box.bottom - 2],
    ] as const;
    return corners.every(([x, y]) => panel.contains(document.elementFromPoint(x, y)));
  }, PANEL);

test("keyboard focus opens the first row's tooltip, unclipped by the scroll box", async ({
  page,
}) => {
  await page.getByTestId("before").focus();
  await page.keyboard.press("Tab");

  await expect(page.locator(FIRST_BAR)).toBeFocused();
  await expect(page.locator(PANEL)).toContainText("Box office: 40 points");
  expect(await panelIsUnclipped(page)).toBe(true);

  await page.keyboard.press("Escape");
  await expect(page.locator(PANEL)).toHaveCount(0);
});

test("the pointer can move from the bar into the tooltip without closing it", async ({
  page,
}) => {
  await page.locator(FIRST_BAR).hover();
  const panel = page.locator(PANEL);
  await expect(panel).toBeVisible();

  const box = (await panel.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
  await expect(panel).toBeVisible();
});

test("a click on a hovered bar keeps its tooltip open", async ({ page }) => {
  await page.locator(FIRST_BAR).click();
  await expect(page.locator(PANEL)).toBeVisible();
});
