import { test, type WebContext } from "@e2e-dev/web";
import { expect } from "e2e";

/** The computed `--background` token and body background of `/` under the colour scheme. */
async function tokenColors(
  session: WebContext,
  colorScheme: "dark" | "light",
): Promise<{ probe: string; body: string }> {
  await session.emulateMedia({ colorScheme });
  await session.screen.navigate("/", { waitUntil: "load" });
  return session.screen.evaluate(() => {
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

test("dark tokens", async ({ launch }) => {
  const colors = await tokenColors(await launch({ name: "dark" }), "dark");
  expect(colors.body).toBe(colors.probe);
});

test("light tokens", async ({ launch }) => {
  const dark = await launch({ name: "dark" });
  const light = await launch({ name: "light" });
  const lightColors = await tokenColors(light, "light");
  const darkColors = await tokenColors(dark, "dark");
  expect(lightColors.body).toBe(lightColors.probe);
  expect(lightColors.body).not.toBe(darkColors.body);
});
