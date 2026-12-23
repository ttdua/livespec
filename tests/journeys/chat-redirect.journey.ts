import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedChat } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

describe("a reply to a message and an open change", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      changes: [{ name: "per-ip-cap", start: true }],
      messages: [{ author: "user", text: "what is the cap?", routing: { decision: "reply" } }],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Redirect a message / Redirect to a change", async ({ agent, screen }) => {
    await agent.act("Open Redirect on the message what is the cap? and choose Send to change…");
    await agent.act("Choose the change per-ip-cap");
    const line = screen.getByRole("listitem").filter({ hasText: "what is the cap?" });
    await expect(line.getByRole("button", /per-ip-cap/)).toBeVisible();
    await expect(line).toContainText("redirected");
  });
});

describe("a message attached to change per-ip-cap, to open a Shaping", () => {
  let projectId = "";

  beforeEach(async ({ screen }) => {
    projectId = (
      await seedChat(screen, {
        changes: [{ name: "per-ip-cap", start: true }],
        messages: [
          {
            author: "user",
            text: "limit per user too",
            routing: { decision: "attach", change: "per-ip-cap" },
          },
        ],
      })
    ).projectId;
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Redirect a message / Redirect to a new Shaping", async ({ agent, screen }) => {
    await agent.act("Open Redirect on the message limit per user too and choose Open a Shaping");
    await agent.act("Type {title} in the Shaping title box and click Open", {
      params: { title: "Per-user limits" },
    });
    const line = screen.getByRole("listitem").filter({ hasText: "limit per user too" });
    await expect(line).toContainText("→ Shaping");
    await expect(line).toContainText("redirected");
    await openPage(screen, `/projects/${projectId}/shapings`);
    await expect(screen.getByText("Per-user limits")).toBeVisible();
  });
});

describe("a message attached to change per-ip-cap, to answer", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      changes: [{ name: "per-ip-cap", start: true }],
      messages: [
        {
          author: "user",
          text: "is the cap tight?",
          routing: { decision: "attach", change: "per-ip-cap" },
        },
      ],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Redirect a message / Just answer", async ({ agent, screen }) => {
    await agent.act("Open Redirect on the message is the cap tight? and choose Just answer");
    const line = screen.getByRole("listitem").filter({ hasText: "is the cap tight?" });
    await expect(line).toContainText("→ answered");
    await expect(line).toContainText("redirected");
  });
});

describe("a reply to a message and an open Shaping", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      shapings: [{ title: "Rate limits" }],
      messages: [{ author: "user", text: "what about bursts?", routing: { decision: "reply" } }],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Redirect a message / Redirect to an open Shaping", async ({ agent, screen }) => {
    await agent.act("Open Redirect on the message what about bursts? and choose Add to Shaping…");
    await agent.act("Click the button Rate limits in the list of open Shapings");
    const line = screen.getByRole("listitem").filter({ hasText: "what about bursts?" });
    await expect(line).toContainText("→ Shaping");
    await expect(line).toContainText("redirected");
  });
});

describe("a message already routed to a Shaping", () => {
  beforeEach(async ({ screen }) => {
    const { projectId } = await seedChat(screen, {
      shapings: [{ title: "Rate limits" }],
      messages: [{ author: "user", text: "shape the limits", routing: { decision: "shape" } }],
    });
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Redirect a message / Current routing is disabled", async ({ agent, screen }) => {
    await agent.act("Open the Redirect menu of the message shape the limits");
    await expect(screen.getByRole("menuitem", "Open a Shaping")).toBeDisabled();
    await expect(screen.getByRole("menuitem", "Add to Shaping…")).toBeDisabled();
    await expect(screen.getByRole("menuitem", "Just answer")).toBeEnabled();
  });
});
