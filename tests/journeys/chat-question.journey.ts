import { beforeEach, describe, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedChat, type ChatSeed } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";
import { remoteName } from "../e2e/support/tracking.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

const ASKED = "also limit the login endpoint";
const QUESTION = "Where should the login limit go?";

/** A chat whose one user message waits for the user's pick. */
const questionChat = (change: { mergeAfter?: boolean } = {}): ChatSeed => ({
  changes: [{ name: "per-ip-cap", start: true, ...change }],
  messages: [
    { author: "user", text: ASKED },
    {
      author: "orchestrator",
      text: QUESTION,
      question: {
        about: 1,
        choices: [
          { decision: "attach", change: "per-ip-cap" },
          { decision: "shape", title: "Login limits" },
        ],
      },
    },
  ],
});

async function openQuestionChat(screen: WebScreen, chat: ChatSeed = questionChat()) {
  const { projectId } = await seedChat(screen, chat);
  await openPage(screen, `/?d=chat:${projectId}`);
  return projectId;
}

const asked = (screen: WebScreen) =>
  screen.getByRole("listitem").filter({ hasText: ASKED }).filter({ hasText: "You" });

const choice = (screen: WebScreen, name: string) =>
  screen.getByRole("group", "Choices").getByRole("button", name, { exact: false });

/** Loads the chat again, so what it shows is what was stored. */
const reopenChat = (screen: WebScreen, projectId: string) =>
  openPage(screen, `/?d=chat:${projectId}`);

const questionItem = (screen: WebScreen) =>
  screen.getByRole("listitem").filter({ hasText: QUESTION });

test("Question choices / Pick a change", async ({ agent, context, screen }) => {
  const projectId = await openQuestionChat(screen);
  const stored = context.waitForResponse((r) => remoteName(r.url) === "answerQuestion");
  await agent.act("Click the Add to per-ip-cap button under the orchestrator's question");
  await expect(asked(screen).getByRole("button", /per-ip-cap/)).toBeVisible();
  await stored;
  await reopenChat(screen, projectId);
  await expect(asked(screen).getByRole("button", /per-ip-cap/)).toBeVisible();
  await expect(choice(screen, "Add to per-ip-cap")).toBeDisabled();
  await expect(choice(screen, "Add to per-ip-cap")).toHaveAttribute("aria-pressed", "true");
  await expect(choice(screen, "Open a Shaping: Login limits")).toBeDisabled();
});

test("Question choices / Pick a new Shaping", async ({ agent, context, screen }) => {
  const projectId = await openQuestionChat(screen);
  const stored = context.waitForResponse((r) => remoteName(r.url) === "answerQuestion");
  await agent.act(
    "Click the Open a Shaping: Login limits button under the orchestrator's question",
  );
  await expect(asked(screen)).toContainText("→ Shaping");
  await stored;
  await reopenChat(screen, projectId);
  await expect(asked(screen)).toContainText("→ Shaping");
  const chosen = choice(screen, "Open a Shaping: Login limits");
  await expect(chosen).toBeDisabled();
  await expect(chosen).toHaveAttribute("aria-pressed", "true");
  await openPage(screen, `/projects/${projectId}/shapings`);
  await expect(screen.getByText("Login limits")).toBeVisible();
});

test("Question choices / Pick is refused", async ({ agent, screen }) => {
  await openQuestionChat(screen, questionChat({ mergeAfter: true }));
  await agent.act("Click the Add to per-ip-cap button under the orchestrator's question, once");
  await expect(questionItem(screen).getByRole("alert")).toHaveText("change closed");
  await expect(choice(screen, "Add to per-ip-cap")).toBeEnabled();
  await expect(choice(screen, "Open a Shaping: Login limits")).toBeEnabled();
  await expect(asked(screen)).toContainText("waiting for your choice");
});

test("Settled questions / Settled through the menu", async ({ agent, screen }) => {
  await openQuestionChat(screen, {
    changes: [
      { name: "per-ip-cap", start: true },
      { name: "audit-log", start: true },
    ],
    messages: questionChat().messages,
  });
  await agent.act(`Open Redirect on the message ${ASKED} and choose Send to change…`);
  await agent.act("Choose the change audit-log");
  await expect(asked(screen).getByRole("button", /audit-log/)).toBeVisible();
  for (const name of ["Add to per-ip-cap", "Open a Shaping: Login limits"]) {
    await expect(choice(screen, name)).toBeDisabled();
    await expect(choice(screen, name)).not.toHaveAttribute("aria-pressed", "true");
  }
});

describe("a message whose question is open", () => {
  beforeEach(async ({ screen }) => {
    await openQuestionChat(screen);
  });

  test("Routing line / Waiting for a choice", async ({ agent, screen }) => {
    await expect(asked(screen)).toContainText("→ waiting for your choice");
    await agent.act(`Open the Redirect menu of the message ${ASKED}`);
    await expect(screen.getByRole("menuitem", "Just answer")).toBeEnabled();
  });

  test("Redirect a message / Just answer while a question is open", async ({ agent, screen }) => {
    await agent.act(`Open Redirect on the message ${ASKED} and choose Just answer`);
    await expect(asked(screen)).toContainText("→ answered");
    await expect(choice(screen, "Add to per-ip-cap")).toBeDisabled();
    await expect(choice(screen, "Open a Shaping: Login limits")).toBeDisabled();
  });
});
