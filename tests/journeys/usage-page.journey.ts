import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedUsage } from "./support/seed.ts";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
  await seedUsage(browser);
});

test("Usage page / Open the Usage page", async ({ app, agent, screen, browser }) => {
  await app.open("/");
  await agent.act("Click the link Usage");
  await expect(browser).toHaveURL(/\/usage$/);
  await expect(screen.getByRole("tab", "Cost")).toHaveAttribute("aria-selected", "true");
  await expect(screen.getByRole("button", "7d")).toHaveAttribute("aria-pressed", "true");
  await expect(screen.getByText("Costs are API-equivalent estimates, not a bill.")).toBeVisible();
});

test("Usage page / Switch to the Tokens view", async ({ app, agent, screen, browser }) => {
  await app.open("/usage");
  await expect(screen.getByText("Total cost")).toBeVisible();
  await agent.act("Click the tab Tokens");
  await expect(browser).toHaveURL(/view=tokens/);
  await expect(screen.getByText("Uncached input")).toBeVisible();
  await expect(screen.getByText("Cache write").first()).toBeVisible();
  await expect(screen.getByText("Cache hit rate")).toBeVisible();
});

test("Usage page / Choose a window", async ({ app, agent, screen, browser }) => {
  await app.open("/usage");
  await expect(screen.getByRole("definition").filter({ hasText: "$10.00" }).first()).toBeVisible();
  await agent.act("Click the button 30d");
  await expect(browser).toHaveURL(/window=30d/);
  await expect(screen.getByRole("definition").filter({ hasText: "$11.00" }).first()).toBeVisible();
});

test("Stacked daily chart / Totals equal the sum of the chart", async ({ app, screen }) => {
  await app.open("/usage");
  const chart = screen.getByRole("group", "Daily usage");
  await expect(chart).toBeVisible();
  // bars of the 7d window: 1 day ago $7.00 (+ 1 unpriced), 2 days ago $2.00, 3 days ago $1.00; 7 + 2 + 1 = 10
  await expect(chart.getByRole("img")).toHaveCount(3);
  await expect(chart.getByRole("img", /: \$7\.00/)).toHaveCount(1);
  await expect(chart.getByRole("img", /: \$2\.00/)).toHaveCount(1);
  await expect(chart.getByRole("img", /: \$1\.00/)).toHaveCount(1);
  await expect(screen.getByRole("definition").filter({ hasText: "$10.00" }).first()).toBeVisible();
});

test("Unpriced usage is labelled / Unpriced model is labelled", async ({
  app,
  agent,
  screen,
  browser,
}) => {
  await app.open("/usage");
  await expect(screen.getByText("+ 1 unpriced")).toBeVisible();
  await agent.act("Click the tab Breakdown");
  await expect(browser).toHaveURL(/view=breakdown/);
  await agent.act("Choose model in the Break down by selector");
  await expect(browser).toHaveURL(/by=model/);
  const row = screen.getByRole("row").filter({ hasText: "fixture-c/unpriced" }).first();
  await expect(row).toContainText("Unpriced");
  await expect(row.getByRole("cell", "1")).toBeVisible();
  await expect(row).not.toContainText("$0.00");
});

test("Breakdown view / Break down by model", async ({ app, agent, screen, browser }) => {
  await app.open("/usage?view=breakdown");
  await agent.act("Choose model in the Break down by selector");
  await expect(browser).toHaveURL(/by=model/);
  await expect(screen.getByRole("row").filter({ hasText: "fixture-a/m1" }).first()).toBeVisible();
  await expect(screen.getByRole("row").filter({ hasText: "fixture-b/m2" }).first()).toBeVisible();
  await expect(screen.getByRole("row").filter({ hasText: "Total" }).first()).toContainText(
    "$10.00",
  );
});

test("Breakdown view / Records without the attribute", async ({ app, agent, screen, browser }) => {
  await app.open("/usage?view=breakdown");
  await agent.act("Choose tier in the Break down by selector");
  await expect(browser).toHaveURL(/by=tier/);
  await expect(screen.getByRole("row").filter({ hasText: "None" }).first()).toBeVisible();
});

test("Workflow metrics / Metrics follow the window", async ({ app, screen }) => {
  await app.open("/usage");
  await expect(screen.getByRole("region", "Cost")).toContainText(
    /Cost per merged change\s*\$3\.00/,
  );
});
