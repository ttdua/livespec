import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect, type Agent } from "e2e";
import { openPage } from "../../e2e/pending.ts";
import { chatDialog, chatMessages, settled } from "./support/chat-dialog.ts";
import { scrollChatTo } from "./support/chat-scroll.ts";
import { chatPost, seedChat } from "./support/chat-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { trackRemote } from "./support/tracking.ts";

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
