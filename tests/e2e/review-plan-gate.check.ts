import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect, type Agent } from "e2e";
import { holdRoute } from "./support/hold-route.ts";
import { banner, notesBox, openRequest, region, submitButton } from "./support/requests-dialog.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { chooseAnswer, openReview, reloadDialog, seedReview } from "./support/review-dialog.ts";
import { topDialog } from "./support/timelines-dialog.ts";

const ASKED_NOTICE = "The plan changed after the question was asked. You see the newest plan.";
const ANSWERED_NOTICE = "The plan changed after this answer. You see the newest plan.";
const RUNS_GOING = "The checks on the base are still running. Try again when they have ended.";
const UNMET = "The plan cannot be approved as it is. Request changes to have it fixed.";
const CHIP = "@[cap](ref:issue/12@1)";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const openGate = (screen: WebScreen) => openReview(screen, "plan-gate", "Units");

const control = (screen: WebScreen, field: "Difficulty" | "Build mode", unit: string) =>
  topDialog(screen).getByRole("combobox", { name: `${field} of ${unit}`, exact: true });

async function choose(
  agent: Agent,
  screen: WebScreen,
  { field, unit, option }: { field: "Difficulty" | "Build mode"; unit: string; option: string },
) {
  await agent.act("Choose {option} in the {field} of {unit} dropdown", {
    params: { option, field, unit },
  });
  await expect(control(screen, field, unit)).toHaveValue(option.toLowerCase());
}

async function submit(agent: Agent, screen: WebScreen) {
  await agent.act("Click the Submit answer button");
  await expect(region(screen, "Answered")).toContainText("Approve");
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/;

/** The sections of the view; the frame around them names the request by its id. */
const SECTIONS = ["Order", "Units", "Coverage"] as const;
/** The sections that name a unit that changes data. */
const NAMING = ["Needs attention", ...SECTIONS] as const;

async function expectNoInternalId(screen: WebScreen) {
  for (const section of SECTIONS) {
    await expect(region(screen, section)).not.toContainText(UUID);
  }
}

test("Plan changed for the worse", async ({ agent, screen }) => {
  const { drive } = await openGate(screen);
  await expectNoInternalId(screen);
  await chooseAnswer(agent, screen, "Approve");
  await expect(submitButton(screen)).toBeEnabled();
  await drive({ kind: "write-plan", edit: "gap" });
  await expect(banner(screen)).toBeVisible();
  await reloadDialog(agent, screen);
  await expect(region(screen, "Coverage")).toContainText("1 gap");
  await expect(region(screen, "Coverage")).toContainText(/Header missing:\s*Not covered/);
  await expect(region(screen, "Needs attention")).toContainText("Header missing");
  await expect(region(screen, "Needs attention")).not.toContainText(UUID);
  await expect(submitButton(screen)).toBeDisabled();
  await expect(topDialog(screen)).toContainText(UNMET);
  await expectNoInternalId(screen);
  await chooseAnswer(agent, screen, "Request changes");
  await agent.act("Type {text} into the Notes field", { params: { text: "Cover the header" } });
  await expect(notesBox(screen)).toHaveValue("Cover the header");
  await expect(submitButton(screen)).toBeEnabled();
});

test("Plan written after the question", async ({ screen }) => {
  const { id, drive } = await seedReview(screen, "plan-gate");
  await drive({ kind: "write-plan", edit: "remove-unit" });
  await openRequest(screen, id);
  await expect(topDialog(screen)).toContainText(ASKED_NOTICE);
  await expect(region(screen, "api")).toContainText("Covers 2 scenarios");
  await expect(region(screen, "form")).toHaveCount(0);
});

test("Edited unit is gone", async ({ agent, screen }) => {
  const { drive } = await openGate(screen);
  await choose(agent, screen, { field: "Difficulty", unit: "api", option: "Low" });
  await choose(agent, screen, { field: "Difficulty", unit: "form", option: "High" });
  await drive({ kind: "write-plan", edit: "remove-unit" });
  await expect(banner(screen)).toBeVisible();
  await reloadDialog(agent, screen);
  await expect(region(screen, "form")).toHaveCount(0);
  await expect(control(screen, "Difficulty", "api")).toHaveValue("low");
  await chooseAnswer(agent, screen, "Approve");
  await submit(agent, screen);
  await expect(region(screen, "api")).toContainText("Difficulty: Low");
});

test("Approved with edits", async ({ agent, screen }) => {
  const { id, drive } = await openGate(screen);
  await choose(agent, screen, { field: "Difficulty", unit: "form", option: "High" });
  await choose(agent, screen, { field: "Build mode", unit: "form", option: "Inline" });
  await chooseAnswer(agent, screen, "Approve");
  await submit(agent, screen);
  await openRequest(screen, id);
  await expect(region(screen, "form")).toContainText("Difficulty: High");
  await expect(region(screen, "form")).toContainText("Build mode: Inline by you");
  await expect(topDialog(screen)).not.toContainText(ASKED_NOTICE);
  await expect(topDialog(screen)).not.toContainText(ANSWERED_NOTICE);
  await drive({ kind: "write-plan", edit: "amend" });
  await openRequest(screen, id);
  await expect(topDialog(screen)).toContainText(ANSWERED_NOTICE);
  await expect(control(screen, "Difficulty", "form")).toHaveCount(0);
});

test("Base run ends while the gate is open", async ({ agent, screen }) => {
  const { id, drive } = await seedReview(screen, "plan-gate");
  await drive({ kind: "base-run", unit: "form", state: "running" });
  await openRequest(screen, id);
  await expect(region(screen, "form")).toContainText("Still running on the base");
  await chooseAnswer(agent, screen, "Approve");
  await expect(submitButton(screen)).toBeDisabled();
  await expect(topDialog(screen)).toContainText(RUNS_GOING);
  await drive({ kind: "base-run", unit: "form", state: "red" });
  await expect(banner(screen)).toBeVisible();
  await reloadDialog(agent, screen);
  await expect(region(screen, "form")).toContainText("Red on the base");
  await expect(submitButton(screen)).toBeEnabled();
});

test("Edits are locked while the answer is sent", async ({ agent, context, screen }) => {
  await openGate(screen);
  await chooseAnswer(agent, screen, "Approve");
  await expect(control(screen, "Difficulty", "form")).toBeEnabled();
  const held = await holdRoute(context, "answerRequest");
  // The typed note gives the step an effect to record while the answer is held.
  await agent.act(
    "Type {text} into the Notes field, then click the Submit answer button. The app is expected to show no result yet",
    { params: { text: "go on" } },
  );
  await held.reached;
  await expect(control(screen, "Difficulty", "form")).toBeDisabled();
  await expect(control(screen, "Build mode", "form")).toBeDisabled();
  const backend = region(screen, "form").getByRole("checkbox", { name: "backend", exact: true });
  await expect(backend).toBeDisabled();
  held.release();
  await expect(region(screen, "Answered")).toContainText("Approve");
});

test("Markup in a unit name and a run output is shown as characters", async ({ agent, screen }) => {
  const { id, drive } = await seedReview(screen, "plan-gate");
  await drive({ kind: "write-plan", edit: "markup" });
  await openRequest(screen, id);
  const units = region(screen, "Units");
  await expect(units).toContainText(`<b>form</b> ${CHIP}`);
  await agent.act("Click the text that starts with Details of <b>form</b>");
  await expect(units).toContainText(`<img src=x> <b>1 fail</b> ${CHIP}`);
  for (const section of NAMING) {
    await expect(region(screen, section)).toContainText("<b>form</b>");
    const markup = screen.locator("b, img, a", { within: region(screen, section) });
    await expect(markup).toHaveCount(0);
  }
  // The chips of the frame show the unit name too.
  await expect(screen.locator("b, img", { within: topDialog(screen) })).toHaveCount(0);
  await expectNoInternalId(screen);
});

test("Change without a delta", async ({ screen }) => {
  const { id, drive } = await seedReview(screen, "plan-gate");
  await drive({ kind: "empty-draft" });
  await openRequest(screen, id);
  await expect(region(screen, "Coverage")).toContainText(
    "This change has no spec change to cover.",
  );
  await expect(region(screen, "Needs attention")).not.toContainText(UUID);
});
