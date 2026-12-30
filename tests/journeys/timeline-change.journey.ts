import { beforeEach, describe, test, type WebScreen } from "@e2e-dev/web";
import { expect, type Screen } from "e2e";
import { resetFixture, seedTimeline, type SeededTimeline } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

const changeLink = (seeded: SeededTimeline): string => `/?d=change:${seeded.ids["per-ip-cap"]}`;

const timeline = (screen: Screen) => screen.getByRole("list", "Timeline");

/** Opens the change dialog and waits for its timeline, so a step starts on the loaded screen. */
async function openChange(screen: WebScreen, seeded: SeededTimeline): Promise<void> {
  await openPage(screen, changeLink(seeded));
  await expect(timeline(screen)).toBeVisible();
}

/** The timeline row whose own button is `title`, with what is nested under it. */
const row = (screen: Screen, title: string) =>
  timeline(screen)
    .getByRole("listitem")
    .filter({ has: screen.getByRole("button", title, { exact: true }) });

describe("a running change with a history", () => {
  let seeded: SeededTimeline;

  beforeEach(async ({ screen }) => {
    seeded = await seedTimeline(screen, "running");
    await openChange(screen, seeded);
  });

  test("Change dialog / Change dialog opens", async ({ screen }) => {
    await expect(screen.getByRole("heading", "per-ip-cap").first()).toBeVisible();
    await expect(screen.getByText("waiting-for-you · Which address counts?")).toBeVisible();
    await expect(row(screen, "Build")).toContainText("current");
    await expect(
      screen.getByRole(
        "button",
        /^(Spec delta|Units|Requests|Review|Sessions|Origin|Dependencies)$/,
      ),
    ).toHaveText([
      "Spec delta",
      "Units",
      "Requests",
      "Review",
      "Sessions",
      "Origin",
      "Dependencies",
    ]);
  });

  test("Change dialog / Cost of the change", async ({ screen }) => {
    const cost = screen.getByRole("region", "Cost");
    await expect(cost).toContainText(/Total so far\s*\$3\.00/);
    await expect(screen.getByRole("group", "Dependencies").or(cost)).toHaveText([
      /^Dependencies/,
      /^Cost/,
    ]);
  });

  test("Change related items / Related items are grouped", async ({ screen }) => {
    await expect(screen.getByRole("group", "Requests")).toContainText(
      /Which address counts\?\s*open.*Log refused requests\?\s*withdrawn.*Approve the spec of the cap\?\s*answered.*Count requests per IP\?\s*answered/,
    );
    const origin = screen.getByRole("group", "Origin");
    await expect(origin.getByRole("button", /Rate limits/)).toBeVisible();
    await expect(origin.getByRole("link", /#12/)).toBeVisible();
    await expect(screen.getByRole("group", "Sessions").getByRole("button", /^session /)).toHaveText(
      [/implementer · client-ip\s*running/, /scout/, /main\s*running/],
    );
    const dependencies = screen.getByRole("group", "Dependencies");
    await expect(dependencies.getByRole("button", /socket-address/)).toContainText(
      "This change depends on it",
    );
    await expect(dependencies.getByRole("button", /audit-log/)).toContainText(
      "Depends on this change",
    );
  });

  test("Requests and change reviews on their phase / Gate answer on its phase", async ({
    screen,
  }) => {
    const gate = screen
      .getByRole("list", "Requests and reviews of Define")
      .getByRole("listitem")
      .filter({ hasText: "Define gate" });
    await expect(gate).toContainText(/answered\s*you/);
    await expect(gate.getByText("Approve", { exact: true })).toBeVisible();
  });

  test("Waiting requests on rows / Open question marks its row", async ({ screen }) => {
    await expect(row(screen, "Build")).toContainText(/current\s*Waiting for you/);
    await expect(
      screen
        .getByRole("list", "Requests and reviews of Build")
        .getByRole("button", /Which address counts\?/),
    ).toBeVisible();
  });
});

describe("a change that went back from build to define", () => {
  beforeEach(async ({ screen }) => {
    await openChange(screen, await seedTimeline(screen, "loop"));
  });

  test("Change timeline rows / Loop shows as new rows", async ({ screen }) => {
    await expect(
      timeline(screen).getByRole("button", /^(Define|Plan|Build)( \(\d\))?$/),
    ).toHaveText([/Define$/, /Plan$/, /Build$/, /Define \(2\)$/, /Plan \(2\)$/]);
    await expect(row(screen, "Define (2)")).toContainText("U3 needs a requirement change");
    await expect(row(screen, "Build")).toContainText("returned");
  });

  test("Replaced documents / Earlier define row", async ({ agent, screen }) => {
    await agent.act("Expand the Define row of the timeline, not the Define (2) row");
    await expect(row(screen, "Define").getByRole("group", "Documents")).toContainText(
      "Replaced by a later iteration",
    );
    await agent.act("Expand the Define (2) row of the timeline");
    await expect(row(screen, "Define (2)").getByRole("group", "Documents")).toContainText(
      "rate-limit (add)",
    );
  });
});

describe("a change in build with units", () => {
  beforeEach(async ({ screen }) => {
    await openChange(screen, await seedTimeline(screen, "units"));
  });

  test("Unit steps / Unit line expands to its steps", async ({ agent, screen }) => {
    await agent.act("Expand the unit client-ip under Build");
    await expect(screen.getByRole("list", "Steps of client-ip").getByRole("listitem")).toHaveText([
      /implement\s*red/,
      /retry\s*green/,
      /review\s*findings/,
      /fix\s*green/,
      /re-review\s*clean/,
    ]);
  });

  test("Unit step names / Step opens its session", async ({ agent, screen }) => {
    await agent.act("Expand the unit client-ip under Build");
    const steps = screen.getByRole("list", "Steps of client-ip");
    await expect(steps).toBeVisible();
    await agent.act("Click Open session on the implement step, the first step of client-ip");
    await expect(screen.getByRole("dialog")).toHaveCount(2);
    await expect(
      screen.getByRole("dialog").last().getByRole("heading", "implementer · client-ip").first(),
    ).toBeVisible();
  });

  test("Expected steps / Remaining phases are muted", async ({ screen }) => {
    const rows = timeline(screen).getByRole("listitem");
    await expect(rows.filter({ hasText: "expected" })).toHaveText([
      /Review\s*expected/,
      /Ship\s*expected/,
    ]);
    await expect(rows.last()).toContainText("Ship");
  });

  test("Row detail content / Red unit step shows its output", async ({ agent, screen }) => {
    await agent.act("Expand the unit client-ip under Build");
    await expect(screen.getByRole("list", "Steps of client-ip")).toBeVisible();
    await agent.act("Expand the implement step of client-ip");
    const brief = screen.getByRole("group", "Brief");
    await expect(brief).toContainText("Verify: bun test src/net/client-ip.ts");
    await expect(brief.getByRole("listitem")).toHaveText(["src/net/client-ip.ts"]);
    const report = screen.getByRole("group", "Report");
    await expect(report).toContainText("exit code 1");
    await expect(report).toContainText("expected 10.0.0.1, received 127.0.0.1");
  });
});

describe("a paused change", () => {
  beforeEach(async ({ screen }) => {
    await openChange(screen, await seedTimeline(screen, "paused"));
  });

  test("Row details / Row without data", async ({ agent, screen }) => {
    await agent.act("Expand the Paused row of the timeline");
    await expect(screen.getByRole("group", "Brief")).toHaveText(/^Brief\s*None$/);
    await expect(screen.getByRole("group", "Report")).toHaveText(/^Report\s*None$/);
    await expect(screen.getByRole("group", "Documents")).toHaveText(/^Documents\s*None$/);
  });
});

describe("a running change in define", () => {
  beforeEach(async ({ screen }) => {
    await openChange(screen, await seedTimeline(screen, "idle"));
  });

  test("Row details / Expanded rows stay expanded", async ({ agent, screen }) => {
    const expanded = screen.getByRole("button", { name: "Define", exact: true, expanded: true });
    await agent.act("Expand the Define row of the timeline");
    await expect(expanded).toBeVisible();
    await agent.act("Click Pause");
    await expect(screen.getByRole("button", "Paused")).toBeVisible();
    await expect(expanded).toBeVisible();
  });
});

test("Agent progress rows / Progress of the main agent", async ({ agent, screen }) => {
  const seeded = await seedTimeline(screen, "progress");
  await openPage(screen, `/projects/${seeded.projectId}`);
  await agent.act("Click the row of change per-ip-cap");
  // The phases still to come are listed after the recorded steps.
  const rows = timeline(screen)
    .getByRole("listitem")
    .filter({ hasText: /^(?![\s\S]*expected)/ });
  await expect(rows.last()).toContainText(/Ready[\s\S]*waiting for the approval/);
  await expect(rows.nth((await rows.count()) - 2)).toContainText(/Progress[\s\S]*spec drafted/);
});

test("Change dialog / Unknown change", async ({ screen }) => {
  await openPage(screen, "/?d=change:no-such-change");
  const dialog = screen.getByRole("dialog");
  await expect(dialog.getByText("Not found")).toBeVisible();
  await expect(dialog).toContainText(/change:\s*no-such-change/);
});
