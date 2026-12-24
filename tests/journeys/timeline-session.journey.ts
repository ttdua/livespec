import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect, type Screen } from "e2e";
import { resetFixture, seedTimeline, type TimelineScenario } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

const mainSessionOpened = (scenario: TimelineScenario): void => {
  beforeEach(async ({ screen }) => {
    const seeded = await seedTimeline(screen, scenario);
    await openPage(screen, `/?d=session:${seeded.ids["main"]}`);
    await expect(screen.getByRole("list", "Inputs")).toBeVisible();
  });
};

const activity = (screen: Screen) => screen.getByRole("list", "Activity").getByRole("listitem");

describe("a running change with a main session", () => {
  beforeEach(async ({ screen }) => {
    const seeded = await seedTimeline(screen, "idle");
    await openPage(screen, `/?d=change:${seeded.ids["per-ip-cap"]}`);
    await expect(screen.getByRole("list", "Timeline")).toBeVisible();
  });

  test("Session dialog / Session opens from the change", async ({ agent, screen }) => {
    await agent.act("Click the main session in the Sessions group");
    await expect(screen.getByRole("dialog")).toHaveCount(2);
    const session = screen.getByRole("dialog").last();
    await expect(session).toContainText(/Role\s*main/);
    await expect(session).toContainText(/State\s*idle/);
    await expect(session).toContainText(/Model\s*fixture-a\/m1/);
    await expect(session).toContainText(/Effort\s*high/);
  });
});

describe("a session with 120 activity rows", () => {
  mainSessionOpened("activity");

  test("Session activity / Diff of an edited file", async ({ agent, screen }) => {
    await expect(activity(screen)).toHaveCount(50);
    await agent.act("Unfold the completed edit of src/net/client-ip.ts in the activity");
    const diff = screen.getByRole("group", "src/net/client-ip.ts");
    await expect(diff).toContainText(/removed:\s*export const clientIp = .*x-forwarded-for/);
    await expect(diff).toContainText(/added:\s*export const clientIp = .*remoteAddress/);
  });

  test("Activity pages / Older activity loads on request", async ({ agent, screen }) => {
    await expect(activity(screen)).toHaveCount(50);
    await agent.act("Click Load older");
    // Rows 21 to 120: the message and read of steps 11 to 59, then the edit and the command.
    await expect(activity(screen)).toHaveText([
      ...Array.from({ length: 49 }, (_, n) => [
        new RegExp(`Step ${n + 11}$`),
        /read completed/,
      ]).flat(),
      /edit completed/,
      /bash completed/,
    ]);
  });
});

describe("a session with acknowledged, read and queued Inputs", () => {
  mainSessionOpened("running");

  test("Session Inputs / Input states", async ({ screen }) => {
    await expect(screen.getByRole("list", "Inputs").getByRole("listitem")).toHaveText([
      /Change context\s*acknowledged\s*Capping per IP/,
      /phase-entered.*read$/,
      /Chose: Yes\s*read$/,
      /Chose: Approve\s*read$/,
      /phase-entered.*read$/,
      /phase-entered.*read$/,
      /Build the cap\s*read$/,
      /Chose: Approve\s*queued$/,
    ]);
  });
});
