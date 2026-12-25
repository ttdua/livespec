import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import {
  resetFixture,
  seedTimeline,
  type SeededTimeline,
  type TimelineScenario,
} from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

const shapingLink = (seeded: SeededTimeline, title = "Rate limits"): string =>
  `/?d=shaping:${seeded.ids[title]}`;

const opened = (scenario: TimelineScenario, title?: string): void => {
  beforeEach(async ({ screen }) => {
    await openPage(screen, shapingLink(await seedTimeline(screen, scenario), title));
    await expect(screen.getByRole("list", "Timeline")).toBeVisible();
  });
};

describe("a Shaping with a finding, a thread and a running session", () => {
  opened("shaping");

  test("Shaping dialog / Shaping dialog opens", async ({ screen }) => {
    await expect(screen.getByText("discussing", { exact: true })).toBeVisible();
    const finding = screen.getByRole("region", "Findings").getByRole("listitem");
    await expect(finding).toContainText(/The limit is checked per request\s*confirmed/);
    await expect(finding).toContainText("src/limits/check.ts:12");
    await expect(screen.getByRole("group", "Sources").getByRole("link", /#12/)).toBeVisible();
    await expect(screen.getByRole("group", "Sessions").getByRole("button", /^session /)).toHaveText(
      [/shaping\s*running/],
    );
  });

  test("Shaping thread / Thread is read in the dialog", async ({ screen }) => {
    const thread = screen.getByRole("list", "Thread");
    await expect(thread.getByRole("listitem")).toHaveText([
      /You.*Cap each IP on its own/,
      /Orchestrator.*The survey covers it/,
    ]);
    await expect(screen.getByText("Another topic of the project")).toHaveCount(0);
    await expect(screen.getByRole("button", "Open chat")).toBeVisible();
    await expect(screen.getByRole("dialog").getByRole("textbox")).toHaveCount(0);
  });
});

describe("a Shaping whose sources are a living requirement and its scenario", () => {
  opened("shaping-spec-source");

  test("Two-panel dialog layout / Living scenario as a source", async ({ agent, screen }) => {
    const source = screen.getByRole("group", "Sources").getByRole("button", /The limit holds/);
    await expect(source).toHaveText(/^scenario\s*The limit holds$/);
    await agent.act("Click the scenario The limit holds in the Sources group");
    await expect(screen.getByRole("dialog")).toHaveCount(2);
    await expect(
      screen.getByRole("dialog").last().getByRole("heading", "Cap per IP").first(),
    ).toBeVisible();
  });

  test("Two-panel dialog layout / Source of a scenario that is gone", async ({ screen }) => {
    const sources = screen.getByRole("group", "Sources");
    await expect(sources.getByText("Scenario", { exact: true })).toBeVisible();
    await expect(sources.getByRole("button", /Scenario/)).toHaveCount(0);
    await expect(sources.getByRole("link", /Scenario/)).toHaveCount(0);
  });
});

describe("an approved Shaping", () => {
  opened("shaping-approved", "Login review");

  test("Shaping dialog / Outcome links the changes", async ({ agent, screen }) => {
    const outcome = screen.getByRole("region", "Outcome");
    await expect(outcome.getByRole("button", /login-hardening/)).toBeVisible();
    await expect(
      screen.getByRole("group", "Changes").getByRole("button", /login-hardening/),
    ).toBeVisible();
    await agent.act("Click the change login-hardening under Outcome");
    await expect(screen.getByRole("dialog")).toHaveCount(2);
    await expect(
      screen.getByRole("dialog").last().getByRole("heading", "login-hardening").first(),
    ).toBeVisible();
  });
});

describe("a Shaping with a changes request and a second brief", () => {
  opened("shaping-rounds");

  test("Shaping timeline / Request-changes round is a new row", async ({ screen }) => {
    const timeline = screen.getByRole("list", "Timeline");
    await expect(timeline.getByRole("button", /(Brief submitted|Changes requested)/)).toHaveText([
      /Brief submitted$/,
      /Changes requested$/,
      /Brief submitted \(2\)$/,
    ]);
    await expect(
      timeline
        .getByRole("listitem")
        .filter({ has: screen.getByRole("button", "Changes requested", { exact: true }) }),
    ).toContainText("split the cap");
  });
});

describe("an active Shaping whose last three sessions failed", () => {
  opened("shaping-failed");

  test("New session of a Shaping / Shaping session after repeated failures", async ({
    agent,
    screen,
  }) => {
    const sessions = screen.getByRole("group", "Sessions").getByRole("button", /^session /);
    await expect(sessions).toHaveCount(3);
    await agent.act("Click New session");
    await expect(sessions).toHaveCount(4);
    await expect(sessions.first()).toHaveText(/shaping\s*(pending|starting|running|idle)/);
    await expect(screen.getByRole("button", "New session")).toHaveCount(0);
  });
});
