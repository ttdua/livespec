import { expect, test, type Page } from "@playwright/test";
import {
  chatDialog,
  chatMessages,
  chipMarkup,
  holdRoute,
  openChat,
  remoteRequests,
  sendText,
  settled,
} from "./support/chat.ts";
import {
  chatAnswerRequest,
  chatCalls,
  chatMergeChange,
  chatOpenRequest,
  chatPost,
  chatRemoveProject,
  chatRoute,
  resetFixture,
  seedChat,
} from "./support/fixture.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
});

const message = (page: Page, text: string) => chatMessages(page).filter({ hasText: text });

test("New message arrives live", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(page, projectId);
  await expect(message(page, "first message")).toBeVisible();
  await chatPost(page, { projectId, author: "orchestrator", text: "second message" });
  await expect(chatMessages(page).last()).toContainText("second message");
});

test("New messages control", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: Array.from({ length: 25 }, (_, n) => ({
      author: "orchestrator" as const,
      text: `filler ${n + 1}\nsecond line\nthird line`,
    })),
  });
  await openChat(page, projectId);
  await expect(message(page, "filler 25")).toBeInViewport();
  await chatDialog(page)
    .locator("[data-chat-list]")
    .evaluate((el) => (el.scrollTop = 0));
  const control = chatDialog(page).getByRole("button", { name: "New messages" });
  // Start state only: the app reads the position when the message arrives, so no wait is needed.
  await expect(control).toHaveCount(0);
  await chatPost(page, { projectId, author: "orchestrator", text: "arrived while scrolled up" });
  await expect(control).toBeVisible();
  await expect(message(page, "arrived while scrolled up")).not.toBeInViewport();
  await control.click();
  await expect(message(page, "arrived while scrolled up")).toBeInViewport();
});

// These two are e2e, not journeys: a scroll event still pending when the message arrives cannot be
// arranged through `agent.act`.
const longMessages = () =>
  Array.from({ length: 25 }, (_, n) => ({
    author: "orchestrator" as const,
    text: `filler ${n + 1}\nsecond line\nthird line`,
  }));

test("Message arrives right after the user scrolls up", async ({ page }) => {
  const { projectId } = await seedChat(page, { messages: longMessages() });
  await openChat(page, projectId);
  await expect(message(page, "filler 25")).toBeInViewport();
  const control = chatDialog(page).getByRole("button", { name: "New messages" });
  await expect(control).toHaveCount(0);
  // Swallow the scroll event before the app sees it: the app's scroll state is still "at the bottom".
  await chatDialog(page)
    .locator("[data-chat-list]")
    .evaluate((el) => {
      const stop = (event: Event): void => event.stopImmediatePropagation();
      window.addEventListener("scroll", stop, { capture: true });
      el.scrollTop = 0;
      Object.assign(window, { stopScroll: stop });
    });
  await chatPost(page, { projectId, author: "orchestrator", text: "arrived while scrolled up" });
  await expect(control).toBeVisible();
  await expect(message(page, "arrived while scrolled up")).not.toBeInViewport();
  await page.evaluate(() => {
    const stop = (window as unknown as { stopScroll: EventListener }).stopScroll;
    window.removeEventListener("scroll", stop, { capture: true });
  });
});

test("View at the bottom follows", async ({ page }) => {
  const { projectId } = await seedChat(page, { messages: longMessages() });
  await openChat(page, projectId);
  await expect(message(page, "filler 25")).toBeInViewport();
  await chatPost(page, {
    projectId,
    author: "orchestrator",
    text: "tall arrival\nline 2\nline 3\nline 4\nline 5\nline 6",
  });
  await expect(message(page, "tall arrival")).toBeInViewport();
  await expect(chatDialog(page).getByRole("button", { name: "New messages" })).toHaveCount(0);
});

test("First message of an empty chat follows", async ({ page }) => {
  const { projectId } = await seedChat(page, { messages: [] });
  await openChat(page, projectId);
  await chatPost(page, { projectId, author: "orchestrator", text: "first ever" });
  await expect(message(page, "first ever")).toBeVisible();
  await expect(chatDialog(page).getByRole("button", { name: "New messages" })).toHaveCount(0);
});

test("New message raises no banner", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(page, projectId);
  await chatPost(page, { projectId, author: "orchestrator", text: "second message" });
  await expect(message(page, "second message")).toBeVisible();
  // Negative check over a settle window: the banner must not show up late either.
  const banner = chatDialog(page).getByText("Content changed");
  expect(await settled(() => banner.count(), 4)).toBe(0);
});

test("Project removed while the chat is open", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(page, projectId);
  await expect(message(page, "first message")).toBeVisible();
  await chatRemoveProject(page, { projectId });
  await expect(chatDialog(page).getByText("Content changed")).toBeVisible();
  await chatDialog(page).getByRole("button", { name: "Reload" }).click();
  const gone = chatDialog(page);
  await expect(gone.getByText("Not found")).toBeVisible();
  await expect(gone).toContainText(`chat`);
  await expect(gone).toContainText(projectId);
});

test("Widget updates live", async ({ page }) => {
  const ask = "Define gate (2)";
  const { projectId, ids } = await seedChat(page, {
    changes: [{ name: "define-gate", start: true }],
    requests: [{ change: "define-gate", ask, whyNow: "Blocks the change" }],
    messages: [{ author: "orchestrator", text: "Please decide", widgets: [`{request:${ask}}`] }],
  });
  await openChat(page, projectId);
  const card = chatDialog(page).locator('[data-card="request"]');
  await expect(card).toContainText(ask);
  await expect(card).not.toContainText("answered");
  await chatAnswerRequest(page, { projectId, requestId: ids[ask] ?? "" });
  await expect(card).toContainText("answered");
});

test("Routing arrives live", async ({ page }) => {
  const { projectId, ids } = await seedChat(page, {
    messages: [{ author: "user", text: "please answer me" }],
  });
  await openChat(page, projectId);
  const line = message(page, "please answer me");
  await expect(line).toContainText("routing…");
  await chatRoute(page, { projectId, messageId: ids["message-1"] ?? "", decision: "reply" });
  await expect(line).toContainText("→ answered");
  await expect(line).not.toContainText("routing…");
});

test("Waiting list updates live", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    changes: [{ name: "auth-refresh" }],
    messages: [{ author: "orchestrator", text: "hello" }],
  });
  await openChat(page, projectId);
  const group = chatDialog(page).locator("div", {
    has: page.getByRole("button", { name: "Waiting for you" }),
  });
  const waiting = group.last();
  await expect(waiting.getByText("None")).toBeVisible();
  await chatOpenRequest(page, { projectId, change: "auth-refresh" });
  await expect(waiting.getByRole("button", { name: /Question about auth-refresh/ })).toBeVisible();
  await expect(waiting.getByText("None")).toHaveCount(0);
});

test("Refused redirect", async ({ page }) => {
  const { projectId, ids } = await seedChat(page, {
    changes: [{ name: "auth-refresh", start: true }],
    messages: [{ author: "user", text: "route me somewhere", routing: { decision: "reply" } }],
  });
  await openChat(page, projectId);
  const line = message(page, "route me somewhere");
  await expect(line).toContainText("→ answered");
  await line.getByRole("button", { name: "Redirect" }).click();
  await page.getByRole("menuitem", { name: "Send to change…" }).click();
  const target = line.getByRole("button", { name: "auth-refresh" });
  await expect(target).toBeVisible();
  // Hold back the related refresh, so the closed change is still offered when it is chosen.
  await page.route(/getRelated/, (route) => route.abort());
  await chatMergeChange(page, { projectId, changeId: ids["auth-refresh"] ?? "" });
  await target.click();
  await expect(line.getByRole("alert")).toHaveText("change closed");
  await expect(line).toContainText("→ answered");
  await expect(line).not.toContainText("redirected");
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

test("Live stream yields versions only", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  const opened = page.waitForRequest((r) => r.url().includes("/watchChat"));
  await openChat(page, projectId);
  const streamUrl = (await opened).url();
  const abort = new AbortController();
  try {
    const frames = await framesOf(streamUrl, abort.signal);
    await expect.poll(() => frames.length).toBeGreaterThanOrEqual(1);
    const before = frames.length;
    await chatPost(page, {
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

test("Live stream stops on disconnect", async ({ browser, page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  const viewer = await browser.newPage();
  await openChat(viewer, projectId);
  const watching = (await chatCalls(page)).versions;
  await chatPost(page, { projectId, author: "orchestrator", text: "seen by the viewer" });
  await expect.poll(async () => (await chatCalls(page)).versions).toBeGreaterThan(watching);
  await viewer.close();
  // The server notices the closed connection after a while: wait for a long quiet window.
  const closed = await settled(async () => (await chatCalls(page)).versions, 8);
  await chatPost(page, { projectId, author: "orchestrator", text: "nobody watches" });
  const after = await settled(async () => (await chatCalls(page)).versions, 4);
  expect(after).toBe(closed);
});

test("Change event does not read the forge", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    changes: [{ name: "auth-refresh" }],
    forgeItems: [{ number: 12, kind: "issue", title: "Rate limit bug", state: "open" }],
    messages: [{ author: "orchestrator", text: `see ${chipMarkup("#12", "issue", 12)}` }],
  });
  await openChat(page, projectId);
  await expect(message(page, "see").getByRole("link", { name: /Rate limit bug/ })).toBeVisible();
  const settledForge = await settled(async () => (await chatCalls(page)).forgeLists);
  const related = (await chatCalls(page)).related;
  // Starting the change publishes `change.started`, then the question publishes `request.opened`.
  await chatOpenRequest(page, { projectId, change: "auth-refresh" });
  await expect.poll(async () => (await chatCalls(page)).related).toBeGreaterThan(related);
  await expect(chatDialog(page).getByText("Question about auth-refresh").first()).toBeVisible();
  expect(await settled(async () => (await chatCalls(page)).forgeLists)).toBe(settledForge);
});

test("New forge chip is resolved once", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    forgeItems: [
      { number: 1, kind: "issue", title: "First issue", state: "open" },
      { number: 2, kind: "pull-request", title: "First pull request", state: "open" },
    ],
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(page, projectId);
  const before = await settled(async () => (await chatCalls(page)).forgeLists);
  await chatPost(page, {
    projectId,
    author: "orchestrator",
    text: `both ${chipMarkup("#1", "issue", 1)} ${chipMarkup("#2", "pull-request", 2)}`,
  });
  const arrived = message(page, "both");
  await expect(arrived.getByRole("link", { name: /First issue/ })).toBeVisible();
  await expect(arrived.getByRole("link", { name: /First pull request/ })).toBeVisible();
  expect((await settled(async () => (await chatCalls(page)).forgeLists)) - before).toBe(1);
});

test("Event during a send is refreshed", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(page, projectId);
  await settled(() => page.evaluate(() => performance.getEntriesByType("resource").length));
  const held = holdRoute(page, "sendMessage");
  const requests = remoteRequests(page);
  await sendText(page, "sent while an event happens");
  await held.reached;
  // The server stored the send; this message arrives while its response is still on the way.
  await chatPost(page, { projectId, author: "orchestrator", text: "posted during the send" });
  held.release();
  await expect(message(page, "posted during the send")).toBeVisible();
  await expect(message(page, "sent while an event happens")).toBeVisible();
  await settled(async () => requests.names().length);
  // One read for the event; the send itself added none.
  expect(requests.names().filter((n) => n === "getMessages")).toHaveLength(1);
  expect(requests.names().filter((n) => n === "sendMessage")).toHaveLength(1);
});

test("Chat loads over a stack of three dialogs", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: "over the stack" }],
  });
  await page.goto(`/?d=fixture:cs1&d=fixture:cs2&d=fixture:cs3&d=chat:${projectId}`);
  await expect(message(page, "over the stack")).toBeVisible();
});
