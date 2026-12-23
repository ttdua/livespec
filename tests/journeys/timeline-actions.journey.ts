import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect, type Screen } from "e2e";
import {
  resetFixture,
  seedTimeline,
  type SeededTimeline,
  type TimelineScenario,
} from "./support/seed.ts";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
});

const changeOpened = (scenario: TimelineScenario): void => {
  beforeEach(async ({ app, browser, screen }) => {
    const seeded = await seedTimeline(browser, scenario);
    await app.open(`/?d=change:${seeded.ids["per-ip-cap"]}`);
    await expect(screen.getByRole("list", "Timeline")).toBeVisible();
  });
};

const button = (screen: Screen, name: string) => screen.getByRole("button", name, { exact: true });

const sessions = (screen: Screen) =>
  screen.getByRole("group", "Sessions").getByRole("button", /^session /);

const row = (screen: Screen, title: string) =>
  screen.getByRole("list", "Timeline").getByRole("listitem").filter({ hasText: title });

describe("a running change", () => {
  changeOpened("idle");

  test("Pause and resume a change / Pause from the dialog", async ({ agent, screen }) => {
    await agent.act("Click Pause");
    await expect(screen.getByText("paused", { exact: true })).toBeVisible();
    await expect(row(screen, "Paused")).toContainText("you");
    await expect(button(screen, "Resume")).toBeVisible();
    await expect(button(screen, "Pause")).toHaveCount(0);
  });

  test("New session of a change / Main session is replaced", async ({ agent, screen }) => {
    await agent.act("Click New session and confirm");
    await expect(sessions(screen)).toHaveText([
      /main\s*(pending|starting|running|idle)/,
      /main\s*closed/,
    ]);
    await expect(
      screen.getByRole("list", "Timeline").getByRole("button", "New session"),
    ).toBeVisible();
  });
});

describe("a paused change", () => {
  changeOpened("paused");

  test("Pause and resume a change / Resume from the dialog", async ({ agent, screen }) => {
    await agent.act("Click Resume");
    await expect(button(screen, "Resumed")).toBeVisible();
    await expect(button(screen, "Pause")).toBeVisible();
    await expect(button(screen, "Resume")).toHaveCount(0);
  });
});

describe("a change whose main and implementer sessions run", () => {
  changeOpened("running");

  test("Interrupt a change / Interrupt stops the turn", async ({ agent, screen }) => {
    await agent.act("Click Interrupt");
    await expect(button(screen, "Interrupted")).toBeVisible();
    await expect(sessions(screen)).toHaveText([
      /implementer · client-ip\s*closed/,
      /scout.*closed/,
      /main\s*idle\s*Waits for your message/,
    ]);
    await expect(button(screen, "Interrupt")).toHaveCount(0);
  });
});

describe("a running scout beside the main session", () => {
  beforeEach(async ({ app, browser, screen }) => {
    const { ids } = await seedTimeline(browser, "running");
    await app.open(`/?d=change:${ids["per-ip-cap"]}&d=session:${ids["scout"]}`);
    await expect(screen.getByRole("list", "Inputs")).toBeVisible();
  });

  test("Stop a subagent / Stop closes the subagent", async ({ agent, screen }) => {
    await agent.act("Click Stop in the scout session dialog and confirm");
    await expect(screen.getByRole("dialog").last()).toContainText(/State\s*closed/);
    await expect(button(screen, "Stop")).toHaveCount(0);
    await expect(sessions(screen)).toHaveText([
      /implementer · client-ip\s*running/,
      /scout.*closed/,
      /main\s*running/,
    ]);
  });
});

describe("an existing change", () => {
  let seeded: SeededTimeline;

  beforeEach(async ({ browser }) => {
    seeded = await seedTimeline(browser, "idle");
  });

  test("Timeline page links / Old change link opens the dialog", async ({
    app,
    browser,
    screen,
  }) => {
    const id = seeded.ids["per-ip-cap"];
    await app.open(`/projects/${seeded.projectId}/changes/${id}`);
    await expect(browser).toHaveURL(
      new RegExp(`/projects/${seeded.projectId}\\?d=change(:|%3A)${id}$`),
    );
    await expect(screen.getByRole("heading", "per-ip-cap").first()).toBeVisible();
    await expect(screen.getByText("Define (1)")).toBeAttached();
  });
});
