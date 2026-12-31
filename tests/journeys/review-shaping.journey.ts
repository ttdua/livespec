import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect, type Agent } from "e2e";
import { openSeeded } from "./support/open-request.ts";
import { resetFixture, seedRequest } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";
import { fixPlatform } from "../../e2e/platform.ts";
import { inputLog, logInput } from "../e2e/support/input-log.ts";
import { quietFor } from "../e2e/support/quiet-window.ts";
import {
  answerGroup,
  ask,
  notesBox,
  region,
  submitButton,
} from "../e2e/support/requests-dialog.ts";
import { chooseAnswer, writeComment } from "../e2e/support/review-dialog.ts";
import { topDialog } from "../e2e/support/timelines-dialog.ts";
import type { RequestScenario } from "../../apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts";

const ASK = 'Approve the brief of Shaping "Rate limits"?';
const CYCLE = "These changes depend on each other.";
/** Longer than a submit takes to show its result. */
const NOTHING_HAPPENS_MS = 1500;

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

/** The card of a proposed change, titled with its final name. */
const change = (screen: WebScreen, name: string) => region(screen, name);

const nameBox = (screen: WebScreen, name: string) =>
  change(screen, name).getByRole("textbox", { name: "Name", exact: true });

async function expectReview(screen: WebScreen): Promise<void> {
  await expect(
    topDialog(screen).getByRole("heading", { name: "Proposed changes", exact: true }),
  ).toBeVisible();
}

async function rename(agent: Agent, screen: WebScreen, to: string): Promise<void> {
  await agent.act("Replace the Name of the proposed change rate-limit with {name}", {
    params: { name: to },
  });
  await expect(nameBox(screen, to)).toHaveValue(to);
}

async function submit(agent: Agent, screen: WebScreen): Promise<void> {
  await expect(submitButton(screen)).toBeEnabled();
  await agent.act("Click the Submit answer button");
}

const openShaping = (screen: WebScreen, scenario: RequestScenario = "shaping-review") =>
  openSeeded(screen, scenario);

/** The user's attempt to approve while the submit is disabled: the keyboard shortcut. */
async function expectShortcutRefused(agent: Agent, screen: WebScreen): Promise<void> {
  await expect(submitButton(screen)).toBeDisabled();
  // The typed note gives the step an effect to record, as the submit must show none.
  await agent.act(
    "Type {text} into the Notes field, then press Control+Enter once there. The app is expected to do nothing in response; report the step as done",
    { params: { text: "keep it small" } },
  );
  await expect(notesBox(screen)).toHaveValue("keep it small");
  await quietFor(NOTHING_HAPPENS_MS, "an approval with invalid edits answers nothing");
  expect(await inputLog(screen)).toContain("Control+Enter on Notes");
  await expect(answerGroup(screen)).toBeVisible();
  await expect(region(screen, "Answered")).toHaveCount(0);
  await expect(topDialog(screen)).toContainText("Correct the proposed changes before approving.");
}

/** The control of the refusal: once the edits are valid, the same keys approve. */
async function expectShortcutApproves(agent: Agent, screen: WebScreen): Promise<void> {
  await expect(submitButton(screen)).toBeEnabled();
  await agent.act(
    "Click into the Notes field, then press Control+Enter once. Press no other key, in particular not Enter alone. This time the app is expected to answer the request; report the step as done when it does",
  );
  await expect(region(screen, "Answered")).toContainText("Approve");
  expect(await inputLog(screen)).not.toContain("click on Submit answer");
}

test("Shaping review view / Brief is shown in full", async ({ screen }) => {
  await openShaping(screen);
  await expectReview(screen);
  await expect(region(screen, "Your decisions")).toContainText("keep the default at 100");
  await expect(region(screen, "Agent briefing")).toHaveCount(0);
  for (const name of ["rate-limit", "per-ip-cap"]) {
    await expect(change(screen, name)).toContainText(`Intent of ${name}`);
    await expect(change(screen, name)).toContainText(/Scope\s*api\s*Out of scope\s*ui/);
  }
  await expect(change(screen, "rate-limit")).toContainText("At most 100 requests per minute");
  await expect(change(screen, "rate-limit")).toContainText("Is the limit per route?");
  await expect(region(screen, "Amended changes")).toContainText(/add-login\s*also cover #12/);
  await expect(region(screen, "Findings")).toContainText(
    /confirmed\s*The limit is checked per request[\s\S]*src\/limits\/check\.ts/,
  );
});

test("Shaping review view / Brief without a change", async ({ screen }) => {
  await openShaping(screen, "shaping-review-no-change");
  await expect(region(screen, "No change")).toContainText("already fixed by add-login");
  await expect(region(screen, "No change")).toContainText(
    "No change receives your notes. They stay on this review.",
  );
});

test("Dependency graph of a brief / Graph follows the edits", async ({ agent, screen }) => {
  await openShaping(screen);
  const graph = region(screen, "Dependencies");
  await expect(graph).toContainText(/rate-limit[\s\S]*per-ip-cap\s*after rate-limit/);
  const dependency = change(screen, "per-ip-cap").getByRole("checkbox", {
    name: "rate-limit",
    exact: true,
  });
  await expect(dependency).toBeChecked();
  await agent.act("Uncheck rate-limit under Depends on of the proposed change per-ip-cap");
  await expect(dependency).not.toBeChecked();
  await expect(graph).toHaveCount(0);
});

test("Editing proposed changes / Rename and approve", async ({ agent, screen }) => {
  const { projectId } = await openShaping(screen);
  await rename(agent, screen, "request-limit");
  const priority = change(screen, "request-limit").getByRole("combobox", {
    name: "Priority",
    exact: true,
  });
  await agent.act("Select high in the Priority list of the proposed change request-limit");
  await expect(priority).toHaveValue("high");
  await chooseAnswer(agent, screen, "Approve");
  await submit(agent, screen);
  await expect(region(screen, "Answered")).toContainText("Approve");
  await expect(change(screen, "request-limit")).toContainText("Priority: high");
  await openPage(screen, `/projects/${projectId}`);
  await expect(screen.getByRole("link", /^request-limit /)).toBeVisible();
});

test("Editing proposed changes / Edits survive closing", async ({ agent, screen }) => {
  const { projectId } = await seedRequest(screen, "shaping-review");
  await openPage(screen, `/projects/${projectId}?d=chat:${projectId}`);
  const openRow = async () => {
    await agent.act("Click the {ask} row in the Waiting for you list of the chat", {
      params: { ask: ASK },
    });
    await expect(screen.getByRole("dialog")).toHaveCount(2);
    await expect(ask(screen)).toHaveText(ASK);
  };
  await openRow();
  await rename(agent, screen, "request-limit");
  await agent.act("Close the top dialog, the review, with its close control");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await openRow();
  await expect(nameBox(screen, "request-limit")).toHaveValue("request-limit");
});

test("Editing proposed changes / Edits with Request changes", async ({ agent, screen }) => {
  await openShaping(screen);
  await rename(agent, screen, "request-limit");
  await chooseAnswer(agent, screen, "Request changes");
  await agent.act("Type {text} into the Notes field", { params: { text: "Split the cap" } });
  await expect(notesBox(screen)).toHaveValue("Split the cap");
  await submit(agent, screen);
  const closed = region(screen, "Changes requested");
  await expect(closed).toContainText("Split the cap");
  await expect(closed.getByRole("listitem")).toHaveText([/^rate-limit\s*Name: request-limit$/]);
});

test("Invalid edits stop the approval / Invalid name", async ({ agent, context, screen }) => {
  await fixPlatform(context);
  await logInput(context);
  await openShaping(screen);
  await chooseAnswer(agent, screen, "Approve");
  await rename(agent, screen, "Rate Limit");
  await expect(change(screen, "Rate Limit")).toContainText(
    "Use lower-case letters, digits and single hyphens.",
  );
  await expectShortcutRefused(agent, screen);
  await expect(nameBox(screen, "Rate Limit")).toHaveValue("Rate Limit");
  await agent.act("Replace the Name of the proposed change Rate Limit with {name}", {
    params: { name: "request-limit" },
  });
  await expect(nameBox(screen, "request-limit")).toHaveValue("request-limit");
  await expectShortcutApproves(agent, screen);
});

test("Invalid edits stop the approval / Dependency cycle", async ({ agent, context, screen }) => {
  await fixPlatform(context);
  await logInput(context);
  await openShaping(screen);
  await chooseAnswer(agent, screen, "Approve");
  const dependency = change(screen, "rate-limit").getByRole("checkbox", {
    name: "per-ip-cap",
    exact: true,
  });
  await agent.act("Check per-ip-cap under Depends on of the proposed change rate-limit");
  await expect(dependency).toBeChecked();
  await expect(change(screen, "rate-limit")).toContainText(CYCLE);
  await expect(change(screen, "per-ip-cap")).toContainText(CYCLE);
  await expectShortcutRefused(agent, screen);
  await expect(dependency).toBeChecked();
  await agent.act("Uncheck per-ip-cap under Depends on of the proposed change rate-limit");
  await expect(dependency).not.toBeChecked();
  await expectShortcutApproves(agent, screen);
});

test("Final names / Taken name shows its suffix", async ({ screen }) => {
  await openShaping(screen, "shaping-review-taken");
  await expect(change(screen, "rate-limit-2")).toContainText(
    "Will be named rate-limit-2, because rate-limit is taken.",
  );
});

test("Inline comments on reviewed items / Comment on a proposed change", async ({
  agent,
  screen,
}) => {
  await openShaping(screen);
  await writeComment(agent, screen, "rate-limit", "Per route, please");
  await chooseAnswer(agent, screen, "Approve");
  await submit(agent, screen);
  const answered = region(screen, "Answered");
  await expect(answered).toContainText("Approve");
  await expect(answered.getByRole("listitem")).toHaveText([/^rate-limit\s*Per route, please$/]);
});
