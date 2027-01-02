import { test, expect } from "@playwright/test";

// Rendered height needs real layout, which jsdom does not have.

const TOUCH_TARGET = 44;

test("fields and md buttons on one row share the control height", async ({
  page,
}) => {
  await page.goto("/e2e/harness/controls/");

  const controls = [
    page.getByRole("combobox", { name: "Year" }),
    page.getByRole("textbox", { name: "Field" }),
    page.getByRole("textbox", { name: "Input" }),
    page.getByRole("button", { name: "Primary" }),
    page.getByRole("button", { name: "Secondary" }),
    page.getByRole("button", { name: "Destructive" }),
    page.getByRole("button", { name: "Ghost" }),
    page.getByRole("button", { name: "Icon" }),
  ];

  const heights = await Promise.all(
    controls.map(async (control) =>
      Math.round((await control.boundingBox())!.height),
    ),
  );

  expect(heights).toEqual(controls.map(() => TOUCH_TARGET));
});
