import { beforeEach, test, type WebContext } from "@e2e-dev/web";
import { expect } from "e2e";
import { whenLoaded } from "../../e2e/pending.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { openSettled } from "./support/settled-page.ts";
import { remoteName, trackRemote } from "./support/tracking.ts";
import { getUsageCostsStatus, seedUsage, type SeededUsage } from "./support/usage-seed.ts";

const MESSAGE = "Settings changed since they were loaded. Reload and try again.";

let seeded: SeededUsage;

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
  seeded = await seedUsage(screen);
});

const retention = (context: WebContext) =>
  context.screen.getByLabel("Retention (days)", { exact: false });

test("Stale retention form", async ({ launch }) => {
  const b = await launch({ name: "b" });
  await openSettled(b.screen, "/usage");
  await expect(retention(b)).toHaveValue("92");

  const a = await launch({ name: "a" });
  await openSettled(a.screen, "/usage");
  await expect(retention(a)).toHaveValue("92");
  const tracker = await trackRemote(a);
  await a.agent.act("Set the Retention (days) field to {days} and click its Save button", {
    params: { days: "30" },
  });
  await expect(retention(a)).toHaveValue("30");
  await expect
    .poll(() =>
      tracker.requests().some((r) => remoteName(r.url) === "updateRetention" && r.response),
    )
    .toBeTruthy();

  await b.agent.act("Set the Retention (days) field to {days} and click its Save button", {
    params: { days: "60" },
  });
  await expect(b.screen.getByText(MESSAGE, { exact: false })).toBeVisible();

  await b.screen.reload();
  await whenLoaded(b.screen);
  await expect(retention(b)).toHaveValue("30");
});

test("Unknown time zone", async ({ screen }) => {
  expect(
    await getUsageCostsStatus(screen, { window: "7d", timeZone: "Mars/Base", groupBy: "day" }),
  ).toBe(400);
});

test("Malformed filter is ignored", async ({ screen }) => {
  await openSettled(screen, "/usage?project=not-an-id");
  await expect(screen.getByRole("combobox", "Project", { exact: false })).toHaveValue("");
  await expect(
    screen.getByRole("option", "All projects", { exact: false, selected: true }),
  ).toBeAttached();
  await expect(screen.getByText("$10.00", { exact: false })).toBeVisible();
});

test("State survives a reload", async ({ screen }) => {
  await openSettled(screen, "/usage?view=breakdown&window=30d&by=model");
  const expectState = async () => {
    await expect(screen.getByRole("button", "Breakdown", { exact: false })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(screen.getByRole("button", "30d", { exact: false })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(screen).toHaveURL(/by=model/);
    await expect(screen.getByLabel("Break down by", { exact: false })).toHaveValue("model");
  };
  await expectState();
  await screen.reload();
  await whenLoaded(screen);
  await expectState();
});

test("Every metric group is shown", async ({ screen }) => {
  const empty = seeded.projects.find((p) => p.name === "acme/empty");
  if (empty === undefined) throw new Error("seeded usage has no acme/empty project");
  await screen.navigate(`/usage?window=24h&project=${empty.id}&view=breakdown`);
  const titles = ["Cost", "Units", "Reviews and decider", "Cache", "Tier mix", "Time"];
  for (const title of titles) {
    await expect(screen.getByRole("heading", title)).toBeVisible();
  }
  // With a project filter the tier mix also lists the project mode's target: not a measured value.
  const values = screen.locator(
    "dl:not(:has(dt:text-is('Target'))) dd, dl:has(dt:text-is('Target')) dt:text-is('Actual') + dd",
  );
  await expect(values.first()).toBeVisible();
  for (const text of await values.allTextContents()) expect(text.trim()).toBe("No data");
});
