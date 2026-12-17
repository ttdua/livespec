import { beforeEach, test } from "@e2e-dev/web";
import type { Browser } from "@e2e-dev/web";
import type { Locator, Screen } from "e2e";
import { expect } from "e2e";
import { resetFixture, seedChat, seedSpecs } from "./support/seed.ts";

let projectId = "";

/** The shortcut is `Ctrl+J` off macOS: fix the platform so a replay does not depend on the host. */
async function fixPlatform(browser: Browser): Promise<void> {
  await browser.addInitScript(() =>
    Object.defineProperty(navigator, "platform", { get: () => "Linux x86_64" }),
  );
}

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
});

/** Whether the message sits inside the conversation, between the dialog's header and the composer. */
async function inView(screen: Screen, message: Locator): Promise<boolean> {
  const box = await message.boundingBox();
  const composer = await screen.getByRole("textbox", "Message").boundingBox();
  const header = await screen.getByRole("heading", "Chat").boundingBox();
  if (box === null || composer === null || header === null) return false;
  return box.y >= header.y + header.height && box.y + box.height <= composer.y;
}

/** The specs project also holds an empty chat, so requirement dialogs can sit below it. */
async function seedSpecsChat(browser: Browser): Promise<void> {
  projectId = await seedSpecs(browser);
}

test("Chat dialog / Chat opens from the board", async ({ app, agent, browser, screen }) => {
  projectId = (await seedChat(browser, { messages: [] })).projectId;
  await app.open(`/projects/${projectId}`);
  await agent.act("Click the Chat button");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(browser).toHaveURL(new RegExp(`d=chat(:|%3A)${projectId}`));
  await expect(screen.getByText(/^(Waiting for you|Running now|In this conversation)$/)).toHaveText(
    ["Waiting for you", "Running now", "In this conversation"],
  );
});

test("Chat dialog / Chat of an unknown project", async ({ app, screen }) => {
  await app.open("/?d=chat:prj_missing");
  const dialog = screen.getByRole("dialog");
  await expect(dialog.getByRole("heading", "Not found")).toBeVisible();
  await expect(dialog).toContainText("chat");
  await expect(dialog).toContainText("prj_missing");
});

// A capability dialog stands for the dialog below: a deeper stack holds the browser's connections.
test("Opening the chat / Chat opens over a dialog", async ({ app, agent, browser, screen }) => {
  await seedSpecsChat(browser);
  await app.open(`/projects/${projectId}/specs`);
  await agent.act("Click the capability rate-limit, then click Chat in the header of its dialog");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  const top = screen.getByRole("dialog").last();
  await expect(top.getByRole("textbox", "Message")).toBeVisible();
  await expect(top.getByRole("navigation", "breadcrumb")).toContainText("Chat");
});

test("Opening the chat / Opening the chat returns to it", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  await fixPlatform(browser);
  projectId = (await seedChat(browser, { messages: [] })).projectId;
  await app.open(`/projects/${projectId}?d=chat:${projectId}&d=fixture:l1`);
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await agent.act("Press Control+J");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(screen.getByRole("dialog").getByRole("textbox", "Message")).toBeVisible();
});

test("Opening the chat / Shortcut in the composer", async ({ app, agent, browser, screen }) => {
  await fixPlatform(browser);
  projectId = (await seedChat(browser, { messages: [] })).projectId;
  await app.open(`/projects/${projectId}`);
  await agent.act("Click the Chat button");
  await agent.act("Type {text} in the Message box, then press Control+J", {
    params: { text: "keep this text" },
  });
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(screen.getByRole("dialog").getByRole("textbox", "Message")).toContainText(
    "keep this text",
  );
});

/** Terms are one dialog deep: a deeper stack holds the browser's connections for its streams. */
test("Composer prefilled from the dialog below / Prefilled chip", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  await seedSpecsChat(browser);
  await app.open(`/projects/${projectId}/specs`);
  await agent.act("Click the glossary term Cap");
  await agent.act("Click the Chat action in the header of the top dialog");
  const composer = screen.getByRole("dialog").last().getByRole("textbox", "Message");
  await expect(composer).toContainText("Cap");
});

test("Composer prefilled from the dialog below / Draft is kept", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  await seedSpecsChat(browser);
  await app.open(`/projects/${projectId}/specs?d=chat:${projectId}`);
  await expect(screen.getByRole("dialog").getByRole("textbox", "Message")).toBeVisible();
  await agent.act("Type {text} in the Message box, then press Escape to close the chat", {
    params: { text: "cover the CLI" },
  });
  await expect(screen.getByRole("dialog")).toHaveCount(0);
  await agent.act("Click the glossary term Cap");
  await agent.act("Click the Chat action in the header of the top dialog");
  const composer = screen.getByRole("dialog").last().getByRole("textbox", "Message");
  await expect(composer).toContainText("cover the CLI");
  await expect(composer.getByText("Cap")).toHaveCount(0);
});

test("Composer prefilled from the dialog below / Untouched prefill is replaced", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  await seedSpecsChat(browser);
  await app.open(`/projects/${projectId}/specs`);
  await agent.act("Click the glossary term Cap");
  await agent.act("Click the Chat action in the header of the top dialog");
  const composer = screen.getByRole("dialog").last().getByRole("textbox", "Message");
  await expect(composer).toContainText("Cap");
  await agent.act("Press Escape to close the Chat dialog, then press Escape to close the next one");
  await expect(screen.getByRole("dialog")).toHaveCount(0);
  await app.open(`/projects/${projectId}/specs`);
  await agent.act("Click the glossary term Unit");
  await agent.act("Click the Chat action in the header of the top dialog");
  const next = screen.getByRole("dialog").last().getByRole("textbox", "Message");
  await expect(next).toContainText("Unit");
  await expect(next.getByText("Cap")).toHaveCount(0);
});

test("Chat state is kept / Draft survives closing", async ({ app, agent, browser, screen }) => {
  projectId = (await seedChat(browser, { messages: [] })).projectId;
  await app.open(`/projects/${projectId}`);
  await agent.act("Click the Chat button");
  await agent.act("Type {text} in the Message box, then press Escape to close the chat", {
    params: { text: "cover the CLI" },
  });
  await expect(screen.getByRole("dialog")).toHaveCount(0);
  await agent.act("Click the Chat button");
  await expect(screen.getByRole("dialog").getByRole("textbox", "Message")).toContainText(
    "cover the CLI",
  );
});

test("Chat state is kept / Scroll position survives closing", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  projectId = (
    await seedChat(browser, {
      changes: [{ name: "per-ip-cap", start: true }],
      messages: Array.from({ length: 20 }, (_, n) => ({
        author: "orchestrator" as const,
        text: `filler ${n + 1}\nsecond line\nthird line`,
        thread: "change:per-ip-cap",
      })),
    })
  ).projectId;
  await app.open(`/projects/${projectId}`);
  await agent.act("Click the Chat button");
  const older = screen.getByText("filler 3 second line third line");
  await expect(screen.getByText("filler 20 second line third line")).toBeVisible();
  // Replying to an old message scrolls it into view: the scroll itself changes nothing the agent sees.
  await agent.act("Click Reply on the message filler 3");
  await expect(older).toBeVisible();
  expect(await inView(screen, older)).toBe(true);
  await agent.act("Press Escape to close the chat");
  await expect(screen.getByRole("dialog")).toHaveCount(0);
  await agent.act("Click the Chat button");
  await expect(older).toBeVisible();
  expect(await inView(screen, older)).toBe(true);
});

test("Dialog actions / Chat action in a dialog header", async ({ app, agent, browser, screen }) => {
  await seedSpecsChat(browser);
  await app.open(`/projects/${projectId}/specs`);
  await agent.act("Click the capability rate-limit");
  await agent.act("Click the requirement Per-IP cap in the open dialog");
  await expect(screen.getByRole("dialog").last().getByRole("button", "Chat")).toBeVisible();
});

test("Chat from the board / Board offers Chat", async ({ app, agent, browser, screen }) => {
  projectId = (await seedChat(browser, { messages: [] })).projectId;
  await app.open(`/projects/${projectId}`);
  await expect(screen.getByRole("button", "Chat")).toBeVisible();
  await agent.act("Click the Chat button");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
});
