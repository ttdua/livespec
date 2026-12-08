import { expect, test, type Page } from "@playwright/test";

async function tokenColors(page: Page): Promise<{ probe: string; body: string }> {
  await page.goto("/");
  return page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.background = "var(--background)";
    document.body.append(probe);
    const colors = {
      probe: getComputedStyle(probe).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor,
    };
    probe.remove();
    return colors;
  });
}

test("dark tokens", async ({ browser }) => {
  const page = await (await browser.newContext({ colorScheme: "dark" })).newPage();
  const colors = await tokenColors(page);
  expect(colors.body).toBe(colors.probe);
});

test("light tokens", async ({ browser }) => {
  const dark = await (await browser.newContext({ colorScheme: "dark" })).newPage();
  const light = await (await browser.newContext({ colorScheme: "light" })).newPage();
  const lightColors = await tokenColors(light);
  const darkColors = await tokenColors(dark);
  expect(lightColors.body).toBe(lightColors.probe);
  expect(lightColors.body).not.toBe(darkColors.body);
});
