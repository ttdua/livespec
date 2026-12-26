import { beforeEach, test, type WebContext, type WebRoute, type WebScreen } from "@e2e-dev/web";
import { expect, type Agent } from "e2e";
import { openPage } from "../../e2e/pending.ts";
import {
  chatDialog,
  chatMessages,
  holdRoute,
  openLoadedChat,
  settled,
} from "./support/chat-dialog.ts";
import { scrollChatTo } from "./support/chat-scroll.ts";
import { chatPost, seedChat } from "./support/chat-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { keptRequests, remoteName, trackRemote } from "./support/tracking.ts";

const MESSAGES_REQUEST = /\/_app\/remote\/[^/]+\/getMessages(?![A-Za-z])/;
const NEWEST_ID_REQUEST = /\/_app\/remote\/[^/]+\/getNewestId(?![A-Za-z])/;
const SEND_REQUEST = /\/_app\/remote\/[^/]+\/sendMessage(?![A-Za-z])/;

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

/** Posts `filler <n>` while the newest page is not loaded; resolves once the page heard of it. */
async function postUnloaded(
  context: WebContext,
  screen: WebScreen,
  projectId: string,
  n: number,
): Promise<void> {
  const heard = context.waitForRequest(NEWEST_ID_REQUEST);
  await chatPost(screen, { projectId, author: "orchestrator", text: `filler ${n}` });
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

test("Reopening reads each page and the newest id once", async ({ agent, context, screen }) => {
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

test("Messages keep arriving while a page loads", async ({ agent, context, screen }) => {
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
});

test("Page of a send could not be refreshed", async ({ agent, context, screen }) => {
  const { projectId } = await seedChat(screen, { messages: fillers(3) });
  await openLoadedChat(screen, projectId);
  await expect(filler(screen, 3)).toBeInViewport();
  await context.route(SEND_REQUEST, answerWithoutRefreshes, { times: 1 });
  await agent.act("Type {text} in the Message box, then click Send", {
    params: { text: "sent without a refresh" },
  });
  // The fixture answers with a notice, so the sent message need not be the last one.
  await expect(chatMessages(screen).filter({ hasText: "sent without a refresh" })).toBeInViewport();
});
