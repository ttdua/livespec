import { test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { openSettled } from "./support/settled-page.ts";
import { seedSpecs, writeSpecDelta } from "./support/specs-seed.ts";

const top = (screen: WebScreen) => screen.getByRole("dialog").last();

test("a new badge appears live", async ({ screen }) => {
  const id = await seedSpecs(screen, "live-badge");
  await openSettled(screen, `/projects/${id}/specs`);
  const row = screen.getByRole("button", /rate-limit/);
  await expect(row).toBeVisible();
  const badge = row.getByText("Being changed by live-badge-change", { exact: false });
  await expect(badge).toHaveCount(0);
  await writeSpecDelta(screen, id, "live-badge-change", "change-requirement", "Burst", false);
  await expect(badge).toBeVisible();
});

test("a merged version appears live", async ({ screen }) => {
  const id = await seedSpecs(screen, "live-merged");
  await openSettled(screen, `/projects/${id}/specs`);
  await expect(screen.getByLabel("Search glossary", { exact: false })).toBeVisible();
  const quota = screen.getByRole("button", /Quota/);
  await expect(quota).toHaveCount(0);
  await writeSpecDelta(screen, id, "add-quota", "add-term", "Quota", true);
  await expect(quota).toBeVisible();
});

test("an open dialog notices a new badge", async ({ agent, screen }) => {
  const id = await seedSpecs(screen, "live-dialog");
  await openSettled(screen, `/projects/${id}/specs`);
  await expect(screen.getByRole("button", /rate-limit/)).toBeVisible();
  await agent.act("Click the rate-limit capability in the list");
  const burst = top(screen).getByRole("button", /Burst/);
  await expect(burst).toBeVisible();
  await agent.act("Click the Burst requirement in the open dialog");
  await expect(
    screen.locator("h2", { within: top(screen) }).filter({ hasText: "Burst" }),
  ).toBeVisible();
  await writeSpecDelta(screen, id, "touch-burst", "change-requirement", "Burst", false);
  await expect(top(screen).getByText("Content changed", { exact: false })).toBeVisible();
  await agent.act("Click the Reload button in the dialog");
  await expect(
    top(screen).getByText("Being changed by touch-burst", { exact: false }),
  ).toBeVisible();
});
