import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedSpecs } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

let projectId = "";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  projectId = await seedSpecs(screen);
});

test("Specs view sections / Sections list the living docs", async ({ screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await expect(screen.getByRole("heading")).toHaveText([
    "acme/specs-demo",
    "Capabilities",
    "Product",
    "Constraints",
    "Glossary",
    "Decisions",
  ]);
  await expect(screen.getByRole("button", /Livespec keeps specs live\./)).toBeVisible();
  await expect(screen.getByRole("button", /Bun only\./)).toBeVisible();
  await expect(screen.getByRole("button", /rate-limit/)).toBeVisible();
  await expect(screen.getByRole("button", /^Cap /)).toBeVisible();
  await expect(screen.getByRole("button", /^Unit /)).toBeVisible();
  await expect(screen.getByRole("button", /Use SQLite/)).toBeVisible();
  await expect(screen.getByRole("button", /Use files/)).toBeVisible();
});

test("Glossary search / Search filters terms", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await expect(screen.getByRole("button", /^Cap /)).toBeVisible();
  await agent.act("Type {text} in the Search glossary box", { params: { text: "unit" } });
  await expect(screen.getByRole("button", /^Unit /)).toBeVisible();
  await expect(screen.getByRole("button", /^Cap /)).toHaveCount(0);
});

test("Glossary search / No match", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await expect(screen.getByRole("button", /^Cap /)).toBeVisible();
  await agent.act("Type {text} in the Search glossary box", { params: { text: "zzz" } });
  await expect(screen.getByText("No matching terms")).toBeVisible();
});

test("Item dialogs / Glossary term opens its dialog", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await expect(screen.getByRole("button", /^Cap /)).toBeVisible();
  await agent.act("Click the glossary term Cap");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(screen.getByRole("dialog").getByRole("heading", "Cap").first()).toBeVisible();
  await expect(screen.getByRole("dialog")).toContainText("The most requests allowed.");
});

test("Item dialog content / Capability opens its dialog", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await expect(screen.getByRole("button", /rate-limit/)).toBeVisible();
  await agent.act("Click the capability rate-limit");
  const dialog = screen.getByRole("dialog");
  await expect(dialog.getByRole("heading", "rate-limit").first()).toBeVisible();
  await expect(dialog).toContainText("Caps requests.");
  await expect(dialog).toContainText("src/limits/**");
  await expect(dialog.getByRole("button", "Requirements")).toBeVisible();
  await expect(dialog.getByRole("button", /Per-IP cap/)).toBeVisible();
  await expect(dialog.getByRole("button", /Burst/)).toBeVisible();
});

test("Item dialog content / Constraints opens its dialog", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await expect(screen.getByRole("heading", "Constraints")).toBeVisible();
  await agent.act("Click the Constraints row in the Constraints section");
  const dialog = screen.getByRole("dialog");
  await expect(dialog.getByRole("heading", "Constraints").first()).toBeVisible();
  await expect(dialog).toContainText("Bun only.");
  await expect(dialog).toContainText("No ranges.");
});

test("Item dialog related groups / Requirement opens from its capability", async ({
  agent,
  screen,
}) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await expect(screen.getByRole("button", /rate-limit/)).toBeVisible();
  await agent.act("Click the capability rate-limit");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await agent.act("Click the requirement Per-IP cap in the open dialog");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  const top = screen.getByRole("dialog").last();
  await expect(top.getByRole("heading", "Per-IP cap").first()).toBeVisible();
  await expect(top).toContainText("Each IP SHALL be capped at 100 requests.");
  await expect(top).toContainText("WHEN");
  await expect(top).toContainText("a client sends a request");
  await expect(top).toContainText("THEN");
  await expect(top).toContainText("the limit is checked");
  await expect(top.getByRole("button", "Capability")).toBeVisible();
  await expect(top.getByRole("button", /rate-limit/)).toBeVisible();
});

test("Item dialog related groups / Decision shows its successor", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await expect(screen.getByRole("button", /Use SQLite/)).toBeVisible();
  await agent.act("Click the decision Use SQLite");
  const dialog = screen.getByRole("dialog");
  await expect(dialog.getByRole("heading", "1. Use SQLite").first()).toBeVisible();
  await expect(dialog).toContainText("superseded");
  await expect(dialog.getByRole("button", "Superseded by")).toBeVisible();
  await expect(dialog.getByRole("button", /Use files/)).toBeVisible();
});

test("Item history / Requirement history names its changes", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await expect(screen.getByRole("button", /rate-limit/)).toBeVisible();
  await agent.act("Click the capability rate-limit");
  await agent.act("Click the requirement Per-IP cap in the open dialog");
  const top = screen.getByRole("dialog").last();
  await expect(top).toContainText(/version 2 by tighten-limits[\s\S]*version 1 by seed-docs/);
});

test("Being changed badges / Badge on the changed item", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/specs`);
  await expect(screen.getByRole("button", /rate-limit/)).toBeVisible();
  await agent.act("Click the capability rate-limit");
  await agent.act("Click the requirement Per-IP cap in the open dialog");
  const top = screen.getByRole("dialog").last();
  await expect(top.getByRole("heading", "Per-IP cap").first()).toBeVisible();
  await expect(top).toContainText("Being changed by add-cache");
});
