import { expect, test } from "@playwright/test";
import { openChat } from "./support/chat.ts";
import { resetFixture, seedChat } from "./support/fixture.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
});

test("The picker lists the results of the typed text", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    changes: [{ name: "per-ip-cap", start: true }],
    requests: [{ change: "per-ip-cap", ask: "Define gate (2)", whyNow: "Gate review" }],
    messages: [],
  });
  const dialog = await openChat(page, projectId);
  const editor = dialog.getByRole("textbox", { name: "Message" });
  await editor.click();
  await editor.pressSequentially("@Def");
  const picker = dialog.getByRole("listbox", { name: "References" });
  await expect(picker.getByRole("option", { name: /Define gate \(2\)/ })).toBeVisible();
  await expect(picker.getByText("No results")).toHaveCount(0);
});
