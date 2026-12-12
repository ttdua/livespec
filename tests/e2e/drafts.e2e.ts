import { expect, test, type Page } from "@playwright/test";
import { isRecord } from "@livespec/contracts";
import { getDraft, resetFixture, saveDraft } from "./support/fixture.ts";

test.beforeEach(async ({ page }) => {
  await resetFixture(page);
});

const top = (page: Page) => page.getByRole("dialog").last();
async function fillDraft(page: Page, key: string, notes: string): Promise<void> {
  await top(page).getByRole("radio").first().click();
  await top(page).getByLabel("Notes").fill(notes);
  await expect
    .poll(async () => {
      const draft = await getDraft(page, key);
      return isRecord(draft) ? draft.notes : undefined;
    })
    .toBe(notes);
}

// Deliberately no wait for the debounced save: closing must flush the pending draft.
test("draft survives closing", async ({ page }) => {
  await page.goto("/?d=fixture:dr1");
  await top(page).getByRole("radio").nth(1).click();
  await top(page).getByLabel("Notes").fill("my notes");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/?d=fixture:dr1");
  await expect(top(page).getByLabel("Notes")).toHaveValue("my notes");
  await expect(top(page).getByRole("radio").nth(1)).toBeChecked();
});

test("draft survives a reload", async ({ page }) => {
  await page.goto("/?d=fixture:dr2");
  await fillDraft(page, "fixture:dr2", "after reload");
  await page.reload();
  await expect(top(page).getByLabel("Notes")).toHaveValue("after reload");
});

test("draft in another tab", async ({ page, context }) => {
  await page.goto("/?d=fixture:dr3");
  await fillDraft(page, "fixture:dr3", "shared notes");
  const other = await context.newPage();
  await other.goto("/?d=fixture:dr3");
  await expect(top(other).getByLabel("Notes")).toHaveValue("shared notes");
});

test("submit clears the draft", async ({ page }) => {
  await page.goto("/?d=fixture:dr4");
  await fillDraft(page, "fixture:dr4", "to submit");
  await top(page).getByRole("button", { name: "Submit" }).click();
  await expect(top(page).getByLabel("Notes")).toHaveValue("");
  await expect.poll(() => getDraft(page, "fixture:dr4")).toBeNull();
  await page.reload();
  await expect(top(page).getByLabel("Notes")).toHaveValue("");
  await expect(top(page).getByRole("radio", { checked: true })).toHaveCount(0);
});

test("oversized draft is rejected", async ({ page }) => {
  await page.goto("/");
  await saveDraft(page, "fixture:dr5", { notes: "small" });
  await expect(saveDraft(page, "fixture:dr5", { notes: "x".repeat(70_000) })).rejects.toThrow();
  expect(await getDraft(page, "fixture:dr5")).toEqual({ notes: "small" });
});

test("malformed draft key is rejected", async ({ page }) => {
  await page.goto("/");
  await expect(saveDraft(page, "Fixture:", { a: 1 })).rejects.toThrow();
  await expect(saveDraft(page, "fixture", { a: 1 })).rejects.toThrow();
  expect(await getDraft(page, "fixture:dr6")).toBeNull();
});
