import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedChat, seedSpecs, SPECS_REPO } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

let projectId = "";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  projectId = await seedSpecs(screen);
  await seedChat(screen, { repo: SPECS_REPO, messages: [] });
});

describe("an empty chat over specs with requirement Per-IP cap and its scenario", () => {
  beforeEach(async ({ screen }) => {
    await openPage(screen, `/?d=chat:${projectId}`);
  });

  test("Spec items in the composer / Choose a requirement", async ({ agent, screen }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "@req:per-ip" } });
    await expect(screen.getByRole("listbox", "References")).toBeVisible();
    await agent.act("Choose the requirement Per-IP cap in the picker");
    await expect(screen.getByRole("listbox", "References")).toHaveCount(0);
    const composer = screen.getByRole("textbox", "Message");
    await expect(composer).toContainText("Per-IP cap");
    await expect(composer).not.toContainText("@req:");
  });

  test("Spec items in the composer / Choose a scenario", async ({ agent, screen }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "@sc:per-ip" } });
    const picker = screen.getByRole("listbox", "References");
    await expect(picker.getByRole("option")).toHaveCount(1);
    await expect(picker.getByRole("option")).toContainText("rate-limit › Per-IP cap");
    await agent.act("Choose the scenario Per-IP cap holds in the picker");
    await expect(picker).toHaveCount(0);
    const composer = screen.getByRole("textbox", "Message");
    await expect(composer).toContainText("Per-IP cap holds");
    await expect(composer).not.toContainText("@sc:");
  });

  test("Interactive references / Scenario chip opens its requirement", async ({
    agent,
    screen,
  }) => {
    await agent.act("Type {text} in the Message box", { params: { text: "@sc:per-ip" } });
    await expect(screen.getByRole("listbox", "References")).toBeVisible();
    await agent.act("Choose the scenario Per-IP cap holds in the picker");
    await expect(screen.getByRole("listbox", "References")).toHaveCount(0);
    await agent.act("Press Enter in the Message box");
    const sent = screen.getByRole("listitem").filter({ hasText: "routing…" });
    await expect(sent.getByRole("button", /Per-IP cap holds/)).toBeVisible();
    await agent.act("Click the Per-IP cap holds chip in the sent message");
    await expect(screen.getByRole("dialog")).toHaveCount(2);
    await expect(
      screen.getByRole("dialog").last().getByRole("heading", "Per-IP cap").first(),
    ).toBeVisible();
  });
});

test("Composer prefilled from the dialog below / Prefilled spec chip is current", async ({
  agent,
  screen,
}) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await agent.act("Click the capability rate-limit");
  await agent.act("Click the requirement Per-IP cap in the open dialog");
  await agent.act("Click the Chat action in the header of the top dialog");
  const chat = screen.getByRole("dialog").last();
  await expect(chat.getByRole("textbox", "Message")).toContainText("Per-IP cap");
  await agent.act("Press Enter in the Message box");
  const sent = chat.getByRole("listitem").filter({ hasText: "routing…" });
  const chip = sent.getByRole("button", /Per-IP cap/);
  await expect(chip).toContainText("living");
  await expect(chip).not.toContainText("changed");
});
