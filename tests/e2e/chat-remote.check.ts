import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { whenHydrated } from "../../e2e/pending.ts";
import {
  chatDialog,
  chatMessages,
  openChat,
  openLoadedChat,
  openQuietChat,
  settled,
} from "./support/chat-dialog.ts";
import { holdRoute } from "./support/hold-route.ts";
import { chatCalls, chatPost, seedChat, type ChatSeedArg } from "./support/chat-seed.ts";
import { statusOf } from "./support/remote-bridge.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { failAll, gateRequests } from "./support/timelines-dialog.ts";
import { remoteNames } from "./support/tracking.ts";

const CHAT_REMOTE = "/src/lib/features/chat/remote/chat.remote.ts";
const SEND_REQUEST = /\/_app\/remote\/[^/]+\/sendMessage(?![A-Za-z])/;

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const stored = (screen: WebScreen, text: string) =>
  chatMessages(screen)
    .filter({ hasText: text })
    .filter({ has: screen.getByText("You", { exact: false }) });

test("Send refreshes in the same request", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  const tracker = await openQuietChat(context, screen, projectId);
  await agent.act("Type {text} in the Message box, then click Send", {
    params: { text: "hello from the composer" },
  });
  await expect(stored(screen, "hello from the composer")).toBeVisible();
  await settled(() => tracker.count);
  expect(remoteNames(tracker).filter((n) => n === "sendMessage")).toHaveLength(1);
  expect(remoteNames(tracker)).not.toContain("getMessages");
});

test("Redirect refreshes in the same request", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "user", text: "route me", routing: { decision: "command" } }],
  });
  const tracker = await openQuietChat(context, screen, projectId);
  const line = chatMessages(screen).filter({ hasText: "route me" });
  await expect(line).toContainText("→ command");
  // The response is held back: the client override shows the new routing before it arrives.
  const held = await holdRoute(context, "redirectMessage");
  await agent.act("Open Redirect on the message route me and choose Just answer");
  await held.reached;
  await expect(line).toContainText("→ answered");
  held.release();
  await expect(line).toContainText("redirected");
  await settled(() => tracker.count);
  expect(remoteNames(tracker).filter((n) => n === "redirectMessage")).toHaveLength(1);
  expect(remoteNames(tracker)).not.toContain("getMessages");
  await expect(line).toContainText("→ answered");
});

/** A chat whose one user message waits for the user's pick. */
const QUESTION_CHAT: ChatSeedArg = {
  messages: [
    { author: "user", text: "limit the login too" },
    {
      author: "orchestrator",
      text: "Where should this go?",
      question: {
        about: 1,
        choices: [{ decision: "reply" }, { decision: "shape", title: "Login limits" }],
      },
    },
  ],
};

test("Pick refreshes in the same request", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, QUESTION_CHAT);
  const tracker = await openQuietChat(context, screen, projectId);
  const line = chatMessages(screen).filter({ hasText: "limit the login too" });
  const answer = chatDialog(screen)
    .getByRole("group", "Choices")
    .getByRole("button", "Just answer");
  await expect(line).toContainText("waiting for your choice");
  // The response is held back: the client override disables the buttons before it arrives. A message
  // stored before the server handles the pick can then only be shown by that response.
  const meanwhile = chatMessages(screen).filter({ hasText: "posted during the pick" });
  const held = await holdRoute(context, "answerQuestion", () =>
    chatPost(screen, { projectId, author: "orchestrator", text: "posted during the pick" }),
  );
  await agent.act("Click the Just answer button under the orchestrator's question");
  await held.reached;
  await expect(answer).toBeDisabled();
  await expect(answer).toHaveAttribute("aria-pressed", "true");
  await expect(line).toContainText("→ answered");
  await expect(meanwhile).toHaveCount(0);
  held.release();
  await expect(meanwhile).toHaveCount(1);
  await settled(() => tracker.count);
  expect(remoteNames(tracker).filter((n) => n === "answerQuestion")).toHaveLength(1);
  expect(remoteNames(tracker)).not.toContain("getMessages");
  await expect(line).toContainText("→ answered");
  await expect(line).not.toContainText("waiting for your choice");
  await expect(answer).toBeDisabled();
  await expect(answer).toHaveAttribute("aria-pressed", "true");
});

test("Unknown question is refused", async ({ screen }) => {
  const { projectId, ids } = await seedChat(screen, QUESTION_CHAT);
  await openChat(screen, projectId);
  const line = chatMessages(screen).filter({ hasText: "limit the login too" });
  await expect(line).toContainText("waiting for your choice");
  for (const questionId of ["msg-999999", ids["message-1"] ?? ""]) {
    await expect
      .poll(() =>
        statusOf(screen, CHAT_REMOTE, "answerQuestion", { projectId, questionId, choice: 0 }),
      )
      .toBe(404);
  }
  await screen.reload();
  await whenHydrated(screen);
  await expect(line).toContainText("waiting for your choice");
});

const redirectSeed = {
  shapings: [{ title: "Rate limits" }],
  messages: [
    {
      author: "user" as const,
      text: "what about bursts?",
      routing: { decision: "reply" as const },
    },
  ],
};

test("Redirect search is running", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, redirectSeed);
  await openLoadedChat(screen, projectId);
  const line = chatMessages(screen).filter({ hasText: "what about bursts?" });
  const gate = await gateRequests(context, "searchRefs");
  await agent.act("Open Redirect on the message what about bursts? and choose Add to Shaping…");
  await agent.act("Type {text} in the Search Shapings box. The list may keep searching", {
    params: { text: "rate" },
  });
  await gate.reached;
  await expect(line).toContainText("Searching…");
  await expect(line).not.toContainText("No open Shaping");
  gate.release();
  await expect(line.getByRole("button", "Rate limits")).toBeVisible();
});

test("Redirect search fails", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, redirectSeed);
  await openLoadedChat(screen, projectId);
  const line = chatMessages(screen).filter({ hasText: "what about bursts?" });
  await failAll(context, "searchRefs");
  await agent.act("Open Redirect on the message what about bursts? and choose Send to change…");
  await expect(line).toContainText("Search unavailable");
  await expect(line).not.toContainText("No open change");
});

test("Unknown project is refused", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(screen, projectId);
  await settled(async () => (await chatCalls(screen)).listMessages);
  const before = await chatCalls(screen);
  await expect
    .poll(() => statusOf(screen, CHAT_REMOTE, "getMessages", { projectId: "no-such-project" }))
    .toBe(404);
  expect(await statusOf(screen, CHAT_REMOTE, "getNewestId", "no-such-project")).toBe(404);
  expect((await chatCalls(screen)).listMessages).toBe(before.listMessages);
});

test("Retry stores one message", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openLoadedChat(screen, projectId);
  const sends: string[] = [];
  let lost = false;
  await context.route(SEND_REQUEST, async (route) => {
    sends.push(route.request.postData ?? "");
    if (lost) return route.continue();
    lost = true;
    // The server stores the message; the response never reaches the client.
    await route.fetch();
    await route.abort();
  });
  await agent.act("Type {text} in the Message box, then click Send", {
    params: { text: "sent twice" },
  });
  const alert = chatDialog(screen).getByRole("alert");
  await expect(alert).toBeVisible();
  await agent.act("Click the Send button to send the message again");
  await expect(alert).toHaveCount(0);
  await expect.poll(() => sends.length).toBe(2);
  await expect(stored(screen, "sent twice")).toHaveCount(1);
  await screen.reload();
  await whenHydrated(screen);
  await expect(stored(screen, "sent twice")).toHaveCount(1);
});

test("Edited text after a failed send", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openLoadedChat(screen, projectId);
  await context.route(SEND_REQUEST, (route) => route.abort(), { times: 1 });
  await agent.act("Type {text} in the Message box, then click Send", {
    params: { text: "first wording" },
  });
  await expect(chatDialog(screen).getByRole("alert")).toBeVisible();
  await agent.act("Replace the text of the Message box with {text}, then click Send", {
    params: { text: "second wording" },
  });
  await expect(stored(screen, "second wording")).toHaveCount(1);
  await expect(stored(screen, "first wording")).toHaveCount(0);
  await screen.reload();
  await whenHydrated(screen);
  await expect(stored(screen, "second wording")).toHaveCount(1);
  await expect(stored(screen, "first wording")).toHaveCount(0);
});

test("Messages unavailable", async ({ context, screen }) => {
  const { projectId } = await seedChat(screen, {
    changes: [{ name: "define-gate", start: true }],
    requests: [{ change: "define-gate", ask: "Define gate (2)", whyNow: "Blocks the change" }],
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await context.route(/\/_app\/remote\/[^/]+\/getMessages(?![A-Za-z])/, (route) => route.abort());
  await openChat(screen, projectId);
  const group = (name: string) => chatDialog(screen).getByRole("group", name);
  await expect(group("In this conversation")).toContainText("Unavailable");
  await expect(group("Waiting for you")).toContainText("Define gate (2)");
  await expect(group("Running now")).toContainText("define-gate");
});
