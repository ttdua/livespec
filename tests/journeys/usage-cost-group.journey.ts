import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedUsage } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  await seedUsage(screen);
});

// The change dialog belongs to #56; no product entry point exists yet, so open the fixture dialog by URL.
test("Cost group / Cost group of a change", async ({ screen }) => {
  await openPage(screen, "/?d=fixture:cost-c");
  const group = screen.getByRole("dialog").last();
  await expect(group).toContainText("Total so far $3.00");
  await expect(group).toContainText("plan: $1.00");
  await expect(group).toContainText("build: $2.00");
  await expect(group).toContainText("fixture-u1: $2.00");
  await expect(group).toContainText("70%");
});

test("Cost group / Change without usage", async ({ screen }) => {
  await openPage(screen, "/?d=fixture:cost-empty");
  const group = screen.getByRole("dialog").last();
  await expect(group).toContainText("Total so far $0.00");
  await expect(group.getByText("No data")).toHaveCount(3);
});
