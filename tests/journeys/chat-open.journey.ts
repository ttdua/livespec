import { beforeEach, describe, test } from "@e2e-dev/web";
import type { WebContext } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedChat, seedSpecs, SPECS_REPO } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

/**
 * The shortcut is `Ctrl+J` off macOS: fix the platform so a replay does not depend on the host.
 * This `context.addInitScript` platform pin is owner-approved, as `screen.evaluate` in
 * `support/seed.ts` is: it is setup, not a UI operation.
 */
async function fixPlatform(context: WebContext): Promise<void> {
  await context.addInitScript(() =>
    Object.defineProperty(navigator, "platform", { get: () => "Linux x86_64" }),
  );
}

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

test("Chat dialog / Chat of an unknown project", async ({ screen }) => {
  await openPage(screen, "/?d=chat:prj_missing");
  const dialog = screen.getByRole("dialog");
  await expect(dialog.getByRole("heading", "Not found")).toBeVisible();
  await expect(dialog).toContainText("chat");
  await expect(dialog).toContainText("prj_missing");
});

describe("an empty chat", () => {
  let projectId = "";

  beforeEach(async ({ screen }) => {
    projectId = (await seedChat(screen, { messages: [] })).projectId;
  });

  test("Chat dialog / Chat opens from the board", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}`);
    await agent.act("Click the Chat button");
    await expect(screen.getByRole("dialog")).toHaveCount(1);
    await expect(screen).toHaveURL(new RegExp(`d=chat(:|%3A)${projectId}`));
    await expect(
      screen.getByText(/^(Waiting for you|Running now|In this conversation)$/),
    ).toHaveText(["Waiting for you", "Running now", "In this conversation"]);
  });

  test("Opening the chat / Shortcut in the composer", async ({ agent, screen, context }) => {
    await fixPlatform(context);
    await openPage(screen, `/projects/${projectId}`);
    await agent.act("Click the Chat button");
    await agent.act("Type {text} in the Message box, then press Control+J", {
      params: { text: "keep this text" },
    });
    await expect(screen.getByRole("dialog")).toHaveCount(1);
    await expect(screen.getByRole("dialog").getByRole("textbox", "Message")).toContainText(
      "keep this text",
    );
  });

  test("Chat state is kept / Draft survives closing", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}`);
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

  test("Chat from the board / Board offers Chat", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}`);
    await expect(screen.getByRole("button", "Chat")).toBeVisible();
    await agent.act("Click the Chat button");
    await expect(screen.getByRole("dialog")).toHaveCount(1);
  });
});

describe("a project with specs, requirement Per-IP cap and requirement Retry-After", () => {
  let projectId = "";

  beforeEach(async ({ screen }) => {
    projectId = await seedSpecs(screen, ["Retry-After"]);
  });

  test("Opening the chat / Chat opens over a dialog", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}/specs`);
    await agent.act("Click the capability rate-limit");
    await agent.act("Click the requirement Per-IP cap in the open dialog");
    await agent.act("Click the Chat action in the header of the top dialog");
    await expect(screen.getByRole("dialog")).toHaveCount(3);
    const top = screen.getByRole("dialog").last();
    await expect(top.getByRole("textbox", "Message")).toBeVisible();
    await expect(top.getByRole("navigation", "breadcrumb")).toContainText("Chat");
  });

  test("Composer prefilled from the dialog below / Prefilled chip", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}/specs`);
    await agent.act("Click the capability rate-limit");
    await agent.act("Click the requirement Per-IP cap in the open dialog");
    await agent.act("Click the Chat action in the header of the top dialog");
    const composer = screen.getByRole("dialog").last().getByRole("textbox", "Message");
    await expect(composer).toContainText("Per-IP cap");
  });

  test("Composer prefilled from the dialog below / Draft is kept", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}/specs?d=chat:${projectId}`);
    await expect(screen.getByRole("dialog").getByRole("textbox", "Message")).toBeVisible();
    await agent.act("Type {text} in the Message box, then press Escape to close the chat", {
      params: { text: "cover the CLI" },
    });
    await expect(screen.getByRole("dialog")).toHaveCount(0);
    await agent.act("Click the capability rate-limit");
    await agent.act("Click the requirement Per-IP cap in the open dialog");
    await agent.act("Click the Chat action in the header of the top dialog");
    const composer = screen.getByRole("dialog").last().getByRole("textbox", "Message");
    await expect(composer).toContainText("cover the CLI");
    await expect(composer.getByText("Per-IP cap")).toHaveCount(0);
  });

  test("Composer prefilled from the dialog below / Untouched prefill is replaced", async ({
    agent,
    screen,
  }) => {
    await openPage(screen, `/projects/${projectId}/specs`);
    await agent.act("Click the capability rate-limit");
    await agent.act("Click the requirement Per-IP cap in the open dialog");
    await agent.act("Click the Chat action in the header of the top dialog");
    const composer = screen.getByRole("dialog").last().getByRole("textbox", "Message");
    await expect(composer).toContainText("Per-IP cap");
    await agent.act(
      "Press Escape to close the Chat dialog, then Escape to close the Per-IP cap dialog",
    );
    await agent.act("Click the requirement Retry-After in the capability dialog");
    await agent.act("Click the Chat action in the header of the top dialog");
    const next = screen.getByRole("dialog").last().getByRole("textbox", "Message");
    await expect(next).toContainText("Retry-After");
    await expect(next.getByText("Per-IP cap")).toHaveCount(0);
  });

  test("Dialog actions / Chat action in a dialog header", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}/specs`);
    await agent.act("Click the capability rate-limit");
    await agent.act("Click the requirement Per-IP cap in the open dialog");
    await expect(screen.getByRole("dialog").last().getByRole("button", "Chat")).toBeVisible();
  });
});

describe("a chat citing requirement Per-IP cap", () => {
  let projectId = "";

  beforeEach(async ({ screen }) => {
    await seedSpecs(screen);
    projectId = (
      await seedChat(screen, {
        repo: SPECS_REPO,
        messages: [{ author: "orchestrator", text: "See {requirement:Per-IP cap} for the limit." }],
      })
    ).projectId;
  });

  test("Opening the chat / Opening the chat returns to it", async ({ agent, screen, context }) => {
    await fixPlatform(context);
    await openPage(screen, `/projects/${projectId}?d=chat:${projectId}`);
    await agent.act("Click the Per-IP cap chip in the message");
    await expect(screen.getByRole("dialog")).toHaveCount(2);
    await agent.act("Press the keyboard shortcut Control+J on the page with the key press action");
    await expect(screen.getByRole("dialog")).toHaveCount(1);
    await expect(screen.getByRole("dialog").getByRole("textbox", "Message")).toBeVisible();
  });
});

describe("a long conversation about change per-ip-cap", () => {
  let projectId = "";

  beforeEach(async ({ screen }) => {
    projectId = (
      await seedChat(screen, {
        changes: [{ name: "per-ip-cap", start: true }],
        messages: Array.from({ length: 20 }, (_, n) => ({
          author: "orchestrator" as const,
          text: `filler ${n + 1}\nsecond line\nthird line`,
          thread: "change:per-ip-cap",
        })),
      })
    ).projectId;
  });

  test("Chat state is kept / Scroll position survives closing", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}`);
    await agent.act("Click the Chat button");
    const older = screen.getByText("filler 3 second line third line");
    await expect(screen.getByText("filler 20 second line third line")).toBeVisible();
    // Replying to an old message scrolls it into view: the scroll itself changes nothing the agent sees.
    await agent.act("Click Reply on the message filler 3");
    await expect(older).toBeInViewport();
    await agent.act("Press Escape to close the chat");
    await expect(screen.getByRole("dialog")).toHaveCount(0);
    await agent.act("Click the Chat button");
    await expect(older).toBeInViewport();
  });
});
