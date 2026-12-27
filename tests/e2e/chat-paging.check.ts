import { beforeEach, test, type WebContext, type WebRoute, type WebScreen } from "@e2e-dev/web";
import { expect, type Agent } from "e2e";
import { openPage } from "../../e2e/pending.ts";
import { chatDialog, chatMessages, openLoadedChat, settled } from "./support/chat-dialog.ts";
import { holdRequest, holdRoute } from "./support/hold-route.ts";
import { messageTop, scrollChatTo } from "./support/chat-scroll.ts";
import {
  chatForgeItem,
  chatMergeChange,
  chatPost,
  chatRoute,
  seedChat,
  type ChatSeedArg,
} from "./support/chat-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { keptRequests, remoteName, remoteNames, trackRemote } from "./support/tracking.ts";

const MESSAGES_REQUEST = /\/_app\/remote\/[^/]+\/getMessages(?![A-Za-z])/;
const NEWEST_ID_REQUEST = /\/_app\/remote\/[^/]+\/getNewestId(?![A-Za-z])/;
const SEND_REQUEST = /\/_app\/remote\/[^/]+\/sendMessage(?![A-Za-z])/;
const WATCH_REQUEST = /\/_app\/remote\/[^/]+\/watchChat(?![A-Za-z])/;
const REDIRECT_REQUEST = /\/_app\/remote\/[^/]+\/redirectMessage(?![A-Za-z])/;
/** The message the fixture posts after the first user message of a chat; later ones post none. */
const NOTICE = /The orchestrator is unavailable/;
/** How far a message may move when the loaded pages change, in pixels. */
const STILL_PX = 2;
/**
 * `filler <n>` shown after 1 to 6 older pages of 200 messages were loaded, also when one more
 * message follows them.
 */
const OLDER_PAGE_MARKS = [142, 112, 82, 52, 22, 1] as const;

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

/** The messages `filler 1` to `filler <count>`, all from the orchestrator. */
const fillers = (count: number) =>
  Array.from({ length: count }, (_, n) => ({
    author: "orchestrator" as const,
    text: `filler ${n + 1}`,
  }));

const filler = (screen: WebScreen, n: number) =>
  chatMessages(screen).filter({ has: screen.getByText(`filler ${n}`, { exact: true }) });

const control = (screen: WebScreen, label: "Jump to latest" | "New messages") =>
  chatDialog(screen).getByRole("button", label);

/** Opens the project page and its chat from there, so closing the chat leaves the `Chat` button. */
async function openFromProject(screen: WebScreen, agent: Agent, projectId: string): Promise<void> {
  await openPage(screen, `/projects/${projectId}`);
  await agent.act("Click the Chat button");
  await expect(filler(screen, 45)).toBeInViewport();
}

/** Loads the older page of 45 messages and brings `filler 1` into view. */
async function scrollToOldest(screen: WebScreen): Promise<void> {
  await scrollChatTo(screen, "top");
  await expect(filler(screen, 1)).toBeAttached();
  await scrollChatTo(screen, "top");
  await expect(filler(screen, 1)).toBeInViewport();
}

async function closeChat(screen: WebScreen, agent: Agent): Promise<void> {
  await agent.act("Press Escape to close the chat");
  await expect(screen.getByRole("dialog")).toHaveCount(0);
}

async function reopenChat(screen: WebScreen, agent: Agent): Promise<void> {
  await agent.act("Click the Chat button");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
}

/**
 * Keeps the copies of closed pages: SvelteKit drops one once the engine has collected its query,
 * which may or may not have happened by the time the chat opens again.
 */
const keptCopies = (context: WebContext) =>
  context.addInitScript(() => {
    window.FinalizationRegistry = class {
      register(): void {}
      unregister(): boolean {
        return false;
      }
      readonly [Symbol.toStringTag] = "FinalizationRegistry";
    };
  });

test("Message arrives while the chat is closed", async ({ agent, screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(45) });
  await openFromProject(screen, agent, projectId);
  await scrollToOldest(screen);
  await scrollChatTo(screen, { message: "filler 20" });
  await expect(filler(screen, 20)).toBeInViewport();
  await expect(filler(screen, 19)).not.toBeInViewport();
  await closeChat(screen, agent);
  await chatPost(screen, { projectId, author: "orchestrator", text: "filler 46" });
  await reopenChat(screen, agent);
  await expect(filler(screen, 20)).toBeInViewport();
  await expect(filler(screen, 19)).not.toBeInViewport();
  await expect(control(screen, "New messages")).toBeVisible();
  await scrollChatTo(screen, "bottom");
  await expect(filler(screen, 46)).toBeAttached();
  await expect(chatMessages(screen).getByText(/^filler \d+$/)).toHaveText(
    fillers(46).map(({ text }) => text),
  );
});

test("Reopened without a new message", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(45) });
  await openFromProject(screen, agent, projectId);
  await scrollToOldest(screen);
  await scrollChatTo(screen, { message: "filler 20" });
  await expect(filler(screen, 20)).toBeInViewport();
  await expect(filler(screen, 19)).not.toBeInViewport();
  await closeChat(screen, agent);
  const tracker = await trackRemote(context);
  await reopenChat(screen, agent);
  await settled(() => tracker.count);
  await expect(filler(screen, 20)).toBeInViewport();
  await expect(control(screen, "New messages")).toHaveCount(0);
  await expect(control(screen, "Jump to latest")).toBeVisible();
});

/**
 * Answers a mutation the server handled without the queries it refreshed, which the client then
 * treats as failed refreshes. `data` is a flattened graph whose first item names the parts.
 */
async function answerWithoutRefreshes(route: WebRoute): Promise<void> {
  const response = await route.fetch();
  const answer = JSON.parse(new TextDecoder().decode(await response.body()));
  const [{ q: refreshed, ...parts }, ...values] = JSON.parse(answer.data);
  if (refreshed === undefined) throw new Error("the mutation refreshed no query");
  await route.fulfill({
    status: response.status,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...answer, data: JSON.stringify([parts, ...values]) }),
  });
}

/** Loads both pages of 45 messages and makes `filler 20` the first message in view. */
async function readFromFiller20(screen: WebScreen): Promise<void> {
  await scrollToOldest(screen);
  await scrollChatTo(screen, { message: "filler 20" });
  await expectFiller20First(screen);
}

async function expectFiller20First(screen: WebScreen): Promise<void> {
  await expect(filler(screen, 20)).toBeInViewport();
  await expect(filler(screen, 19)).not.toBeInViewport();
}

/** Posts `filler <n>` while the newest page is not loaded; resolves once the page read its id. */
async function postUnloaded(
  context: WebContext,
  screen: WebScreen,
  projectId: string,
  n: number,
): Promise<void> {
  const posted = Promise.withResolvers<string>();
  const heard = context.waitForResponse(
    async (response) =>
      NEWEST_ID_REQUEST.test(response.url) &&
      new TextDecoder().decode(await response.body()).includes(await posted.promise),
  );
  posted.resolve(
    await chatPost(screen, { projectId, author: "orchestrator", text: `filler ${n}` }),
  );
  await heard;
}

test("Remembered pages cannot be read again", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(45) });
  await openFromProject(screen, agent, projectId);
  await readFromFiller20(screen);
  await closeChat(screen, agent);
  await chatPost(screen, { projectId, author: "orchestrator", text: "filler 46" });
  // Both remembered pages fail; the newest page, read next, does not.
  await context.route(MESSAGES_REQUEST, (route) => route.abort(), { times: 2 });
  await reopenChat(screen, agent);
  await expect(control(screen, "New messages")).toBeVisible();
  await expectFiller20First(screen);
  await scrollChatTo(screen, "bottom");
  await expect(filler(screen, 46)).toBeInViewport();
});

test("Reopening reads each page once", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(45) });
  await openFromProject(screen, agent, projectId);
  await readFromFiller20(screen);
  await postUnloaded(context, screen, projectId, 46);
  await expect(control(screen, "New messages")).toBeVisible();
  await closeChat(screen, agent);
  const tracker = await trackRemote(context);
  await reopenChat(screen, agent);
  await expect(control(screen, "New messages")).toBeVisible();
  await settled(() => tracker.count);
  const urlsOf = (name: string) =>
    keptRequests(tracker).flatMap(({ url }) => (remoteName(url) === name ? [url] : []));
  expect(urlsOf("getNewestId")).toHaveLength(1);
  expect(urlsOf("getMessages")).toHaveLength(2);
  expect(new Set(urlsOf("getMessages")).size).toBe(2);
});

/** Rows of a fractional height: a rounded scroll position leaves a sliver of the row above in view. */
const fractionalRows = (context: WebContext) =>
  context.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.fontSize = "17px";
    });
  });

test("Reopened three times in a row", async ({ agent, context, screen }) => {
  await fractionalRows(context);
  const { projectId } = await seedChat(screen, { messages: fillers(45) });
  await openFromProject(screen, agent, projectId);
  await scrollToOldest(screen);
  await scrollChatTo(screen, { message: "filler 20" });
  await expect(filler(screen, 19)).not.toBeInViewport({ ratio: 0.5 });
  const tracker = await trackRemote(context);
  for (let round = 1; round <= 3; round += 1) {
    await closeChat(screen, agent);
    await reopenChat(screen, agent);
    await settled(() => tracker.count);
    await expect(filler(screen, 20)).toBeInViewport({ ratio: 0.9 });
    await expect(filler(screen, 19)).not.toBeInViewport({ ratio: 0.5 });
  }
});

test("Next page of an arrival cannot be read", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(45) });
  await openFromProject(screen, agent, projectId);
  await scrollToOldest(screen);
  await scrollChatTo(screen, "bottom");
  await expect(filler(screen, 45)).toBeInViewport();
  await expect(control(screen, "Jump to latest")).toHaveCount(0);
  // The full newest page is read for the arrival; the next page, which holds it, fails.
  let reads = 0;
  await context.route(MESSAGES_REQUEST, (route) => {
    reads += 1;
    return reads === 1 ? route.continue() : route.abort();
  });
  await chatPost(screen, { projectId, author: "orchestrator", text: "filler 46" });
  await expect(control(screen, "New messages")).toBeVisible();
  await expect(filler(screen, 46)).toHaveCount(0);
  await context.unroute(MESSAGES_REQUEST);
  await agent.act("Click the New messages button in the chat");
  await expect(filler(screen, 46)).toBeInViewport();
  await expect(control(screen, "New messages")).toHaveCount(0);
});

test("Message arrives while the newest page loads", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(45) });
  await openFromProject(screen, agent, projectId);
  await readFromFiller20(screen);
  await postUnloaded(context, screen, projectId, 46);
  const first = await holdRoute(context, "getMessages");
  await scrollChatTo(screen, "bottom");
  await first.reached;
  await postUnloaded(context, screen, projectId, 47);
  const second = await holdRoute(context, "getMessages");
  first.release();
  await second.reached;
  await postUnloaded(context, screen, projectId, 48);
  const third = await holdRoute(context, "getMessages");
  second.release();
  await third.reached;
  await expect(filler(screen, 47)).toBeAttached();
  await expect(filler(screen, 48)).toHaveCount(0);
  third.release();
  await expect(filler(screen, 48)).toBeAttached();
  await expect(chatMessages(screen).getByText(/^filler 4[6-8]$/)).toHaveText([
    "filler 46",
    "filler 47",
    "filler 48",
  ]);
});

test("Page of a send could not be refreshed", async ({ agent, context, screen }) => {
  // The notice of this user message is the only one: the send under test posts none.
  const { projectId } = await seedChat(screen, {
    messages: [...fillers(3), { author: "user", text: "an earlier question" }],
  });
  // Without live versions, only the send itself can read the page again.
  await context.route(WATCH_REQUEST, (route) => route.abort());
  await openLoadedChat(screen, projectId);
  await expect(chatMessages(screen).filter({ hasText: NOTICE })).toBeInViewport();
  await context.route(SEND_REQUEST, answerWithoutRefreshes, { times: 1 });
  await agent.act("Type {text} in the Message box, then click Send", {
    params: { text: "sent without a refresh" },
  });
  await expect(chatMessages(screen).filter({ hasText: "sent without a refresh" })).toBeInViewport();
});

/** Loads `pages` older pages of 200 messages, one scroll each. */
async function loadOlder(screen: WebScreen, pages: number): Promise<void> {
  for (const mark of OLDER_PAGE_MARKS.slice(0, pages)) {
    await scrollChatTo(screen, "top");
    await expect(filler(screen, mark)).toBeAttached();
  }
}

/** Scrolls an open chat of 200 messages to `filler 1`; the newest page is then not loaded. */
async function scrollToOldestOf200(screen: WebScreen): Promise<void> {
  await expect(filler(screen, 200)).toBeInViewport();
  await loadOlder(screen, OLDER_PAGE_MARKS.length);
  await scrollChatTo(screen, "top");
  await expect(filler(screen, 1)).toBeInViewport();
}

/** Opens a chat of 200 messages with 5 pages loaded and holds the read of the sixth. */
async function holdSixthPage(context: WebContext, screen: WebScreen) {
  const { projectId } = await seedChat(screen, { messages: fillers(200) });
  await openLoadedChat(screen, projectId);
  await expect(filler(screen, 200)).toBeInViewport();
  await loadOlder(screen, 4);
  const held = await holdRoute(context, "getMessages");
  await scrollChatTo(screen, "top");
  await held.reached;
  return held;
}

async function expectStill(screen: WebScreen, text: string, before: number): Promise<void> {
  expect(Math.abs((await messageTop(screen, text)) - before)).toBeLessThan(STILL_PX);
}

test("View stays while a page is dropped", async ({ context, screen }) => {
  const older = await holdSixthPage(context, screen);
  await expect(filler(screen, 52)).toBeInViewport();
  const topOfOldest = await messageTop(screen, "filler 52");
  older.release();
  await expect(filler(screen, 22)).toBeAttached();
  await expectStill(screen, "filler 52", topOfOldest);
  await expect(filler(screen, 200)).toHaveCount(0);
  expect(await chatMessages(screen).count()).toBeLessThanOrEqual(150);
  // Towards newer: the page dropped now is above the view.
  const newer = await holdRoute(context, "getMessages");
  await scrollChatTo(screen, "bottom");
  await newer.reached;
  await expect(filler(screen, 170)).toBeInViewport();
  const topOfNewest = await messageTop(screen, "filler 170");
  newer.release();
  await expect(filler(screen, 171)).toBeAttached();
  await expectStill(screen, "filler 170", topOfNewest);
  await expect(filler(screen, 22)).toHaveCount(0);
  expect(await chatMessages(screen).count()).toBeLessThanOrEqual(150);
});

test("Scroll away while a page loads", async ({ context, screen }) => {
  const held = await holdSixthPage(context, screen);
  await scrollChatTo(screen, "bottom");
  await expect(filler(screen, 200)).toBeInViewport();
  const tracker = await trackRemote(context);
  held.release();
  await held.delivered;
  await settled(() => tracker.count);
  await expect(filler(screen, 200)).toBeInViewport();
  await expect(filler(screen, 50)).toHaveCount(0);
});

test("Routing change refreshes loaded pages only", async ({ context, screen }) => {
  const { projectId, ids } = await seedChat(screen, {
    messages: [...fillers(199), { author: "user", text: "filler 200" }],
  });
  await openLoadedChat(screen, projectId);
  await expect(chatMessages(screen).filter({ hasText: NOTICE })).toBeInViewport();
  await scrollToOldestOf200(screen);
  const tracker = await trackRemote(context);
  await settled(() => tracker.count);
  tracker.clear();
  await chatRoute(screen, { projectId, messageId: ids["message-200"] ?? "", decision: "reply" });
  await settled(() => tracker.count);
  const reads = remoteNames(tracker).filter((name) => name === "getMessages").length;
  expect(reads).toBeGreaterThanOrEqual(1);
  expect(reads).toBeLessThanOrEqual(5);
});

test("New message while reading history", async ({ context, screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(200) });
  await openLoadedChat(screen, projectId);
  await scrollToOldestOf200(screen);
  const tracker = await trackRemote(context);
  await chatPost(screen, { projectId, author: "orchestrator", text: "filler 201" });
  await expect(control(screen, "New messages")).toBeVisible();
  await settled(() => tracker.count);
  await expect(filler(screen, 1)).toBeInViewport();
  expect(remoteNames(tracker)).not.toContain("getMessages");
});

test("Page cannot be read", async ({ context, screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(45) });
  await openLoadedChat(screen, projectId);
  await expect(filler(screen, 45)).toBeInViewport();
  await context.route(MESSAGES_REQUEST, (route) => route.abort(), { times: 1 });
  const tracker = await trackRemote(context);
  await scrollChatTo(screen, "top");
  await settled(() => tracker.count);
  await expect(chatMessages(screen)).toHaveCount(30);
  await scrollChatTo(screen, "bottom");
  await expect(filler(screen, 45)).toBeInViewport();
  await scrollChatTo(screen, "top");
  await expect(chatMessages(screen)).toHaveCount(45);
});

test("Scroll up during a send", async ({ agent, context, screen }) => {
  // The notice of this user message is the only one: nothing but the send changes the chat.
  const { projectId } = await seedChat(screen, {
    messages: [...fillers(44), { author: "user", text: "filler 45" }],
  });
  await openLoadedChat(screen, projectId);
  await expect(chatMessages(screen).filter({ hasText: NOTICE })).toBeInViewport();
  const held = await holdRoute(context, "sendMessage");
  await agent.act("Type {text} in the Message box, then click Send", {
    params: { text: "sent before scrolling up" },
  });
  await held.reached;
  await scrollToOldest(screen);
  await expect(control(screen, "Jump to latest")).toBeVisible();
  await expect(control(screen, "New messages")).toHaveCount(0);
  held.release();
  await expect(control(screen, "New messages")).toBeVisible();
  await expect(filler(screen, 1)).toBeInViewport();
  await agent.act("Click the New messages button in the chat");
  await expect(
    chatMessages(screen).filter({ hasText: "sent before scrolling up" }),
  ).toBeInViewport();
});

/** 44 messages and a routed user message, the newest, with the change it can be sent to. */
const redirectable = () => ({
  changes: [{ name: "auth-refresh", start: true }],
  messages: [
    ...fillers(44),
    {
      author: "user" as const,
      text: "route me somewhere",
      routing: { decision: "reply" as const },
    },
  ],
});

const routedLine = (screen: WebScreen) =>
  chatMessages(screen).filter({ hasText: "route me somewhere" });

test("Refused redirect after scrolling up", async ({ agent, context, screen }) => {
  const { projectId, ids } = await seedChat(screen, redirectable());
  await openLoadedChat(screen, projectId);
  await expect(chatMessages(screen).filter({ hasText: NOTICE })).toBeInViewport();
  const line = routedLine(screen);
  await agent.act(
    "Open Redirect on the message route me somewhere and choose Send to change…, then stop without choosing a change",
  );
  await expect(line.getByRole("button", "auth-refresh", { exact: false })).toBeVisible();
  // Hold back the related refresh, so the closed change is still offered when it is chosen.
  await context.route(/getRelated/, (route) => route.abort());
  await chatMergeChange(screen, { projectId, changeId: ids["auth-refresh"] ?? "" });
  const held = await holdRoute(context, "redirectMessage");
  await agent.act("Click the auth-refresh button under the message route me somewhere, once");
  await held.reached;
  await scrollToOldest(screen);
  await expect(line).toContainText("redirected");
  held.release();
  await expect(line.getByRole("alert")).toHaveText("change closed");
  await expect(line).toContainText("→ answered");
  await expect(line).not.toContainText("redirected");
});

test("Page of a redirect could not be refreshed", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, redirectable());
  // Without live versions, only the redirect itself can read the page again.
  await context.route(WATCH_REQUEST, (route) => route.abort());
  await openLoadedChat(screen, projectId);
  await expect(chatMessages(screen).filter({ hasText: NOTICE })).toBeInViewport();
  const line = routedLine(screen);
  await context.route(REDIRECT_REQUEST, answerWithoutRefreshes, { times: 1 });
  const tracker = await trackRemote(context);
  await agent.act("Open Redirect on the message route me somewhere and choose Shape it");
  await settled(() => tracker.count);
  await expect(line).toContainText("redirected");
});

test("Follows past a full page", async ({ screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(31) });
  await openLoadedChat(screen, projectId);
  await expect(filler(screen, 31)).toBeInViewport();
  await scrollChatTo(screen, "top");
  await expect(filler(screen, 1)).toBeAttached();
  await scrollChatTo(screen, "bottom");
  await expect(filler(screen, 31)).toBeInViewport();
  await expect(control(screen, "Jump to latest")).toHaveCount(0);
  for (let n = 32; n <= 62; n += 1) {
    await chatPost(screen, { projectId, author: "orchestrator", text: `filler ${n}` });
  }
  await expect(filler(screen, 62)).toBeInViewport();
  await expect(control(screen, "New messages")).toHaveCount(0);
  await expect(control(screen, "Jump to latest")).toHaveCount(0);
});

test("Send past a full page", async ({ agent, context, screen }) => {
  // With the notice of the user message, the newest page holds 30 messages once it is anchored.
  const { projectId } = await seedChat(screen, {
    messages: [...fillers(44), { author: "user", text: "filler 45" }],
  });
  await openLoadedChat(screen, projectId);
  const notice = chatMessages(screen).filter({ hasText: NOTICE });
  await expect(notice).toBeInViewport();
  await scrollToOldest(screen);
  await scrollChatTo(screen, "bottom");
  await expect(notice).toBeInViewport();
  await expect(control(screen, "Jump to latest")).toHaveCount(0);
  const tracker = await trackRemote(context);
  await agent.act("Type {text} in the Message box, then click Send", {
    params: { text: "sent past a full page" },
  });
  await expect(chatMessages(screen).last()).toContainText("sent past a full page");
  await expect(chatMessages(screen).last()).toBeInViewport();
  await settled(() => tracker.count);
  expect(remoteNames(tracker).filter((n) => n === "getMessages")).toHaveLength(1);
  await expect(control(screen, "New messages")).toHaveCount(0);
  await expect(control(screen, "Jump to latest")).toHaveCount(0);
});

test("Jump during a load wins", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(45) });
  await openLoadedChat(screen, projectId);
  await expect(filler(screen, 45)).toBeInViewport();
  const held = await holdRoute(context, "getMessages");
  await scrollChatTo(screen, "top");
  await held.reached;
  await agent.act("Click the Jump to latest button in the chat");
  await expect(control(screen, "Jump to latest")).toHaveCount(0);
  const tracker = await trackRemote(context);
  held.release();
  await held.delivered;
  await settled(() => tracker.count);
  await expect(filler(screen, 45)).toBeInViewport();
  await expect(filler(screen, 1)).toHaveCount(0);
  await expect(chatMessages(screen)).toHaveCount(30);
});

test("Message arrives while the jump is read", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(45) });
  await openFromProject(screen, agent, projectId);
  await scrollToOldest(screen);
  await postUnloaded(context, screen, projectId, 46);
  const held = await holdRoute(context, "getMessages");
  // Posted and released while the step runs: a click whose read stays held changes nothing on screen.
  const arriveWhileHeld = async () => {
    await held.reached;
    await postUnloaded(context, screen, projectId, 47);
    held.release();
  };
  await Promise.all([agent.act("Click the New messages button in the chat"), arriveWhileHeld()]);
  await expect(filler(screen, 47)).toBeInViewport();
  await expect(control(screen, "New messages")).toHaveCount(0);
});

test("Reopened while no page can be read", async ({ agent, context, screen }) => {
  await keptCopies(context);
  const { projectId } = await seedChat(screen, { messages: fillers(45) });
  await openFromProject(screen, agent, projectId);
  await readFromFiller20(screen);
  await closeChat(screen, agent);
  await chatPost(screen, { projectId, author: "orchestrator", text: "filler 46" });
  await context.route(MESSAGES_REQUEST, (route) => route.abort());
  const tracker = await trackRemote(context);
  await reopenChat(screen, agent);
  await expect(filler(screen, 20)).toBeInViewport();
  await settled(() => tracker.count);
  // The copy of the newest page read at the first opening: `filler 16` to `filler 45`.
  await expect(chatMessages(screen)).toHaveCount(30);
  await expect(filler(screen, 45)).toBeAttached();
  await expectFiller20First(screen);
  await expect(chatDialog(screen).getByText("Chat could not be loaded")).toHaveCount(0);
  await context.unroute(MESSAGES_REQUEST);
  await agent.act("Click the Jump to latest button in the chat");
  await expect(filler(screen, 46)).toBeInViewport();
});

test("Short chat shows no control", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(2) });
  await openPage(screen, `/projects/${projectId}`);
  const tracker = await trackRemote(context);
  await agent.act("Click the Chat button");
  await expect(filler(screen, 2)).toBeInViewport();
  await settled(() => tracker.count);
  await expect(control(screen, "Jump to latest")).toHaveCount(0);
  await expect(control(screen, "New messages")).toHaveCount(0);
  expect(remoteNames(tracker).filter((name) => name === "getMessages")).toHaveLength(1);
});

/** A change and an open issue, and after `count` fillers a message with a chip of each. */
const chipped = (count: number) => ({
  changes: [{ name: "auth-refresh", start: true }],
  forgeItems: [
    {
      number: 1,
      kind: "issue" as const,
      title: "First issue",
      state: "open" as const,
      copy: "open" as const,
    },
  ],
  messages: [
    ...fillers(count),
    {
      author: "orchestrator" as const,
      text: "chips {change:auth-refresh} @[#1](ref:issue/1@1)",
    },
  ],
});

function chipsOf(screen: WebScreen) {
  const message = chatMessages(screen).filter({ hasText: "chips" });
  return {
    change: message.getByRole("button", "auth-refresh", { exact: false }),
    issue: message.getByRole("link", "First issue", { exact: false }),
  };
}

async function expectOldChips(screen: WebScreen): Promise<void> {
  await expect(chipsOf(screen).change).not.toContainText("merged");
  await expect(chipsOf(screen).issue).toContainText("open");
}

async function expectNewChips(screen: WebScreen): Promise<void> {
  await expect(chipsOf(screen).change).toContainText("merged");
  await expect(chipsOf(screen).issue).toContainText("closed");
}

/** Merges the change and closes the issue of `chipped`. */
async function changeChipped(
  screen: WebScreen,
  projectId: string,
  changeId: string,
): Promise<void> {
  await chatMergeChange(screen, { projectId, changeId });
  await chatForgeItem(screen, { projectId, number: 1, state: "closed", load: true });
}

test("Chips of a page loaded again are current", async ({ context, screen }) => {
  await keptCopies(context);
  const { projectId, ids } = await seedChat(screen, chipped(199));
  await openLoadedChat(screen, projectId);
  await expectOldChips(screen);
  await loadOlder(screen, OLDER_PAGE_MARKS.length);
  await expect(chatMessages(screen).filter({ hasText: "chips" })).toHaveCount(0);
  const tracker = await trackRemote(context);
  await changeChipped(screen, projectId, ids["auth-refresh"] ?? "");
  await settled(() => tracker.count);
  await scrollChatTo(screen, "bottom");
  await expect(filler(screen, 170)).toBeAttached();
  await settled(() => tracker.count);
  tracker.clear();
  await scrollChatTo(screen, "bottom");
  await expect(chatMessages(screen).filter({ hasText: "chips" })).toBeAttached();
  await expectNewChips(screen);
  await settled(() => tracker.count);
  expect(chipReads(tracker)).toEqual(["resolveForgeItem", "resolveRef"]);
});

test("Chips of a reopened chat are current", async ({ agent, context, screen }) => {
  await keptCopies(context);
  const { projectId, ids } = await seedChat(screen, chipped(3));
  await openPage(screen, `/projects/${projectId}`);
  await agent.act("Click the Chat button");
  await expectOldChips(screen);
  await closeChat(screen, agent);
  await changeChipped(screen, projectId, ids["auth-refresh"] ?? "");
  // A chip that was never shown shares the batch with the cached ones.
  const unseen = `@[unseen](ref:change/${ids["auth-refresh"] ?? ""}@9)`;
  await chatPost(screen, { projectId, author: "orchestrator", text: `later ${unseen}` });
  const tracker = await trackRemote(context);
  await reopenChat(screen, agent);
  await expectNewChips(screen);
  await settled(() => tracker.count);
  expect(chipReads(tracker)).toEqual(["resolveForgeItem", "resolveRef"]);
});

/** The remote requests that resolve chips, sorted. */
const chipReads = (tracker: Parameters<typeof remoteNames>[0]): string[] =>
  remoteNames(tracker)
    .filter((name) => name.startsWith("resolve"))
    .toSorted();

test("Chips of a page shown first cost one batch each", async ({ context, screen }) => {
  const chips = chipped(0);
  const { projectId } = await seedChat(screen, {
    ...chips,
    messages: [...chips.messages, ...fillers(44)],
  });
  await openLoadedChat(screen, projectId);
  await expect(filler(screen, 44)).toBeInViewport();
  const tracker = await trackRemote(context);
  await scrollChatTo(screen, "top");
  await expectOldChips(screen);
  await settled(() => tracker.count);
  expect(chipReads(tracker)).toEqual(["resolveForgeItem", "resolveRef"]);
});

test("Anchoring reads no chip again", async ({ context, screen }) => {
  const { projectId } = await seedChat(screen, chipped(44));
  await openLoadedChat(screen, projectId);
  await expectOldChips(screen);
  const tracker = await trackRemote(context);
  await scrollChatTo(screen, "top");
  await expect(filler(screen, 1)).toBeAttached();
  await settled(() => tracker.count);
  expect(chipReads(tracker)).toEqual([]);
});

/** `count` messages of which the oldest is a routed user message. */
const redirectableOld = (count: number) => ({
  messages: [
    {
      author: "user" as const,
      text: "route me somewhere",
      routing: { decision: "command" as const },
    },
    ...fillers(count).slice(1),
  ],
});

/** Posts `filler <n>` while a redirect of the message in view is on its way to the server. */
async function postDuringRedirect(
  { context, screen, agent }: { context: WebContext; screen: WebScreen; agent: Agent },
  projectId: string,
  n: number,
): Promise<void> {
  const held = await holdRequest(context, "redirectMessage");
  await agent.act("Open Redirect on the message route me somewhere and choose Just answer");
  await held.reached;
  await chatPost(screen, { projectId, author: "orchestrator", text: `filler ${n}` });
  held.release();
}

test("Message arrives during a redirect of an old page", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, redirectableOld(45));
  await openLoadedChat(screen, projectId);
  await expect(filler(screen, 45)).toBeInViewport();
  await scrollChatTo(screen, "top");
  await expect(routedLine(screen)).toBeAttached();
  await scrollChatTo(screen, "top");
  await expect(routedLine(screen)).toBeInViewport();
  await expect(control(screen, "Jump to latest")).toBeVisible();
  await postDuringRedirect({ context, screen, agent }, projectId, 46);
  await expect(control(screen, "New messages")).toBeVisible();
  await scrollChatTo(screen, "bottom");
  await expect(filler(screen, 46)).toBeInViewport();
});

test("Message arrives during a redirect while the newest page is not loaded", async ({
  agent,
  context,
  screen,
}) => {
  const { projectId } = await seedChat(screen, redirectableOld(200));
  await openLoadedChat(screen, projectId);
  await expect(filler(screen, 200)).toBeInViewport();
  await loadOlder(screen, 5);
  await scrollChatTo(screen, "top");
  await expect(routedLine(screen)).toBeAttached();
  await scrollChatTo(screen, "top");
  await expect(routedLine(screen)).toBeInViewport();
  await expect(filler(screen, 200)).toHaveCount(0);
  await expect(control(screen, "Jump to latest")).toBeVisible();
  await postDuringRedirect({ context, screen, agent }, projectId, 201);
  await expect(control(screen, "New messages")).toBeVisible();
  await expect(routedLine(screen)).toBeInViewport();
});

/** 3 fillers and a message with a widget of a started change. */
const carded = () => ({
  changes: [{ name: "auth-refresh", start: true }],
  messages: [
    ...fillers(3),
    { author: "orchestrator" as const, text: "carded", widgets: ["{change:auth-refresh}"] },
  ],
});

const changeCard = (screen: WebScreen) =>
  screen.locator('[data-card="change"]', { within: chatDialog(screen) });

test("Card of a reopened chat is current", async ({ agent, context, screen }) => {
  await keptCopies(context);
  const { projectId, ids } = await seedChat(screen, carded());
  await openPage(screen, `/projects/${projectId}`);
  await agent.act("Click the Chat button");
  await expect(changeCard(screen)).toContainText("phase define");
  await closeChat(screen, agent);
  await chatMergeChange(screen, { projectId, changeId: ids["auth-refresh"] ?? "" });
  await reopenChat(screen, agent);
  await expect(changeCard(screen)).toContainText("merged");
});

const ASKED = "limit the login too";
const QUESTION = "Where should this go?";
/** Messages between the asked one and its question that make 151 with the notice: 6 pages. */
const PAST_THE_WINDOW = 148;
/** `filler <n>` shown after 1 to 4 older pages of `askedFarBack(PAST_THE_WINDOW)` were loaded. */
const ASKED_PAGE_MARKS = [90, 60, 30, 1] as const;

/**
 * A question about the oldest message, `between` fillers newer than it and older than the question,
 * and the next `after` fillers newer than the question.
 */
const askedFarBack = (between: number, after = 0): ChatSeedArg => ({
  changes: [{ name: "auth-refresh", start: true, mergeAfter: true }],
  messages: [
    { author: "user", text: ASKED },
    ...fillers(between),
    {
      author: "orchestrator",
      text: QUESTION,
      question: {
        about: 1,
        choices: [{ decision: "attach", change: "auth-refresh" }, { decision: "reply" }],
      },
    },
    ...fillers(between + after).slice(between),
  ],
});

const askedLine = (screen: WebScreen) => chatMessages(screen).filter({ hasText: ASKED });
const questionLine = (screen: WebScreen) => chatMessages(screen).filter({ hasText: QUESTION });
const justAnswer = (screen: WebScreen) =>
  chatDialog(screen).getByRole("group", "Choices").getByRole("button", "Just answer");

/** Opens the chat of `askedFarBack(between)` without live versions: only mutations read pages. */
async function openAskedFarBack(context: WebContext, screen: WebScreen, between: number) {
  const { projectId } = await seedChat(screen, askedFarBack(between));
  await context.route(WATCH_REQUEST, (route) => route.abort());
  await openLoadedChat(screen, projectId);
  await expect(questionLine(screen)).toBeInViewport();
}

/** Scrolls up until the message asked about is loaded and the question's page is dropped. */
async function scrollToAsked(screen: WebScreen): Promise<void> {
  for (const mark of ASKED_PAGE_MARKS) {
    await scrollChatTo(screen, "top");
    await expect(filler(screen, mark)).toBeAttached();
  }
  await scrollChatTo(screen, "top");
  await expect(askedLine(screen)).toBeInViewport();
  await expect(questionLine(screen)).toHaveCount(0);
}

/** `filler <n>` shown after 1 to 6 older pages of `askedFarBack(PAST_THE_WINDOW, 40)` were loaded. */
const OLD_QUESTION_PAGE_MARKS = [130, 100, 70, 40, 10, 1] as const;

test("Question page loads during a redirect", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, askedFarBack(PAST_THE_WINDOW, 40));
  // Without live versions, only the redirect itself can read the question's page again.
  await context.route(WATCH_REQUEST, (route) => route.abort());
  await openLoadedChat(screen, projectId);
  await expect(filler(screen, 188)).toBeInViewport();
  // The page of the question is the second newest, so it is dropped with the newest one.
  for (const mark of OLD_QUESTION_PAGE_MARKS) {
    await scrollChatTo(screen, "top");
    await expect(filler(screen, mark)).toBeAttached();
  }
  await scrollChatTo(screen, "top");
  await expect(askedLine(screen)).toBeInViewport();
  await expect(questionLine(screen)).toHaveCount(0);
  // The server gets the redirect only after the question's page was read again.
  const held = await holdRequest(context, "redirectMessage");
  await agent.act(`Open Redirect on the message ${ASKED} and choose Just answer`);
  await held.reached;
  await scrollChatTo(screen, "bottom");
  await expect(justAnswer(screen)).toBeEnabled();
  held.release();
  await expect(justAnswer(screen)).toBeDisabled();
});

test("Redirect clears the refusal of a dropped question", async ({ agent, context, screen }) => {
  await openAskedFarBack(context, screen, PAST_THE_WINDOW);
  await agent.act("Click the Add to auth-refresh button under the orchestrator's question, once");
  await expect(questionLine(screen).getByRole("alert")).toHaveText("change closed");
  await scrollToAsked(screen);
  await agent.act(`Open Redirect on the message ${ASKED} and choose Just answer`);
  await expect(askedLine(screen)).toContainText("redirected");
  await scrollChatTo(screen, "bottom");
  await expect(questionLine(screen)).toBeAttached();
  await expect(questionLine(screen).getByRole("alert")).toHaveCount(0);
});

test("Pick while the page of its message loads", async ({ agent, context, screen }) => {
  await openAskedFarBack(context, screen, 40);
  const older = await holdRoute(context, "getMessages");
  await scrollChatTo(screen, "top");
  await older.reached;
  const tracker = await trackRemote(context);
  const answered = context.waitForResponse((r) => remoteName(r.url) === "answerQuestion");
  await agent.act("Click the Just answer button under the orchestrator's question");
  await answered;
  await settled(() => tracker.count);
  await expect(justAnswer(screen)).toHaveAttribute("aria-pressed", "true");
  older.release();
  await expect(askedLine(screen)).toContainText("→ answered");
  await expect(askedLine(screen)).not.toContainText("waiting for your choice");
});
