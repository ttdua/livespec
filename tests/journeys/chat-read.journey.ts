import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedChat } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

describe("45 messages", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      messages: Array.from({ length: 45 }, (_, n) => ({
        author: "orchestrator" as const,
        text: `filler ${n + 1}`,
      })),
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Conversation / Older messages load on scroll", async ({ agent, screen }) => {
    await expect(screen.getByText("filler 45", { exact: true })).toBeVisible();
    await expect(screen.getByText("filler 1", { exact: true })).toHaveCount(0);
    await agent.act("Scroll the conversation to its top");
    await expect(screen.getByText("filler 1", { exact: true })).toBeAttached();
  });
});

describe("a widget posted while change per-ip-cap was in define", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      changes: [{ name: "per-ip-cap", phase: "define", advanceTo: "build" }],
      messages: [{ author: "orchestrator", text: "Started.", widgets: ["{change:per-ip-cap}"] }],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Widgets / Widget shows the current state", async ({ screen }) => {
    const message = screen.getByRole("listitem").filter({ hasText: "Started." });
    await expect(message).toContainText("per-ip-cap");
    await expect(message).toContainText("phase build");
    await expect(message).not.toContainText("define");
  });
});

describe("a widget of an abandoned change", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      changes: [{ name: "per-ip-cap", start: true, abandon: true }],
      messages: [{ author: "orchestrator", text: "Dropped.", widgets: ["{change:per-ip-cap}"] }],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Widgets / Widget of an abandoned change", async ({ screen }) => {
    const message = screen.getByRole("listitem").filter({ hasText: "Dropped." });
    await expect(message).toContainText("per-ip-cap");
    await expect(message).toContainText("abandoned");
  });
});

describe("a change in build with a waiting question", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      changes: [{ name: "per-ip-cap", phase: "build" }],
      requests: [{ change: "per-ip-cap", ask: "Which status code?", whyNow: "Build is blocked" }],
      messages: [{ author: "orchestrator", text: "Status.", widgets: ["{change:per-ip-cap}"] }],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Widget cards / Change card content", async ({ screen }) => {
    const card = screen.getByRole("listitem").filter({ hasText: "Status." });
    await expect(card).toContainText("per-ip-cap");
    await expect(card).toContainText("phase build");
    await expect(card).toContainText("1 waiting");
  });
});

describe("routed messages", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      changes: [{ name: "per-ip-cap", start: true }],
      messages: [
        {
          author: "user",
          text: "tighten the cap",
          routing: { decision: "attach", change: "per-ip-cap" },
        },
        { author: "user", text: "pause everything", routing: { decision: "command" } },
        {
          author: "user",
          text: "what is the cap?",
          routing: { decision: "reply" },
          redirects: [{ decision: "attach", change: "per-ip-cap" }],
        },
        { author: "user", text: "anything yet?" },
      ],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Routing line / Attached message", async ({ screen }) => {
    const line = screen.getByRole("listitem").filter({ hasText: "tighten the cap" });
    await expect(line).toContainText("→");
    await expect(line.getByRole("button", /per-ip-cap/)).toBeVisible();
  });

  test("Routing line / Command routing", async ({ screen }) => {
    await expect(
      screen.getByRole("listitem").filter({ hasText: "pause everything" }),
    ).toContainText("→ command");
  });

  test("Routing line / Redirected routing", async ({ screen }) => {
    const line = screen.getByRole("listitem").filter({ hasText: "what is the cap?" });
    await expect(line).toContainText("→");
    await expect(line.getByRole("button", /per-ip-cap/)).toBeVisible();
    await expect(line).toContainText("redirected");
    await expect(line.getByText("redirected")).toHaveAttribute("title", /→ answered/);
  });

  test("Routing line / Not routed yet", async ({ screen }) => {
    const line = screen.getByRole("listitem").filter({ hasText: "anything yet?" });
    await expect(line).toContainText("routing…");
    await expect(line.getByRole("button", "Redirect")).toHaveCount(0);
  });
});

describe("a project with a waiting request", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      changes: [{ name: "per-ip-cap", start: true }],
      requests: [{ change: "per-ip-cap", ask: "Define gate (2)", whyNow: "Gate review is due" }],
      messages: [],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Related panel / Waiting request is listed", async ({ screen }) => {
    const waiting = screen.getByRole("group", "Waiting for you");
    await expect(waiting.getByRole("button", /Define gate \(2\)/)).toBeVisible();
    await expect(waiting.getByText("Gate review is due")).toBeVisible();
  });
});

describe("a change in build, a merged change and an open Shaping", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      changes: [
        { name: "per-ip-cap", phase: "build" },
        { name: "old-cache", start: true, merge: true },
      ],
      shapings: [{ title: "Rate limits" }],
      messages: [],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Related panel / Running now", async ({ screen }) => {
    const running = screen.getByRole("group", "Running now");
    await expect(running.getByRole("button", /per-ip-cap/)).toBeVisible();
    // The status line of a started change with nothing pending.
    await expect(running).toContainText("in progress");
    await expect(running.getByRole("button", /Rate limits/)).toBeVisible();
    await expect(running.getByText("old-cache")).toHaveCount(0);
  });
});

describe("a project with no messages, no running work and no waiting request", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, { messages: [] });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Related panel / Empty groups", async ({ screen }) => {
    await expect(screen.getByText("None")).toHaveCount(3);
  });
});

describe("messages citing change per-ip-cap and issue 12", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      // Not started: the change is not in `Running now`, so it shows once in `In this conversation`.
      changes: [{ name: "per-ip-cap" }],
      forgeItems: [{ number: 12, kind: "issue", title: "Rate limit bug", state: "open" }],
      messages: [
        { author: "orchestrator", text: "First on {change:per-ip-cap}." },
        {
          author: "orchestrator",
          text: "Second on {change:per-ip-cap} and @[#12 Rate limit bug](ref:issue/12@1).",
        },
        { author: "orchestrator", text: "Third on {change:per-ip-cap}." },
      ],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Related panel / Referenced items are listed once", async ({ screen }) => {
    const listed = screen.getByRole("group", "In this conversation");
    await expect(listed.getByRole("button", /per-ip-cap/)).toHaveCount(1);
    await expect(listed.getByRole("link", /#12/)).toHaveCount(1);
  });
});
