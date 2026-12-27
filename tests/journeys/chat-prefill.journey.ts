import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedRequest, seedTimeline } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

test("Composer prefilled from the dialog below / Prefilled Shaping chip is current", async ({
  agent,
  screen,
}) => {
  const { projectId, ids } = await seedTimeline(screen, "shaping");
  await openPage(screen, `/projects/${projectId}/shapings?d=shaping:${ids["Rate limits"]}`);
  await agent.act("Click the Chat action in the header of the top dialog");
  const composer = screen.getByRole("dialog").last().getByRole("textbox", "Message");
  await expect(composer).toContainText("Rate limits");
  await agent.act("Press Enter in the Message box");
  const sent = screen.getByRole("listitem").filter({ hasText: "routing…" }).last();
  const chip = sent.getByRole("button", /Rate limits/);
  await expect(chip).toContainText("active");
  await expect(chip).not.toContainText("changed");
});

test("Composer prefilled from the dialog below / Prefilled change chip is current", async ({
  agent,
  screen,
}) => {
  const { projectId, ids } = await seedTimeline(screen, "idle");
  await openPage(screen, `/projects/${projectId}?d=change:${ids["per-ip-cap"]}`);
  await agent.act("Click the Chat action in the header of the top dialog");
  const composer = screen.getByRole("dialog").last().getByRole("textbox", "Message");
  await expect(composer).toContainText("per-ip-cap");
  await agent.act("Press Enter in the Message box");
  const sent = screen.getByRole("listitem").filter({ hasText: "routing…" }).last();
  const chip = sent.getByRole("button", /per-ip-cap/);
  await expect(chip).toContainText("phase define");
  await expect(chip).not.toContainText("changed");
});

test("Composer prefilled from the dialog below / Prefilled request chip is current", async ({
  agent,
  screen,
}) => {
  const { projectId, ids } = await seedRequest(screen, "answered");
  await openPage(screen, `/projects/${projectId}?d=request:${ids["request"]}`);
  await agent.act("Click the Chat action in the header of the top dialog");
  const composer = screen.getByRole("dialog").last().getByRole("textbox", "Message");
  await expect(composer).toContainText("Which header is trusted?");
  await agent.act("Press Enter in the Message box");
  const sent = screen.getByRole("listitem").filter({ hasText: "routing…" }).last();
  const chip = sent.getByRole("button", /Which header is trusted\?/);
  await expect(chip).toContainText("answered");
  await expect(chip).not.toContainText("changed");
});
