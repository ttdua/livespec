import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedRequest } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";
import { notesBox, openRequest, region, submitButton } from "../e2e/support/requests-dialog.ts";
import { chooseAnswer, writeComment } from "../e2e/support/review-dialog.ts";
import { topDialog } from "../e2e/support/timelines-dialog.ts";
import type { RequestScenario } from "../../apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

async function open(screen: WebScreen, scenario: RequestScenario = "define-gate"): Promise<void> {
  const { ids } = await seedRequest(screen, scenario);
  await openRequest(screen, ids["request"] ?? "");
  await expect(
    topDialog(screen).getByRole("heading", { name: "Spec changes", exact: true }),
  ).toBeVisible();
}

test("Define gate view / Whole spec is read in the gate", async ({ screen }) => {
  await open(screen);
  const document = region(screen, "Change document");
  await expect(document).toContainText("Bursts from one address starve the others.");
  await expect(document).toContainText("The request limiter");
  await expect(document).toContainText("A sliding window per client IP.");
  const capability = region(screen, "Capability rate-limit");
  await expect(capability).toContainText(/Requirement\s*Retry after\s*New/);
  await expect(capability).toContainText(/Requirement\s*Per-IP cap\s*Changed/);
  await expect(capability).toContainText(/Requirement\s*Socket fallback\s*Removed/);
  const scenario = region(screen, "Scenario Burst");
  await expect(scenario).toContainText(/WHEN\s*a client sends a request/);
  await expect(scenario).toContainText(/THEN\s*the limit is checked/);
  await expect(region(screen, "Window")).toContainText(/Glossary term\s*Window\s*New/);
});

test("Differences of changed items / Raw text", async ({ agent, screen }) => {
  await open(screen);
  const changes = region(screen, "Spec changes");
  // `ins` and `del` carry the roles insertion and deletion, which `getByRole` does not offer.
  const marked = (tag: "ins" | "del") => screen.locator(tag, { within: changes });
  await agent.act("Click the Raw text button of the spec changes");
  await expect(changes).toContainText("specs/rate-limit/spec.md");
  await expect(region(screen, "Per-IP cap")).toHaveCount(0);
  await expect(marked("ins").filter({ hasText: "Retry after" }).first()).toBeVisible();
  await expect(marked("del").filter({ hasText: "Socket fallback" }).first()).toBeVisible();
  await agent.act("Click the Entries button of the spec changes");
  await expect(region(screen, "Per-IP cap")).toBeVisible();
  await expect(changes).not.toContainText("specs/rate-limit/spec.md");
});

test("Inline comments on reviewed items / Comment on a scenario", async ({ agent, screen }) => {
  await open(screen);
  await writeComment(agent, screen, "Burst", "Name the limit");
  await chooseAnswer(agent, screen, "Request changes");
  await agent.act("Type {text} into the Notes field", { params: { text: "Be precise" } });
  await expect(notesBox(screen)).toHaveValue("Be precise");
  await expect(submitButton(screen)).toBeEnabled();
  await agent.act("Click the Submit answer button");
  const waiting = region(screen, "Waiting for a revision");
  await expect(waiting).toContainText("Be precise");
  await expect(waiting.getByRole("listitem")).toHaveText([/^Burst\s*Name the limit$/]);
});

test("Comments belong to their item / Earlier comment at its item", async ({ screen }) => {
  await open(screen, "define-gate-round-2");
  const earlier = region(screen, "Per-IP cap").getByRole("list", {
    name: "Earlier comments on Per-IP cap",
    exact: true,
  });
  await expect(earlier).toHaveText("Round 1: Name the limit");
});
