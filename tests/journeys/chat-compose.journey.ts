import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedChat } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

describe("an empty chat", () => {
  let projectId = "";

  beforeEach(async ({ screen }) => {
    projectId = (await seedChat(screen, { messages: [] })).projectId;
  });

  test("Sending a message / Send a message", async ({ agent, screen }) => {
    await openPage(screen, `/?d=chat:${projectId}`);
    await agent.act("Type {text} in the Message box, then press Enter", {
      params: { text: "what is running?" },
    });
    const sent = screen.getByRole("listitem").filter({ hasText: "what is running?" });
    await expect(sent).toContainText("You");
    await expect(sent).toContainText("routing…");
    await expect(screen.getByRole("textbox", "Message")).toHaveText("");
  });

  test("Sending a message / Blank message is refused", async ({ agent, screen }) => {
    await openPage(screen, `/?d=chat:${projectId}`);
    await agent.act("Type three spaces in the Message box, then press Enter");
    await expect(screen.getByRole("alert")).toContainText("empty");
    await expect(screen.getByText("No messages yet.")).toBeVisible();
  });

  test("Sending a message / Too long message is refused", async ({ agent, screen }) => {
    await openPage(screen, `/?d=chat:${projectId}`);
    await expect(screen.getByRole("textbox", "Message")).toBeVisible();
    // Owner-approved setup step (like `browser.evaluate` in `support/seed.ts`): the agent's `type`
    // sends 20001 characters one key at a time and never finishes, so the text is inserted at once.
    await screen.evaluate(() => {
      const editor = document.querySelector("[aria-label='Message'][contenteditable]");
      if (!(editor instanceof HTMLElement)) throw new Error("composer not found");
      editor.focus();
      editor.textContent = "x".repeat(20_001);
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      return null;
    });
    await agent.act("Press Enter");
    await expect(screen.getByRole("alert")).toContainText("too long");
    await expect(screen.getByText("No messages yet.")).toBeVisible();
  });

  test("Forge references in the composer / Typed number stays text", async ({ agent, screen }) => {
    await openPage(screen, `/?d=chat:${projectId}`);
    await agent.act("Type {text} in the Message box, then press Enter", {
      params: { text: "#99 is related" },
    });
    const sent = screen.getByRole("listitem").filter({ hasText: "#99 is related" });
    await expect(sent).toContainText("#99 is related");
    await expect(sent.getByRole("link")).toHaveCount(0);
  });
});

describe("a change per-ip-cap with a question in its thread", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      changes: [{ name: "per-ip-cap", start: true }],
      messages: [
        { author: "orchestrator", text: "Which status code?", thread: "change:per-ip-cap" },
      ],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Threads / Reply goes to the thread", async ({ agent, screen }) => {
    await agent.act("Click Reply on the orchestrator message Which status code?");
    await agent.act("Type {text} in the Message box, then press Enter", {
      params: { text: "use 429" },
    });
    const sent = screen.getByRole("listitem").filter({ hasText: "use 429" });
    await expect(sent).toContainText("per-ip-cap");
  });
});

describe("a started change per-ip-cap", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      changes: [{ name: "per-ip-cap", start: true }],
      messages: [],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Livespec references in the composer / Escape closes the picker only", async ({
    agent,
    screen,
  }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "@per" } });
    await expect(screen.getByRole("listbox", "References")).toBeVisible();
    await agent.act("Press Escape");
    await expect(screen.getByRole("listbox", "References")).toHaveCount(0);
    await expect(screen.getByRole("dialog")).toHaveCount(1);
    await expect(screen.getByRole("textbox", "Message")).toBeVisible();
  });

  test("Livespec references in the composer / Chip removed as a whole", async ({
    agent,
    screen,
  }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "@per-ip" } });
    await agent.act("Choose the change per-ip-cap in the picker");
    const composer = screen.getByRole("textbox", "Message");
    await expect(composer).toContainText("per-ip-cap");
    // Choosing leaves a space after the chip: one ArrowLeft puts the cursor right after the chip.
    await agent.act(
      "Press ArrowLeft once so the cursor is right after the chip, then press Backspace once",
    );
    await expect(composer).not.toContainText("per-ip-cap");
  });
});

describe("a started change define-gate with a waiting request", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      changes: [{ name: "define-gate", start: true }],
      requests: [{ change: "define-gate", ask: "Define gate (2)", whyNow: "Gate review" }],
      messages: [],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Livespec references in the composer / Choose a request", async ({ agent, screen }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "@Def" } });
    await expect(screen.getByRole("listbox", "References")).toBeVisible();
    await agent.act("Choose the request Define gate (2) in the picker");
    await expect(screen.getByRole("listbox", "References")).toHaveCount(0);
    const composer = screen.getByRole("textbox", "Message");
    await expect(composer).toContainText("Define gate (2)");
    await expect(composer).not.toContainText("@Def");
  });

  test("Livespec references in the composer / Kind prefix", async ({ agent, screen }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "@rq:def" } });
    const picker = screen.getByRole("listbox", "References");
    await expect(picker.getByRole("option", /Define gate \(2\)/)).toBeVisible();
    await expect(picker.getByRole("option")).toHaveCount(1);
    await expect(picker.getByRole("option")).toContainText("request");
  });
});

describe("a Shaping Rate limits", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      shapings: [{ title: "Rate limits" }],
      messages: [],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Livespec references in the composer / Choose a Shaping", async ({ agent, screen }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "@sh:rate" } });
    const picker = screen.getByRole("listbox", "References");
    await expect(picker.getByRole("option")).toHaveCount(1);
    await expect(picker.getByRole("option")).toContainText("shaping");
    await expect(picker.getByRole("option")).toContainText("Rate limits");
    await agent.act("Choose the Shaping Rate limits in the picker");
    await expect(picker).toHaveCount(0);
    const composer = screen.getByRole("textbox", "Message");
    await expect(composer).toContainText("Rate limits");
    await expect(composer).not.toContainText("@sh:");
  });
});

describe("an issue 12 and a pull request 30", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      forgeItems: [
        { number: 12, kind: "issue", title: "Rate limit bug", state: "open" },
        { number: 30, kind: "pull-request", title: "Add Retry-After header", state: "open" },
      ],
      messages: [],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Forge references in the composer / Issues and pull requests together", async ({
    agent,
    screen,
  }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "#" } });
    const picker = screen.getByRole("listbox", "Issues and pull requests");
    await expect(picker.getByRole("option", /Rate limit bug/)).toContainText("issue");
    await expect(picker.getByRole("option", /Add Retry-After header/)).toContainText("PR");
  });

  test("Forge references in the composer / Choose a pull request", async ({ agent, screen }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "#30" } });
    await agent.act("Choose the pull request Add Retry-After header in the picker");
    await agent.act("Press Enter in the Message box");
    const sent = screen.getByRole("listitem").filter({ hasText: "routing…" });
    const chip = sent.getByRole("link", /#30.*Add Retry-After header/);
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAttribute("href", "https://github.com/acme/chat/pull/30");
    await expect(chip).toHaveAttribute("rel", "noopener noreferrer");
  });
});

describe("a project without a forge connection", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, { forge: "unavailable", messages: [] });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Forge references in the composer / No forge connection", async ({ agent, screen }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "#" } });
    await expect(screen.getByText("Forge not connected")).toBeVisible();
  });
});

describe("a project whose forge cannot be read", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, { forge: "read-fails", messages: [] });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Forge picker failures / Forge read fails", async ({ agent, screen }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "#" } });
    await expect(screen.getByText("Forge unavailable")).toBeVisible();
    await expect(screen.getByText("Forge not connected")).toHaveCount(0);
  });
});

describe("an issue 12 with a stored copy", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      forgeItems: [
        { number: 12, kind: "issue", title: "Rate limit bug", state: "open", copy: "open" },
      ],
      messages: [],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Livespec references in the composer / Issue found with its prefix", async ({
    agent,
    screen,
  }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "@is:rate" } });
    await expect(screen.getByRole("listbox", "References")).toBeVisible();
    await agent.act("Choose the issue Rate limit bug in the picker");
    await expect(screen.getByRole("listbox", "References")).toHaveCount(0);
    await expect(screen.getByRole("textbox", "Message")).toContainText("#12 Rate limit bug");
  });
});

describe("an issue 12 closed on the forge with a copy that says open", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      forgeItems: [
        { number: 12, kind: "issue", title: "Rate limit bug", state: "closed", copy: "open" },
      ],
      messages: [],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Forge items of a sent message / Sent chip shows the new state", async ({
    agent,
    screen,
  }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "@is:rate" } });
    const picker = screen.getByRole("listbox", "References");
    await expect(picker).toContainText("open");
    await agent.act("Choose the issue Rate limit bug in the picker");
    await expect(picker).toHaveCount(0);
    await agent.act("Press Enter in the Message box");
    const sent = screen.getByRole("listitem").filter({ hasText: "routing…" });
    await expect(sent.getByRole("link", /#12.*Rate limit bug/)).toContainText("closed");
  });
});
