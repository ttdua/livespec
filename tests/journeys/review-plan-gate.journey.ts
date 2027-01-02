import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { openSeeded } from "./support/open-request.ts";
import { resetFixture } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";
import {
  chooseClassification,
  classificationControl,
  submitApproval,
} from "../e2e/support/plan-dialog.ts";
import { notesBox, openRequest, region, submitButton } from "../e2e/support/requests-dialog.ts";
import { chooseAnswer } from "../e2e/support/review-dialog.ts";
import type { RequestScenario } from "../../apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

const openGate = (screen: WebScreen, scenario: RequestScenario = "plan-gate") =>
  openSeeded(screen, scenario, "Units");

test("Plan gate view / Plan is read in the gate", async ({ agent, screen }) => {
  await openGate(screen);
  for (const unit of ["api", "form"]) {
    await expect(classificationControl(screen, "Difficulty", unit)).toHaveValue("medium");
    await expect(classificationControl(screen, "Build mode", unit)).toHaveValue("subagent");
    await expect(region(screen, unit)).toContainText("by the rules");
  }
  const form = region(screen, "form");
  const inferred = form.getByRole("checkbox", /^frontend/);
  await expect(inferred).toBeChecked();
  await expect(inferred).toBeDisabled();
  await expect(form).toContainText(/frontend\s*Follows from the files/);
  await agent.act("Click the Details of form disclosure");
  await expect(form).toContainText("web/Form.svelte");
  await expect(form).toContainText("bun test src/limits/form.test.ts");
  await expect(form).toContainText(/Client address\s*Header missing/);
  await expect(form).toContainText("expected 429, received 200");
});

test("Order of the units / Order follows the dependencies", async ({ screen }) => {
  await openGate(screen);
  const levels = region(screen, "Order").getByRole("listitem");
  await expect(levels).toHaveText([/^\s*api\s*$/, /^\s*form\s*after api\s*$/]);
  await expect(region(screen, "form")).toContainText("after api");
});

test("Coverage of the plan / Coverage gap is marked", async ({ screen }) => {
  await openGate(screen, "plan-gate-gap");
  const coverage = region(screen, "Coverage");
  await expect(coverage).toContainText("1 gap");
  await expect(coverage).toContainText(/Header missing:\s*Not covered/);
});

test("What needs attention on a plan / Size limit can be accepted", async ({ agent, screen }) => {
  await openGate(screen, "plan-gate-limits");
  await expect(region(screen, "Needs attention")).toContainText(
    "9 units exceed the limit of 8. Approving accepts it.",
  );
  await chooseAnswer(agent, screen, "Approve");
  await expect(submitButton(screen)).toBeEnabled();
  await submitApproval(agent, screen);
});

test("Editing the classification / Edit and approve", async ({ agent, screen }) => {
  await openGate(screen);
  await chooseClassification(agent, screen, { field: "Difficulty", unit: "form", option: "High" });
  await chooseClassification(agent, screen, {
    field: "Build mode",
    unit: "form",
    option: "Inline",
  });
  await chooseAnswer(agent, screen, "Approve");
  await submitApproval(agent, screen);
  await expect(region(screen, "form")).toContainText("Difficulty: High");
  await expect(region(screen, "form")).toContainText("Build mode: Inline by you");
});

test("Editing the classification / Edits survive closing", async ({ agent, screen }) => {
  const { ids } = await openGate(screen);
  await chooseClassification(agent, screen, { field: "Difficulty", unit: "form", option: "High" });
  await agent.act("Press the Escape key to close the dialog");
  await expect(screen.getByRole("dialog")).toHaveCount(0);
  await openRequest(screen, ids["request"] ?? "");
  await expect(classificationControl(screen, "Difficulty", "form")).toHaveValue("high");
});

test("Editing the classification / Edits with Request changes", async ({ agent, screen }) => {
  await openGate(screen);
  await chooseClassification(agent, screen, { field: "Difficulty", unit: "form", option: "High" });
  await chooseAnswer(agent, screen, "Request changes");
  await agent.act("Type {text} into the Notes field", { params: { text: "Split the form" } });
  await expect(notesBox(screen)).toHaveValue("Split the form");
  await expect(submitButton(screen)).toBeEnabled();
  await agent.act("Click the Submit answer button");
  const waiting = region(screen, "Waiting for a revision");
  await expect(waiting).toContainText("Split the form");
  await expect(waiting.getByRole("listitem")).toHaveText([/^form\s*Difficulty: high$/]);
});
