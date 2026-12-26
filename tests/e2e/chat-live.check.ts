import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import {
  chatDialog,
  chatMessages,
  chipMarkup,
  openChat,
  openLoadedChat,
  openQuietChat,
  settled,
} from "./support/chat-dialog.ts";
import { holdRoute } from "./support/hold-route.ts";
import {
  chatAnswerRequest,
  chatAsk,
  chatCalls,
  chatForgeItem,
  chatMergeChange,
  chatOpenRequest,
  chatPost,
  chatRemoveProject,
  chatRoute,
  seedChat,
} from "./support/chat-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { remoteNames } from "./support/tracking.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const message = (screen: WebScreen, text: string) => chatMessages(screen).filter({ hasText: text });

const newMessages = (screen: WebScreen) =>
  chatDialog(screen).getByRole("button", "New messages", { exact: false });

const longMessages = () =>
  Array.from({ length: 25 }, (_, n) => ({
    author: "orchestrator" as const,
    text: `filler ${n + 1}\nsecond line\nthird line`,
  }));

test("New message arrives live", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(screen, projectId);
  await expect(message(screen, "first message")).toBeVisible();
  await chatPost(screen, { projectId, author: "orchestrator", text: "second message" });
  await expect(chatMessages(screen).last()).toContainText("second message");
});

/** Scrolls the conversation of the chat to its very top. */
const scrollChatToTop = (screen: WebScreen) =>
  screen.evaluate(() => {
    const list = [...document.querySelectorAll("[data-chat-list]")].at(-1);
    if (list === undefined) throw new Error("no chat list");
    list.scrollTop = 0;
    return null;
  });

test("New messages control", async ({ agent, screen }) => {
  const { projectId } = await seedChat(screen, { messages: longMessages() });
  await openLoadedChat(screen, projectId);
  await expect(message(screen, "filler 25")).toBeInViewport();
  await scrollChatToTop(screen);
  await expect(message(screen, "filler 25")).not.toBeInViewport();
  const control = newMessages(screen);
  // Start state only: the app reads the position when the message arrives, so no wait is needed.
  await expect(control).toHaveCount(0);
  await chatPost(screen, { projectId, author: "orchestrator", text: "arrived while scrolled up" });
  await expect(control).toBeVisible();
  await expect(message(screen, "arrived while scrolled up")).not.toBeInViewport();
  await agent.act("Click the New messages button in the chat");
  await expect(message(screen, "arrived while scrolled up")).toBeInViewport();
});

// A scroll event still pending when the message arrives cannot be arranged through `agent.act`.
test("Message arrives right after the user scrolls up", async ({ screen }) => {
  const { projectId } = await seedChat(screen, { messages: longMessages() });
  await openChat(screen, projectId);
  await expect(message(screen, "filler 25")).toBeInViewport();
  const control = newMessages(screen);
  await expect(control).toHaveCount(0);
  // Swallow the scroll event before the app sees it: the app's scroll state is still "at the bottom".
  await screen.evaluate(() => {
    const list = [...document.querySelectorAll("[data-chat-list]")].at(-1);
    if (list === undefined) throw new Error("no chat list");
    const stop = (event: Event): void => event.stopImmediatePropagation();
    window.addEventListener("scroll", stop, { capture: true });
    list.scrollTop = 0;
    Object.assign(window, { stopScroll: stop });
    return null;
  });
  await chatPost(screen, { projectId, author: "orchestrator", text: "arrived while scrolled up" });
  await expect(control).toBeVisible();
  await expect(message(screen, "arrived while scrolled up")).not.toBeInViewport();
  await screen.evaluate(() => {
    const stop = Reflect.get(window, "stopScroll") as EventListener;
    window.removeEventListener("scroll", stop, { capture: true });
    return null;
  });
});

test("View at the bottom follows", async ({ screen }) => {
  const { projectId } = await seedChat(screen, { messages: longMessages() });
  await openChat(screen, projectId);
  await expect(message(screen, "filler 25")).toBeInViewport();
  await chatPost(screen, {
    projectId,
    author: "orchestrator",
    text: "tall arrival\nline 2\nline 3\nline 4\nline 5\nline 6",
  });
  await expect(message(screen, "tall arrival")).toBeInViewport();
  await expect(newMessages(screen)).toHaveCount(0);
});

test("First message of an empty chat follows", async ({ screen }) => {
  const { projectId } = await seedChat(screen, { messages: [] });
  await openChat(screen, projectId);
  await chatPost(screen, { projectId, author: "orchestrator", text: "first ever" });
  await expect(message(screen, "first ever")).toBeVisible();
  await expect(newMessages(screen)).toHaveCount(0);
});

test("New message raises no banner", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(screen, projectId);
  await chatPost(screen, { projectId, author: "orchestrator", text: "second message" });
  await expect(message(screen, "second message")).toBeVisible();
  // Negative check over a settle window: the banner must not show up late either.
  const banner = chatDialog(screen).getByText("Content changed", { exact: false });
  expect(await settled(() => banner.count(), 4)).toBe(0);
  // The same locator does match the banner, so the zero above means something.
  await chatRemoveProject(screen, { projectId });
  await expect(banner).toBeVisible();
});

test("Project removed while the chat is open", async ({ agent, screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openLoadedChat(screen, projectId);
  await expect(message(screen, "first message")).toBeVisible();
  await chatRemoveProject(screen, { projectId });
  const gone = chatDialog(screen);
  await expect(gone.getByText("Content changed", { exact: false })).toBeVisible();
  await agent.act("Click the Reload button in the dialog");
  await expect(gone.getByText("Not found", { exact: false })).toBeVisible();
  await expect(gone).toContainText("chat");
  await expect(gone).toContainText(projectId);
});

test("Widget updates live", async ({ screen }) => {
  const ask = "Define gate (2)";
  const { projectId, ids } = await seedChat(screen, {
    changes: [{ name: "define-gate", start: true }],
    requests: [{ change: "define-gate", ask, whyNow: "Blocks the change" }],
    messages: [{ author: "orchestrator", text: "Please decide", widgets: [`{request:${ask}}`] }],
  });
  await openChat(screen, projectId);
  const card = screen.locator('[data-card="request"]', { within: chatDialog(screen) });
  await expect(card).toContainText(ask);
  await expect(card).not.toContainText("answered");
  await chatAnswerRequest(screen, { projectId, requestId: ids[ask] ?? "" });
  await expect(card).toContainText("answered");
});

test("Routing arrives live", async ({ screen }) => {
  const { projectId, ids } = await seedChat(screen, {
    messages: [{ author: "user", text: "please answer me" }],
  });
  await openChat(screen, projectId);
  const line = message(screen, "please answer me");
  await expect(line).toContainText("routing…");
  await chatRoute(screen, { projectId, messageId: ids["message-1"] ?? "", decision: "reply" });
  await expect(line).toContainText("→ answered");
  await expect(line).not.toContainText("routing…");
});

test("Question arrives live", async ({ screen }) => {
  const { projectId, ids } = await seedChat(screen, {
    messages: [{ author: "user", text: "limit the login too" }],
  });
  await openChat(screen, projectId);
  await expect(message(screen, "limit the login too")).toContainText("routing…");
  await chatAsk(screen, { projectId, messageId: ids["message-1"] ?? "" });
  const choices = chatDialog(screen).getByRole("group", "Choices");
  await expect(message(screen, "Where should this go?")).toBeVisible();
  await expect(choices.getByRole("button", "Just answer")).toBeEnabled();
  await expect(choices.getByRole("button", "Open a Shaping: Login limits")).toBeEnabled();
  await expect(message(screen, "limit the login too")).toContainText("waiting for your choice");
});

test("Waiting list updates live", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    changes: [{ name: "auth-refresh" }],
    messages: [{ author: "orchestrator", text: "hello" }],
  });
  await openChat(screen, projectId);
  const waiting = screen
    .locator("div", { within: chatDialog(screen) })
    .filter({ has: screen.getByRole("button", "Waiting for you", { exact: false }) })
    .last();
  const none = waiting.getByText("None", { exact: false });
  await expect(none).toBeVisible();
  await chatOpenRequest(screen, { projectId, change: "auth-refresh" });
  await expect(waiting.getByRole("button", /Question about auth-refresh/)).toBeVisible();
  await expect(none).toHaveCount(0);
});

test("Refused redirect", async ({ agent, context, screen }) => {
  const { projectId, ids } = await seedChat(screen, {
    changes: [{ name: "auth-refresh", start: true }],
    messages: [{ author: "user", text: "route me somewhere", routing: { decision: "reply" } }],
  });
  await openLoadedChat(screen, projectId);
  const line = message(screen, "route me somewhere");
  await expect(line).toContainText("→ answered");
  await agent.act(
    "Open Redirect on the message route me somewhere and choose Send to change…, then stop without choosing a change",
  );
  const target = line.getByRole("button", "auth-refresh", { exact: false });
  await expect(target).toBeVisible();
  // Hold back the related refresh, so the closed change is still offered when it is chosen.
  await context.route(/getRelated/, (route) => route.abort());
  await chatMergeChange(screen, { projectId, changeId: ids["auth-refresh"] ?? "" });
  await agent.act("Click the auth-refresh button under the message route me somewhere, once");
  await expect(line.getByRole("alert")).toHaveText("change closed");
  await expect(line).toContainText("→ answered");
  await expect(line).not.toContainText("redirected");
});

test("A redirect clears the refusal under the question", async ({ agent, context, screen }) => {
  const { projectId, ids } = await seedChat(screen, {
    changes: [{ name: "auth-refresh", start: true }],
    messages: [
      { author: "user", text: "limit the login too" },
      {
        author: "orchestrator",
        text: "Where should this go?",
        question: {
          about: 1,
          choices: [{ decision: "reply" }, { decision: "attach", change: "auth-refresh" }],
        },
      },
    ],
  });
  await openLoadedChat(screen, projectId);
  const choices = chatDialog(screen).getByRole("group", "Choices");
  await expect(choices.getByRole("button", "Add to auth-refresh")).toBeEnabled();
  // Hold back the related refresh, so the closed change is still offered when it is picked.
  await context.route(/getRelated/, (route) => route.abort());
  await chatMergeChange(screen, { projectId, changeId: ids["auth-refresh"] ?? "" });
  await agent.act("Click the Add to auth-refresh button under the orchestrator's question, once");
  const refusal = message(screen, "Where should this go?").getByRole("alert");
  await expect(refusal).toHaveText("change closed");
  await agent.act("Open Redirect on the message limit the login too and choose Just answer");
  await expect(message(screen, "limit the login too")).toContainText("redirected");
  await expect(refusal).toHaveCount(0);
});

test("A choice with the longest title stays inside its group", async ({ screen }) => {
  const title = "x".repeat(120);
  const { projectId } = await seedChat(screen, {
    messages: [
      { author: "user", text: "limit the login too" },
      {
        author: "orchestrator",
        text: "Where should this go?",
        question: { about: 1, choices: [{ decision: "reply" }, { decision: "shape", title }] },
      },
    ],
  });
  await openChat(screen, projectId);
  const choices = chatDialog(screen).getByRole("group", "Choices");
  // Ratio 1: no part of the button is clipped by the scrolling list around the group.
  await expect(choices.getByRole("button", title, { exact: false })).toBeInViewport({ ratio: 1 });
});

/** The data frames of a stream the page opened; each one is the text after `data: `. */
async function framesOf(url: string, signal: AbortSignal) {
  const frames: string[] = [];
  const response = await fetch(url, { headers: { accept: "text/event-stream" }, signal });
  const reader = response.body?.getReader();
  if (reader === undefined) throw new Error("the stream has no body");
  const decoder = new TextDecoder();
  let buffer = "";
  void (async () => {
    for (;;) {
      const chunk = await reader.read().catch(() => ({ done: true, value: undefined }));
      if (chunk.done) return;
      buffer += decoder.decode(chunk.value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() ?? "";
      for (const part of parts) if (part.startsWith("data: ")) frames.push(part.slice(6));
    }
  })();
  return frames;
}

test("Live stream yields versions only", async ({ context, screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  const opened = context.waitForRequest((r) => r.url.includes("/watchChat"));
  const [request] = await Promise.all([opened, openChat(screen, projectId)]);
  const abort = new AbortController();
  try {
    // Read from the test process, outside the page.
    const frames = await framesOf(request.url, abort.signal);
    await expect.poll(() => frames.length).toBeGreaterThanOrEqual(1);
    const before = frames.length;
    await chatPost(screen, {
      projectId,
      author: "orchestrator",
      text: "secret text of the new message",
    });
    await expect.poll(() => frames.length).toBeGreaterThan(before);
    expect(frames.join("\n")).not.toContain("secret text");
    expect(frames.join("\n")).toMatch(/latest/);
  } finally {
    abort.abort();
  }
});

test("Live stream stops on disconnect", async ({ launch, screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  const viewer = await launch({ name: "viewer" });
  await openChat(viewer.screen, projectId);
  const versions = async () => (await chatCalls(screen)).versions;
  const watching = await versions();
  await chatPost(screen, { projectId, author: "orchestrator", text: "seen by the viewer" });
  await expect.poll(versions).toBeGreaterThan(watching);
  await viewer.dispose();
  // The server notices the closed connection after a while: wait for a long quiet window.
  const closed = await settled(versions, 8);
  await chatPost(screen, { projectId, author: "orchestrator", text: "nobody watches" });
  const after = await settled(versions, 4);
  expect(after).toBe(closed);
});

const forgeReadsOf = async (screen: WebScreen) => (await chatCalls(screen)).forgeReads;

/** Issue 12 `Rate limit bug`, open, with a fresh copy. */
const RATE_LIMIT_BUG = {
  number: 12,
  kind: "issue",
  title: "Rate limit bug",
  state: "open",
  copy: "open",
} as const;

test("Change event does not read the forge", async ({ context, screen }) => {
  const { projectId } = await seedChat(screen, {
    changes: [{ name: "auth-refresh" }],
    forgeItems: [RATE_LIMIT_BUG],
    messages: [{ author: "orchestrator", text: `see ${chipMarkup("#12", "issue", 12)}` }],
  });
  const tracker = await openQuietChat(context, screen, projectId);
  await expect(message(screen, "see").getByRole("link", /Rate limit bug/)).toBeVisible();
  const reads = () => forgeReadsOf(screen);
  const settledReads = await settled(reads);
  tracker.clear();
  const related = (await chatCalls(screen)).related;
  // Starting the change publishes `change.started`, then the question publishes `request.opened`.
  await chatOpenRequest(screen, { projectId, change: "auth-refresh" });
  await expect.poll(async () => (await chatCalls(screen)).related).toBeGreaterThan(related);
  await expect(
    chatDialog(screen).getByText("Question about auth-refresh", { exact: false }).first(),
  ).toBeVisible();
  expect(await settled(reads)).toBe(settledReads);
  expect(remoteNames(tracker)).toContain("getRelated");
  expect(remoteNames(tracker)).not.toContain("resolveForgeItem");
});

test("New forge chip is resolved once", async ({ context, screen }) => {
  const { projectId } = await seedChat(screen, {
    forgeItems: [
      { number: 1, kind: "issue", title: "First issue", state: "open" },
      { number: 2, kind: "pull-request", title: "First pull request", state: "open" },
    ],
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  const tracker = await openQuietChat(context, screen, projectId);
  const reads = () => forgeReadsOf(screen);
  const before = await settled(reads);
  await chatPost(screen, {
    projectId,
    author: "orchestrator",
    text: `both ${chipMarkup("#1", "issue", 1)} ${chipMarkup("#2", "pull-request", 2)}`,
  });
  const arrived = message(screen, "both");
  await expect(arrived.getByRole("link", /First issue/)).toBeVisible();
  await expect(arrived.getByRole("link", /First pull request/)).toBeVisible();
  expect((await settled(reads)) - before).toBe(1);
  expect(remoteNames(tracker).filter((n) => n === "refreshForgeItems")).toHaveLength(1);
});

test("Issue card updates live", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    forgeItems: [RATE_LIMIT_BUG],
    messages: [{ author: "orchestrator", text: "Look here", widgets: ["ref:issue/12@1"] }],
  });
  await openChat(screen, projectId);
  const card = screen.locator('[data-card="forge"]', { within: chatDialog(screen) });
  await expect(card).toContainText("Rate limit bug");
  await expect(card).toContainText("open");
  await chatForgeItem(screen, { projectId, number: 12, state: "closed", load: true });
  await expect(card).toContainText("closed");
});

test("Earlier chip of the same item", async ({ agent, screen }) => {
  const { projectId } = await seedChat(screen, {
    forgeItems: [RATE_LIMIT_BUG],
    messages: [{ author: "orchestrator", text: `earlier ${chipMarkup("#12", "issue", 12)}` }],
  });
  await openLoadedChat(screen, projectId);
  const earlier = message(screen, "earlier").getByRole("link", /Rate limit bug/);
  await expect(earlier).toContainText("open");
  // Closed on the forge only: the stored copy still says `open` and is fresh.
  await chatForgeItem(screen, { projectId, number: 12, state: "closed", load: false });
  await expect(earlier).toContainText("open");
  // The `#` picker lists open items of the forge only; the prefix searches the stored copies.
  await agent.act("Type {text} in the Message box", { params: { text: "@is:rate" } });
  await expect(screen.getByRole("listbox", "References")).toBeVisible();
  await agent.act("Choose the issue Rate limit bug in the picker");
  await expect(screen.getByRole("listbox", "References")).toHaveCount(0);
  await agent.act("Press Enter in the Message box");
  const chips = chatMessages(screen).getByRole("link", /Rate limit bug/);
  await expect(chips).toHaveCount(2);
  await expect(chips.first()).toContainText("closed");
  await expect(chips.last()).toContainText("closed");
});

test("Event during a send is refreshed", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  const tracker = await openQuietChat(context, screen, projectId);
  const held = await holdRoute(context, "sendMessage");
  await agent.act("Type {text} in the Message box, then click Send", {
    params: { text: "sent while an event happens" },
  });
  await expect(chatDialog(screen).getByRole("button", "Send")).toBeDisabled();
  await held.reached;
  // The server stored the send; this message arrives while its response is still on the way.
  await chatPost(screen, { projectId, author: "orchestrator", text: "posted during the send" });
  held.release();
  await expect(message(screen, "posted during the send")).toBeVisible();
  await expect(message(screen, "sent while an event happens")).toBeVisible();
  await settled(() => tracker.count);
  // One read for the event; the send itself added none.
  expect(remoteNames(tracker).filter((n) => n === "getMessages")).toHaveLength(1);
  expect(remoteNames(tracker).filter((n) => n === "sendMessage")).toHaveLength(1);
});

test("Chat loads over a stack of three dialogs", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: "over the stack" }],
  });
  await screen.navigate(`/?d=fixture:cs1&d=fixture:cs2&d=fixture:cs3&d=chat:${projectId}`);
  await expect(message(screen, "over the stack")).toBeVisible();
});
