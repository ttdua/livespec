import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect, type Agent } from "e2e";
import { chatForgeItem } from "./support/chat-seed.ts";
import { getDraft } from "./support/dialogs-seed.ts";
import { quietFor } from "./support/quiet-window.ts";
import {
  answerGroup,
  ask,
  banner,
  discussionList,
  notesBox,
  openRequest,
  radio,
  region,
  requirementChip,
  submitButton,
} from "./support/requests-dialog.ts";
import { driveRequest, seedRequest, type SeededRequest } from "./support/requests-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { topDialog } from "./support/timelines-dialog.ts";
import type {
  RequestScenario,
  RequestStep,
} from "../../apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts";

/** Long enough for an open live stream to deliver what would raise a banner. */
const NO_BANNER_MS = 1500;

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const requestId = ({ ids }: SeededRequest): string => ids["request"] ?? "";

/** Seeds `scenario` and opens its request; returns how to act on it while the dialog is open. */
async function open(screen: WebScreen, scenario: RequestScenario) {
  const seeded = await seedRequest(screen, scenario);
  const id = requestId(seeded);
  await openRequest(screen, id);
  const drive = (step: RequestStep) =>
    driveRequest(screen, { projectId: seeded.projectId, requestId: id, step });
  return { id, projectId: seeded.projectId, drive };
}

async function choose(agent: Agent, screen: WebScreen, option: string): Promise<void> {
  await agent.act("Choose the {option} answer", { params: { option } });
  await expect(radio(screen, option)).toBeChecked();
}

async function reload(agent: Agent, screen: WebScreen): Promise<void> {
  await agent.act("Click the Reload button in the dialog");
  await expect(banner(screen)).toHaveCount(0);
}

async function submit(agent: Agent, screen: WebScreen): Promise<void> {
  await agent.act("Click the Submit answer button");
  await expect(region(screen, "Answered")).toBeVisible();
}

test("Evidence changes while open", async ({ agent, screen }) => {
  const { drive } = await open(screen, "question");
  await choose(agent, screen, "X-Real-IP");
  await expect(requirementChip(screen)).toBeVisible();
  await expect(requirementChip(screen)).not.toContainText("changed");
  await drive({ kind: "edit-requirement" });
  await expect(banner(screen)).toBeVisible();
  await expect(requirementChip(screen)).toContainText("changed");
  await expect(submitButton(screen)).toBeDisabled();
  await reload(agent, screen);
  await expect(submitButton(screen)).toBeEnabled();
  await expect(radio(screen, "X-Real-IP")).toBeChecked();
  await submit(agent, screen);
});

test("Cited issue follows its stored copy", async ({ agent, screen }) => {
  const { projectId } = await open(screen, "question");
  const cited = topDialog(screen)
    .getByRole("list", { name: "Evidence", exact: true })
    .getByRole("link", /Issue 12/);
  await expect(cited).toContainText("open");
  await chatForgeItem(screen, { projectId, number: 12, state: "closed", load: true });
  await expect(banner(screen)).toBeVisible();
  await expect(cited).toContainText("closed");
  await reload(agent, screen);
  await expect(cited).toContainText("closed");
});

test("Awaited revision arrives", async ({ agent, screen }) => {
  const { drive } = await open(screen, "gate-awaiting");
  await expect(region(screen, "Waiting for a revision")).toContainText("Split the scenario");
  await expect(answerGroup(screen)).toHaveCount(0);
  await drive({ kind: "revise" });
  await expect(banner(screen)).toBeVisible();
  await reload(agent, screen);
  await expect(radio(screen, "Approve")).toBeVisible();
  await expect(topDialog(screen).getByRole("button", "Earlier rounds")).toBeVisible();
});

test("Revision waits for the reload", async ({ agent, screen }) => {
  const { drive } = await open(screen, "question");
  await expect(ask(screen)).toHaveText("Which header is trusted?");
  await drive({ kind: "revise", ask: "Which proxy header is trusted?" });
  await expect(banner(screen)).toBeVisible();
  await quietFor(NO_BANNER_MS, "the revised ask stays hidden behind the banner");
  await expect(ask(screen)).toHaveText("Which header is trusted?");
  await reload(agent, screen);
  await expect(ask(screen)).toHaveText("Which proxy header is trusted?");
});

test("Answered in another tab", async ({ agent, launch, screen }) => {
  const { id } = await open(screen, "question");
  const other = await launch({ name: "other-tab" });
  try {
    await openRequest(other.screen, id);
    await choose(agent, screen, "X-Real-IP");
    await submit(agent, screen);
    await expect(banner(other.screen)).toBeVisible();
    await expect(submitButton(other.screen)).toBeDisabled();
    await reload(other.agent, other.screen);
    await expect(region(other.screen, "Answered")).toContainText("X-Real-IP");
  } finally {
    await other.dispose();
  }
});

test("Own answer raises no banner", async ({ agent, screen }) => {
  await open(screen, "question");
  await choose(agent, screen, "X-Real-IP");
  await submit(agent, screen);
  await quietFor(NO_BANNER_MS, "the streams reopened by the answer raise no banner");
  await expect(banner(screen)).toHaveCount(0);
});

test("Reply arrives live", async ({ agent, screen }) => {
  const { drive } = await open(screen, "question");
  await choose(agent, screen, "X-Real-IP");
  await drive({ kind: "reply", text: "The proxy sets it" });
  await expect(discussionList(screen).getByRole("listitem")).toContainText("Agent");
  await expect(discussionList(screen)).toContainText("The proxy sets it");
  await quietFor(NO_BANNER_MS, "a reply raises no banner");
  await expect(banner(screen)).toHaveCount(0);
  await expect(radio(screen, "X-Real-IP")).toBeChecked();
  await submit(agent, screen);
});

test("Option removed by a revision", async ({ agent, screen }) => {
  const { id, drive } = await open(screen, "question");
  await choose(agent, screen, "X-Forwarded-For");
  await agent.act("Type {text} into the Notes field", { params: { text: "check the proxy" } });
  await expect(notesBox(screen)).toHaveValue("check the proxy");
  await expect
    .poll(() => getDraft(screen, `request:${id}`))
    .toMatchObject({ choice: "option:x-forwarded-for", notes: "check the proxy" });
  await drive({ kind: "remove-option", optionId: "x-forwarded-for" });
  await expect(banner(screen)).toBeVisible();
  await reload(agent, screen);
  await expect(radio(screen, "X-Real-IP")).toBeVisible();
  await expect(radio(screen, "X-Forwarded-For")).toHaveCount(0);
  await expect(topDialog(screen).getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(notesBox(screen)).toHaveValue("check the proxy");
});
