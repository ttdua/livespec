import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedChat } from "./support/seed.ts";

let projectId = "";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
});

test("Sending a message / Send a message", async ({ app, agent, browser, screen }) => {
  projectId = (await seedChat(browser, { messages: [] })).projectId;
  await app.open(`/?d=chat:${projectId}`);
  await agent.act("Type {text} in the Message box, then press Enter", {
    params: { text: "what is running?" },
  });
  const sent = screen.getByRole("listitem").filter({ hasText: "what is running?" });
  await expect(sent).toContainText("You");
  await expect(sent).toContainText("routing…");
  await expect(screen.getByRole("textbox", "Message")).toHaveText("");
});

test("Sending a message / Blank message is refused", async ({ app, agent, browser, screen }) => {
  projectId = (await seedChat(browser, { messages: [] })).projectId;
  await app.open(`/?d=chat:${projectId}`);
  await agent.act("Type three spaces in the Message box, then press Enter");
  await expect(screen.getByRole("alert")).toContainText("empty");
  await expect(screen.getByText("No messages yet.")).toBeVisible();
});

test("Threads / Reply goes to the thread", async ({ app, agent, browser, screen }) => {
  projectId = (
    await seedChat(browser, {
      changes: [{ name: "per-ip-cap", start: true }],
      messages: [
        { author: "orchestrator", text: "Which status code?", thread: "change:per-ip-cap" },
      ],
    })
  ).projectId;
  await app.open(`/?d=chat:${projectId}`);
  await agent.act("Click Reply on the orchestrator message Which status code?");
  await agent.act("Type {text} in the Message box, then press Enter", {
    params: { text: "use 429" },
  });
  const sent = screen.getByRole("listitem").filter({ hasText: "use 429" });
  await expect(sent).toContainText("per-ip-cap");
});

test("Livespec references in the composer / Choose a request", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  projectId = (
    await seedChat(browser, {
      changes: [{ name: "per-ip-cap", start: true }],
      requests: [{ change: "per-ip-cap", ask: "Define gate (2)", whyNow: "Gate review" }],
      messages: [],
    })
  ).projectId;
  await app.open(`/?d=chat:${projectId}`);
  await agent.act("Type {text} in the Message box", { params: { text: "@Def" } });
  await expect(screen.getByRole("listbox", "References")).toBeVisible();
  await agent.act("Choose the request Define gate (2) in the picker");
  await expect(screen.getByRole("listbox", "References")).toHaveCount(0);
  const composer = screen.getByRole("textbox", "Message");
  await expect(composer).toContainText("Define gate (2)");
  await expect(composer).not.toContainText("@Def");
});

test("Livespec references in the composer / Kind prefix", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  projectId = (
    await seedChat(browser, {
      changes: [{ name: "define-gate", start: true }],
      requests: [{ change: "define-gate", ask: "Define gate (2)", whyNow: "Gate review" }],
      messages: [],
    })
  ).projectId;
  await app.open(`/?d=chat:${projectId}`);
  await agent.act("Type {text} in the Message box", { params: { text: "@rq:def" } });
  const picker = screen.getByRole("listbox", "References");
  await expect(picker.getByRole("option", /Define gate \(2\)/)).toBeVisible();
  await expect(picker.getByRole("option")).toHaveCount(1);
  await expect(picker.getByRole("option")).toContainText("request");
});

test("Livespec references in the composer / Escape closes the picker only", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  projectId = (
    await seedChat(browser, {
      changes: [{ name: "per-ip-cap", start: true }],
      messages: [],
    })
  ).projectId;
  await app.open(`/?d=chat:${projectId}`);
  await agent.act("Type {text} in the Message box", { params: { text: "@per" } });
  await expect(screen.getByRole("listbox", "References")).toBeVisible();
  await agent.act("Press Escape");
  await expect(screen.getByRole("listbox", "References")).toHaveCount(0);
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(screen.getByRole("textbox", "Message")).toBeVisible();
});

test("Livespec references in the composer / Chip removed as a whole", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  projectId = (
    await seedChat(browser, {
      changes: [{ name: "per-ip-cap", start: true }],
      messages: [],
    })
  ).projectId;
  await app.open(`/?d=chat:${projectId}`);
  await agent.act("Type {text} in the Message box", { params: { text: "@per-ip" } });
  await agent.act("Choose the change per-ip-cap in the picker");
  const composer = screen.getByRole("textbox", "Message");
  await expect(composer).toContainText("per-ip-cap");
  await agent.act("Press Backspace twice in the Message box");
  await expect(composer).not.toContainText("per-ip-cap");
});

test("Forge references in the composer / Issues and pull requests together", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  projectId = (
    await seedChat(browser, {
      forgeItems: [
        { number: 12, kind: "issue", title: "Rate limit bug", state: "open" },
        { number: 30, kind: "pull-request", title: "Add Retry-After header", state: "open" },
      ],
      messages: [],
    })
  ).projectId;
  await app.open(`/?d=chat:${projectId}`);
  await agent.act("Type {text} in the Message box", { params: { text: "#" } });
  const picker = screen.getByRole("listbox", "Issues and pull requests");
  await expect(picker.getByRole("option", /Rate limit bug/)).toContainText("issue");
  await expect(picker.getByRole("option", /Add Retry-After header/)).toContainText("PR");
});

test("Forge references in the composer / Choose a pull request", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  projectId = (
    await seedChat(browser, {
      forgeItems: [
        { number: 12, kind: "issue", title: "Rate limit bug", state: "open" },
        { number: 30, kind: "pull-request", title: "Add Retry-After header", state: "open" },
      ],
      messages: [],
    })
  ).projectId;
  await app.open(`/?d=chat:${projectId}`);
  await agent.act("Type {text} in the Message box", { params: { text: "#30" } });
  await agent.act("Choose the pull request Add Retry-After header in the picker");
  await agent.act("Press Enter in the Message box");
  const sent = screen.getByRole("listitem").filter({ hasText: "routing…" });
  const chip = sent.getByRole("link", /#30.*Add Retry-After header/);
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute("href", "https://github.com/acme/chat/pull/30");
  await expect(chip).toHaveAttribute("rel", "noopener noreferrer");
});

test("Forge references in the composer / Typed number stays text", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  projectId = (
    await seedChat(browser, {
      forgeItems: [{ number: 12, kind: "issue", title: "Rate limit bug", state: "open" }],
      messages: [],
    })
  ).projectId;
  await app.open(`/?d=chat:${projectId}`);
  await agent.act("Type {text} in the Message box, then press Enter", {
    params: { text: "#99 is related" },
  });
  const sent = screen.getByRole("listitem").filter({ hasText: "#99 is related" });
  await expect(sent).toContainText("#99 is related");
  await expect(sent.getByRole("link")).toHaveCount(0);
});

test("Forge references in the composer / No forge connection", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  projectId = (await seedChat(browser, { forge: "unavailable", messages: [] })).projectId;
  await app.open(`/?d=chat:${projectId}`);
  await agent.act("Type {text} in the Message box", { params: { text: "#" } });
  await expect(screen.getByText("Forge not connected")).toBeVisible();
});
