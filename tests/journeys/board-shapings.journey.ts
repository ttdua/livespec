import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedBoard, type SeededBoard } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

let board: SeededBoard;

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  board = await seedBoard(screen, "shapings");
});

test("Shapings list groups / Shapings grouped by status", async ({ screen }) => {
  await openPage(screen, `/projects/${board.projectId}/shapings`);
  await expect(
    screen.getByText(/^(Waiting for you|Investigating|Discussing|Queued|Approved|Declined) \(/),
  ).toHaveText(["Waiting for you (1)", "Investigating (1)", "Declined (1)"]);
  await expect(screen.getByText("Old idea")).not.toBeVisible();
});

test("Board row content / Shaping row", async ({ screen }) => {
  await openPage(screen, `/projects/${board.projectId}/shapings`);
  const row = screen.getByRole("link", /Rate limits/);
  await expect(row.getByRole("img", "Waiting for you")).toHaveCount(0);
  await expect(row).toContainText("#12");
  await expect(row).toContainText("chat");
  await expect(row).toContainText("investigating");
});
