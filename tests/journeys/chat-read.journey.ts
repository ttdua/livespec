import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedChat } from "./support/seed.ts";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
});

const filler = (count: number) =>
  Array.from({ length: count }, (_, n) => ({
    author: "orchestrator" as const,
    text: `filler ${n + 1}`,
  }));

test("Conversation / Older messages load on scroll", async ({ app, agent, browser, screen }) => {
  const { projectId } = await seedChat(browser, { messages: filler(45) });
  await app.open(`/?d=chat:${projectId}`);
  await expect(screen.getByText("filler 45", { exact: true })).toBeVisible();
  await expect(screen.getByText("filler 1", { exact: true })).toHaveCount(0);
  await agent.act("Scroll the conversation to its top");
  await expect(screen.getByText("filler 1", { exact: true })).toBeAttached();
});

test("Widgets / Widget shows the current state", async ({ app, browser, screen }) => {
  const { projectId } = await seedChat(browser, {
    changes: [{ name: "per-ip-cap", phase: "build" }],
    messages: [{ author: "orchestrator", text: "Started.", widgets: ["{change:per-ip-cap}"] }],
  });
  await app.open(`/?d=chat:${projectId}`);
  const message = screen.getByRole("listitem").filter({ hasText: "Started." });
  await expect(message).toContainText("per-ip-cap");
  await expect(message).toContainText("build");
});

test("Widgets / Widget of an abandoned change", async ({ app, browser, screen }) => {
  const { projectId } = await seedChat(browser, {
    changes: [{ name: "per-ip-cap", start: true, abandon: true }],
    messages: [{ author: "orchestrator", text: "Dropped.", widgets: ["{change:per-ip-cap}"] }],
  });
  await app.open(`/?d=chat:${projectId}`);
  const message = screen.getByRole("listitem").filter({ hasText: "Dropped." });
  await expect(message).toContainText("per-ip-cap");
  await expect(message).toContainText("abandoned");
});

test("Widget cards / Change card content", async ({ app, browser, screen }) => {
  const { projectId } = await seedChat(browser, {
    changes: [{ name: "per-ip-cap", phase: "build" }],
    requests: [{ change: "per-ip-cap", ask: "Which status code?", whyNow: "Build is blocked" }],
    messages: [{ author: "orchestrator", text: "Status.", widgets: ["{change:per-ip-cap}"] }],
  });
  await app.open(`/?d=chat:${projectId}`);
  const card = screen.getByRole("listitem").filter({ hasText: "Status." });
  await expect(card).toContainText("per-ip-cap");
  await expect(card).toContainText("phase build");
  await expect(card).toContainText("1 waiting");
});

test("Routing line / Attached message", async ({ app, browser, screen }) => {
  const { projectId } = await seedChat(browser, {
    changes: [{ name: "per-ip-cap", start: true }],
    messages: [
      {
        author: "user",
        text: "tighten the cap",
        routing: { decision: "attach", change: "per-ip-cap" },
      },
    ],
  });
  await app.open(`/?d=chat:${projectId}`);
  const line = screen.getByRole("listitem").filter({ hasText: "tighten the cap" });
  await expect(line).toContainText("→");
  await expect(line.getByRole("button", /per-ip-cap/)).toBeVisible();
});

test("Routing line / Command routing", async ({ app, browser, screen }) => {
  const { projectId } = await seedChat(browser, {
    messages: [{ author: "user", text: "pause everything", routing: { decision: "command" } }],
  });
  await app.open(`/?d=chat:${projectId}`);
  await expect(screen.getByRole("listitem").filter({ hasText: "pause everything" })).toContainText(
    "→ command",
  );
});

test("Routing line / Redirected routing", async ({ app, browser, screen }) => {
  const { projectId } = await seedChat(browser, {
    changes: [{ name: "per-ip-cap", start: true }],
    messages: [
      {
        author: "user",
        text: "what is the cap?",
        routing: { decision: "reply" },
        redirects: [{ decision: "attach", change: "per-ip-cap" }],
      },
    ],
  });
  await app.open(`/?d=chat:${projectId}`);
  const line = screen.getByRole("listitem").filter({ hasText: "what is the cap?" });
  await expect(line).toContainText("→");
  await expect(line.getByRole("button", /per-ip-cap/)).toBeVisible();
  await expect(line).toContainText("redirected");
  await expect(line.getByText("redirected")).toHaveAttribute("title", /→ answered/);
});

test("Routing line / Not routed yet", async ({ app, browser, screen }) => {
  const { projectId } = await seedChat(browser, {
    messages: [{ author: "user", text: "anything yet?" }],
  });
  await app.open(`/?d=chat:${projectId}`);
  const line = screen.getByRole("listitem").filter({ hasText: "anything yet?" });
  await expect(line).toContainText("routing…");
  await expect(line.getByRole("button", "Redirect")).toHaveCount(0);
});

test("Related panel / Waiting request is listed", async ({ app, browser, screen }) => {
  const { projectId } = await seedChat(browser, {
    changes: [{ name: "per-ip-cap", start: true }],
    requests: [{ change: "per-ip-cap", ask: "Define gate (2)", whyNow: "Gate review is due" }],
    messages: [],
  });
  await app.open(`/?d=chat:${projectId}`);
  await expect(screen.getByRole("button", /Define gate \(2\)/)).toBeVisible();
  await expect(screen.getByText("Gate review is due")).toBeVisible();
});

test("Related panel / Running now", async ({ app, browser, screen }) => {
  const { projectId } = await seedChat(browser, {
    changes: [
      { name: "per-ip-cap", phase: "build" },
      { name: "old-cache", start: true, merge: true },
    ],
    shapings: [{ title: "Rate limits" }],
    messages: [],
  });
  await app.open(`/?d=chat:${projectId}`);
  await expect(screen.getByRole("button", /per-ip-cap/)).toBeVisible();
  await expect(screen.getByText("Rate limits")).toBeVisible();
  await expect(screen.getByText("old-cache")).toHaveCount(0);
});

test("Related panel / Empty groups", async ({ app, browser, screen }) => {
  const { projectId } = await seedChat(browser, { messages: [] });
  await app.open(`/?d=chat:${projectId}`);
  await expect(screen.getByText("None")).toHaveCount(3);
});

test("Related panel / Referenced items are listed once", async ({ app, browser, screen }) => {
  const { projectId } = await seedChat(browser, {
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
  await app.open(`/?d=chat:${projectId}`);
  await expect(screen.getByRole("button", "In this conversation")).toBeVisible();
  // Three message chips plus one related chip; the issue: one message chip plus one related chip.
  await expect(screen.getByRole("button", /per-ip-cap/)).toHaveCount(4);
  await expect(screen.getByRole("link", /#12/)).toHaveCount(2);
});
