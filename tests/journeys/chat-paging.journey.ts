import { beforeEach, describe, test, type WebScreen } from "@e2e-dev/web";
import { expect, type Agent } from "e2e";
import { resetFixture, seedChat } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

/** Seeds the messages `filler 1` to `filler <count>`, all from the orchestrator. */
async function seedFillers(screen: WebScreen, count: number): Promise<string> {
  const { projectId } = await seedChat(screen, {
    messages: Array.from({ length: count }, (_, n) => ({
      author: "orchestrator" as const,
      text: `filler ${n + 1}`,
    })),
  });
  return projectId;
}

const filler = (screen: WebScreen, n: number) => screen.getByText(`filler ${n}`, { exact: true });
const fillers = (screen: WebScreen) => screen.getByText(/^filler \d+$/);
const control = (screen: WebScreen, label: "Jump to latest" | "New messages") =>
  screen.getByRole("button", label);

/**
 * Scrolls to the top of the whole conversation. One goal reaches `filler 1`: the agent keeps
 * scrolling while older pages load.
 */
async function scrollToOldest(agent: Agent, screen: WebScreen): Promise<void> {
  await agent.act("Scroll the conversation to its top");
  await expect(filler(screen, 1)).toBeInViewport();
}

describe("120 messages", () => {
  beforeEach(async ({ screen }) => {
    const projectId = await seedFillers(screen, 120);
    await openPage(screen, `/?d=chat:${projectId}`);
    await expect(filler(screen, 120)).toBeInViewport();
  });

  test("Way back to the newest message / Jump to latest after reading history", async ({
    agent,
    screen,
  }) => {
    await expect(control(screen, "Jump to latest")).toHaveCount(0);
    await expect(control(screen, "New messages")).toHaveCount(0);
    await scrollToOldest(agent, screen);
    await agent.act("Click the Jump to latest button in the chat");
    await expect(filler(screen, 120)).toBeInViewport();
    await expect(fillers(screen)).toHaveCount(30);
    await expect(control(screen, "Jump to latest")).toHaveCount(0);
  });
});

describe("200 messages", () => {
  beforeEach(async ({ screen }) => {
    const projectId = await seedFillers(screen, 200);
    await openPage(screen, `/?d=chat:${projectId}`);
    await expect(filler(screen, 200)).toBeInViewport();
  });

  test("Way back to the newest message / Jump while the newest page is not loaded", async ({
    agent,
    screen,
  }) => {
    await scrollToOldest(agent, screen);
    await expect(filler(screen, 200)).toHaveCount(0);
    await agent.act("Click the Jump to latest button in the chat");
    await expect(filler(screen, 200)).toBeInViewport();
    await expect(fillers(screen)).toHaveCount(30);
  });

  test("Bounded conversation pages / Dropped pages load again", async ({ agent, screen }) => {
    await scrollToOldest(agent, screen);
    await expect(filler(screen, 200)).toHaveCount(0);
    await agent.act("Scroll the conversation to its bottom");
    await expect(filler(screen, 200)).toBeInViewport();
    await expect(filler(screen, 1)).toHaveCount(0);
  });

  test("Sending a message / Send while the newest page is not loaded", async ({
    agent,
    screen,
  }) => {
    await scrollToOldest(agent, screen);
    await expect(control(screen, "New messages")).toHaveCount(0);
    await agent.act("Type {text} in the Message box, then press Enter", {
      params: { text: "use 429" },
    });
    await expect(screen.getByRole("textbox", "Message")).toHaveText("");
    await expect(control(screen, "New messages")).toBeVisible();
    await expect(filler(screen, 1)).toBeInViewport();
    await agent.act("Click the New messages button in the chat");
    await expect(screen.getByRole("listitem").filter({ hasText: "use 429" })).toBeInViewport();
  });
});

describe("45 messages", () => {
  test("Chat state is kept / Reopened without a new message", async ({ agent, screen }) => {
    const projectId = await seedFillers(screen, 45);
    await openPage(screen, `/projects/${projectId}`);
    await agent.act("Click the Chat button");
    await expect(filler(screen, 45)).toBeInViewport();
    await agent.act("Scroll the conversation to its top");
    await expect(filler(screen, 1)).toBeAttached();
    await agent.act("Press Escape to close the chat");
    await expect(screen.getByRole("dialog")).toHaveCount(0);
    await agent.act("Click the Chat button");
    await expect(control(screen, "Jump to latest")).toBeVisible();
    await expect(control(screen, "New messages")).toHaveCount(0);
  });
});
