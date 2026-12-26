import { beforeEach, describe, test, type WebScreen } from "@e2e-dev/web";
import { expect, type Agent } from "e2e";
import { resetFixture, seedRequest, type SeededRequest } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";
import { fixPlatform } from "../../e2e/platform.ts";
import { inputLog, logInput } from "../e2e/support/input-log.ts";
import {
  answerGroup,
  ask,
  discussionList,
  messageBox,
  notesBox,
  openRequest,
  radio,
  region,
  submitButton,
} from "../e2e/support/requests-dialog.ts";
import { topDialog } from "../e2e/support/timelines-dialog.ts";
import type { RequestScenario } from "../../apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts";

const OPEN_WAITING_ROW =
  "Click the question Which header is trusted? in the Waiting for you list of the chat";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

const requestId = ({ ids }: SeededRequest): string => ids["request"] ?? "";

async function open(screen: WebScreen, scenario: RequestScenario = "question"): Promise<void> {
  await openRequest(screen, requestId(await seedRequest(screen, scenario)));
}

async function choose(agent: Agent, screen: WebScreen, option: string): Promise<void> {
  await agent.act("Select the {option} radio button only; do not click any button", {
    params: { option },
  });
  await expect(radio(screen, option)).toBeChecked();
}

async function typeNotes(agent: Agent, screen: WebScreen, text: string): Promise<void> {
  await agent.act("Type {text} into the Notes field", { params: { text } });
  await expect(notesBox(screen)).toHaveValue(text);
}

async function submit(agent: Agent): Promise<void> {
  await agent.act("Click the Submit answer button");
}

async function expectStillOpen(screen: WebScreen): Promise<void> {
  await expect(answerGroup(screen)).toBeVisible();
  await expect(submitButton(screen)).toBeVisible();
  await expect(region(screen, "Answered")).toHaveCount(0);
}

test("Discussion in the dialog / Message does not answer", async ({ agent, screen }) => {
  await open(screen);
  await agent.act("Type {text} into the Message to the agent box, then click Send message", {
    params: { text: "why not use the socket address?" },
  });
  await expect(discussionList(screen)).toContainText(/You[\s\S]*why not use the socket address\?/);
  await expect(messageBox(screen)).toHaveValue("");
  await expect(radio(screen, "X-Real-IP")).toBeVisible();
  await expect(radio(screen, "X-Forwarded-For")).toBeVisible();
  await expectStillOpen(screen);
});

test("Answer options / Submit without a choice", async ({ agent, screen }) => {
  await open(screen);
  await submit(agent);
  await expect(topDialog(screen)).toContainText("Choose an answer.");
  await expectStillOpen(screen);
});

test("Answer options / Option that needs notes", async ({ agent, screen }) => {
  await open(screen, "needs-notes");
  await choose(agent, screen, "Skip the check");
  await submit(agent);
  await expect(topDialog(screen)).toContainText("This answer needs notes.");
  await expectStillOpen(screen);
});

test("Answering in the dialog / Answer a question", async ({ agent, screen }) => {
  const seeded = await seedRequest(screen, "question");
  await openPage(screen, `/projects/${seeded.projectId}?d=request:${requestId(seeded)}`);
  await expect(screen.getByText("1 waiting for you")).toBeVisible();
  await choose(agent, screen, "X-Real-IP");
  await typeNotes(agent, screen, "behind Nginx");
  await submit(agent);
  await expect(region(screen, "Answered")).toContainText("X-Real-IP");
  await expect(region(screen, "Answered")).toContainText("behind Nginx");
  await expect(answerGroup(screen)).toHaveCount(0);
  await expect(messageBox(screen)).toHaveCount(0);
  await expect(screen.getByText(/waiting for you/)).toHaveCount(0);
});

test("Submit shortcut / Submit with the keyboard", async ({ agent, screen, context }) => {
  await fixPlatform(context);
  await logInput(context);
  await open(screen);
  await choose(agent, screen, "X-Real-IP");
  await agent.act(
    "Focus the Notes field and press Control+Enter there with the key press action; do not click any button",
  );
  await expect(region(screen, "Answered")).toContainText("X-Real-IP");
  const log = await inputLog(screen);
  expect(log).toContain("Control+Enter on no control");
  expect(log).not.toContain("click on Submit answer");
});

test("Question answers / Own answer", async ({ agent, screen }) => {
  await open(screen);
  await choose(agent, screen, "Write my own answer");
  const own = topDialog(screen).getByRole("textbox", { name: "Your answer", exact: true });
  await agent.act("Type {text} into the Your answer field", {
    params: { text: "Use the socket address" },
  });
  await expect(own).toHaveValue("Use the socket address");
  await submit(agent);
  await expect(region(screen, "Answered")).toContainText("Use the socket address");
});

describe("a question opened from the chat", () => {
  async function openChat(screen: WebScreen, scenario: RequestScenario): Promise<void> {
    const { projectId } = await seedRequest(screen, scenario);
    await openPage(screen, `/projects/${projectId}?d=chat:${projectId}`);
  }

  async function openRow(agent: Agent, screen: WebScreen): Promise<void> {
    await agent.act(OPEN_WAITING_ROW);
    await expect(screen.getByRole("dialog")).toHaveCount(2);
    await expect(ask(screen)).toHaveText("Which header is trusted?");
  }

  test("Question answers / Answer later", async ({ agent, screen }) => {
    await openChat(screen, "not-blocking");
    await openRow(agent, screen);
    await typeNotes(agent, screen, "ask the proxy team");
    await agent.act("Click the Answer later button");
    await expect(screen.getByRole("dialog")).toHaveCount(1);
    await openRow(agent, screen);
    await expectStillOpen(screen);
    await expect(notesBox(screen)).toHaveValue("ask the proxy team");
  });

  test("Draft answer / Draft answer survives closing", async ({ agent, screen }) => {
    await openChat(screen, "question");
    await openRow(agent, screen);
    await choose(agent, screen, "X-Forwarded-For");
    await typeNotes(agent, screen, "check the proxy");
    await agent.act("Close the top dialog, the question, with its close control");
    await expect(screen.getByRole("dialog")).toHaveCount(1);
    await openRow(agent, screen);
    await expect(radio(screen, "X-Forwarded-For")).toBeChecked();
    await expect(notesBox(screen)).toHaveValue("check the proxy");
  });
});

test("Request changes in the dialog / Request changes on a gate", async ({ agent, screen }) => {
  await open(screen, "gate");
  await choose(agent, screen, "Request changes");
  await typeNotes(agent, screen, "Split the scenario");
  await submit(agent);
  await expect(region(screen, "Waiting for a revision")).toContainText("Split the scenario");
  await expect(answerGroup(screen)).toHaveCount(0);
});

test("Main view per request kind / Kind without a view", async ({ agent, screen }) => {
  await open(screen, "gate");
  await expect(topDialog(screen)).toContainText(
    "This request has no view of its own yet. Check the evidence before you answer.",
  );
  await choose(agent, screen, "Approve");
  await submit(agent);
  await expect(region(screen, "Answered")).toContainText("Approve");
});
