import { beforeEach, test, type WebContext, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { whenHydrated, whenLoaded } from "../../e2e/pending.ts";
import { chatDialog, chatMessages, holdRoute, openChat, settled } from "./support/chat-dialog.ts";
import { chatCalls, seedChat } from "./support/chat-seed.ts";
import { openLoaded } from "./support/loaded-screen.ts";
import { statusOf } from "./support/remote-bridge.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { remoteNames, trackRemote } from "./support/tracking.ts";

const CHAT_REMOTE = "/src/lib/features/chat/remote/chat.remote.ts";
const SEND_REQUEST = /\/_app\/remote\/[^/]+\/sendMessage(?![A-Za-z])/;

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const stored = (screen: WebScreen, text: string) =>
  chatMessages(screen)
    .filter({ hasText: text })
    .filter({ has: screen.getByText("You") });

/** Opens the chat and waits for the page to settle, so an agent step records only its own effect. */
async function openLoadedChat(screen: WebScreen, projectId: string): Promise<void> {
  await openChat(screen, projectId);
  await whenLoaded(screen);
}

/** Opens the chat, waits until the page sends nothing more, then tracks its remote requests. */
async function openQuietChat(context: WebContext, screen: WebScreen, projectId: string) {
  await openLoaded(context, screen, `/?d=chat:${projectId}`, ["watchChat"]);
  await expect(chatDialog(screen).getByRole("textbox", "Message")).toBeVisible();
  await whenLoaded(screen);
  const settling = await context.trackRequests(undefined, { captureBodies: false });
  await settled(() => settling.count);
  await settling.stop();
  return trackRemote(context);
}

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
