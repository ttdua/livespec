import { expect, test, type Page } from "@playwright/test";
import {
  chatDialog,
  chatMessages,
  holdRoute,
  openChat,
  remoteName,
  remoteRequests,
  sendText,
  settled,
} from "./support/chat.ts";
import { chatCalls, seedChat, resetFixture, whenHydrated } from "./support/fixture.ts";

const CHAT_REMOTE = "/src/lib/features/chat/remote/chat.remote.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
});

const stored = (page: Page, text: string) =>
  chatMessages(page)
    .filter({ hasText: text })
    .filter({ has: page.getByText("You") });

/** The HTTP status `name` rejects with when called from the page with `arg`, or 0 when it resolves. */
async function remoteStatus(page: Page, name: string, arg: unknown): Promise<number> {
  await whenHydrated(page);
  return page.evaluate(
    async (call: { module: string; name: string; arg: unknown }): Promise<number> => {
      const loaded: unknown = await import(call.module);
      const fn: unknown = Reflect.get(Object(loaded), call.name);
      if (typeof fn !== "function") throw new Error(`${call.name} is not exported`);
      try {
        await Reflect.apply(fn, undefined, [call.arg]);
        return 0;
      } catch (cause) {
        const status: unknown = Reflect.get(Object(cause), "status");
        return typeof status === "number" ? status : -1;
      }
    },
    { module: CHAT_REMOTE, name, arg },
  );
}

test("Send refreshes in the same request", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(page, projectId);
  await settled(() => page.evaluate(() => performance.getEntriesByType("resource").length));
  const requests = remoteRequests(page);
  await sendText(page, "hello from the composer");
  await expect(stored(page, "hello from the composer")).toBeVisible();
  await settled(async () => requests.names().length);
  expect(requests.names().filter((n) => n === "sendMessage")).toHaveLength(1);
  expect(requests.names()).not.toContain("getMessages");
});

test("Redirect refreshes in the same request", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "user", text: "route me", routing: { decision: "command" } }],
  });
  await openChat(page, projectId);
  const line = chatMessages(page).filter({ hasText: "route me" });
  await expect(line).toContainText("→ command");
  await settled(() => page.evaluate(() => performance.getEntriesByType("resource").length));
  // The response is held back: the client override shows the new routing before it arrives.
  const held = holdRoute(page, "redirectMessage");
  const requests = remoteRequests(page);
  await line.getByRole("button", { name: "Redirect" }).click();
  await page.getByRole("menuitem", { name: "Just answer" }).click();
  await held.reached;
  await expect(line).toContainText("→ answered");
  held.release();
  await expect(line).toContainText("redirected");
  await settled(async () => requests.names().length);
  expect(requests.names().filter((n) => n === "redirectMessage")).toHaveLength(1);
  expect(requests.names()).not.toContain("getMessages");
  await expect(line).toContainText("→ answered");
});

test("Unknown project is refused", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(page, projectId);
  await settled(async () => (await chatCalls(page)).listMessages);
  const before = await chatCalls(page);
  await expect
    .poll(() => remoteStatus(page, "getMessages", { projectId: "no-such-project" }))
    .toBe(404);
  expect((await chatCalls(page)).listMessages).toBe(before.listMessages);
});

test("Retry stores one message", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(page, projectId);
  const sends: string[] = [];
  let lost = false;
  await page.route(
    (url) => remoteName(url.href) === "sendMessage",
    async (route) => {
      sends.push(route.request().postData() ?? "");
      if (lost) return route.continue();
      lost = true;
      // The server stores the message; the response never reaches the client.
      await route.fetch();
      await route.abort();
    },
  );
  await sendText(page, "sent twice");
  await expect(chatDialog(page).getByRole("alert")).toBeVisible();
  await chatDialog(page).getByRole("button", { name: "Send" }).click();
  await expect(chatDialog(page).getByRole("alert")).toHaveCount(0);
  await expect.poll(() => sends.length).toBe(2);
  await expect(stored(page, "sent twice")).toHaveCount(1);
  await page.reload();
  await whenHydrated(page);
  await expect(stored(page, "sent twice")).toHaveCount(1);
});

test("Edited text after a failed send", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await openChat(page, projectId);
  let failed = false;
  await page.route(
    (url) => remoteName(url.href) === "sendMessage",
    async (route) => {
      if (failed) return route.continue();
      failed = true;
      await route.abort();
    },
  );
  await sendText(page, "first wording");
  await expect(chatDialog(page).getByRole("alert")).toBeVisible();
  await sendText(page, "second wording");
  await expect(stored(page, "second wording")).toHaveCount(1);
  await expect(stored(page, "first wording")).toHaveCount(0);
  await page.reload();
  await whenHydrated(page);
  await expect(stored(page, "second wording")).toHaveCount(1);
  await expect(stored(page, "first wording")).toHaveCount(0);
});

test("Messages unavailable", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    changes: [{ name: "define-gate", start: true }],
    requests: [{ change: "define-gate", ask: "Define gate (2)", whyNow: "Blocks the change" }],
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  await page.route(
    (url) => remoteName(url.href) === "getMessages",
    (route) => route.abort(),
  );
  await openChat(page, projectId);
  const group = (name: string) => chatDialog(page).getByRole("group", { name });
  await expect(group("In this conversation")).toContainText("Unavailable");
  await expect(group("Waiting for you")).toContainText("Define gate (2)");
  await expect(group("Running now")).toContainText("define-gate");
});
