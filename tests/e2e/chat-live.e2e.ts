import { expect, test, type Page } from "@playwright/test";
import { chatDialog, chatMessages, chipMarkup, openChat, settled } from "./support/chat.ts";
import {
  chatAnswerRequest,
  chatCalls,
  chatMergeChange,
  chatOpenRequest,
  chatPost,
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
  await expect(control).toHaveCount(0);
  await chatPost(page, { projectId, author: "orchestrator", text: "arrived while scrolled up" });
  await expect(control).toBeVisible();
  await expect(message(page, "arrived while scrolled up")).not.toBeInViewport();
  await control.click();
  await expect(message(page, "arrived while scrolled up")).toBeInViewport();
});

test("New message raises no banner", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(page, projectId);
  await chatPost(page, { projectId, author: "orchestrator", text: "second message" });
  await expect(message(page, "second message")).toBeVisible();
  await expect(chatDialog(page).getByText("Content changed")).toHaveCount(0);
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
  const waiting = chatDialog(page).getByRole("button", { name: /Waiting for you/ });
  await expect(waiting).toBeVisible();
  await expect(chatDialog(page).getByText("Question about auth-refresh")).toHaveCount(0);
  await chatOpenRequest(page, { projectId, change: "auth-refresh" });
  await expect(chatDialog(page).getByText("Question about auth-refresh").first()).toBeVisible();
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
  const closed = await settled(async () => (await chatCalls(page)).versions);
  await chatPost(page, { projectId, author: "orchestrator", text: "nobody watches" });
  const after = await settled(async () => (await chatCalls(page)).versions);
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
