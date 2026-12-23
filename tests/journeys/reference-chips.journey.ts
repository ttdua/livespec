import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedChat, seedSpecs } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

let projectId = "";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  projectId = await seedSpecs(screen);
});

test("Interactive references / Chip in a text", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await agent.act("Click the capability rate-limit");
  await agent.act("Click the requirement Burst in the open dialog");
  const dialog = screen.getByRole("dialog").last();
  await expect(dialog).toContainText("Bursts SHALL be absorbed");
  await expect(dialog.getByRole("button", /seed-docs/)).toBeVisible();
  await expect(dialog).not.toContainText("ref:");
  await expect(dialog).not.toContainText("](");
});

test("Interactive references / Chip opens the item", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await agent.act("Click the capability rate-limit");
  await agent.act("Click the requirement Burst in the open dialog");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await agent.act("Click the Per-IP cap chip in the text of the Burst dialog");
  await expect(screen.getByRole("dialog")).toHaveCount(3);
  await expect(
    screen.getByRole("dialog").last().getByRole("heading", "Per-IP cap").first(),
  ).toBeVisible();
});

test("Interactive references / Forge chip opens the forge", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await agent.act("Click the capability rate-limit");
  await agent.act("Click the requirement Burst in the open dialog");
  const chip = screen.getByRole("dialog").last().getByRole("link", /#12/);
  await expect(chip).toHaveAttribute("href", "https://github.com/acme/specs-demo/issues/12");
  await expect(chip).toHaveAttribute("target", "_blank");
  await expect(chip).toHaveAttribute("rel", "noopener noreferrer");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
});

test("Item dialog content / Requirement text shows chips", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await agent.act("Click the capability rate-limit");
  await agent.act("Click the requirement Burst in the open dialog");
  const dialog = screen.getByRole("dialog").last();
  await expect(dialog.getByRole("button", /Per-IP cap/)).toBeVisible();
  await expect(dialog).not.toContainText("ref:");
});

describe("a chat with a forge chip that has no link", () => {
  beforeEach(async ({ screen }) => {
    const seeded = await seedChat(screen, {
      messages: [{ author: "orchestrator", text: "see @[Old ticket](ref:issue/legacy@1)" }],
    });
    await openPage(screen, `/?d=chat:${seeded.projectId}`);
  });

  test("Forge chip without a link / Unresolved forge chip label on focus", async ({
    agent,
    screen,
  }) => {
    await agent.act("Move keyboard focus to the legacy chip in the message");
    await expect(screen.getByRole("tooltip")).toHaveText("Old ticket");
  });
});
