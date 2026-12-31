import { beforeEach, describe, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedRequest, type SeededRequest } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";
import {
  answerGroup,
  ask,
  messageBox,
  notesBox,
  openRequest,
  radio,
  region,
  requirementChip,
  submitButton,
} from "../e2e/support/requests-dialog.ts";
import { topDialog } from "../e2e/support/timelines-dialog.ts";
import type { RequestScenario } from "../../apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts";

const HEADER_ASK = "Which header is trusted?";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

const requestId = ({ ids }: SeededRequest): string => ids["request"] ?? "";

async function open(screen: WebScreen, scenario: RequestScenario): Promise<void> {
  await openRequest(screen, requestId(await seedRequest(screen, scenario)));
}

describe("a question waiting in the chat", () => {
  let seeded: SeededRequest = { projectId: "", ids: {} };

  beforeEach(async ({ screen }) => {
    seeded = await seedRequest(screen, "question");
    await openPage(screen, `/projects/${seeded.projectId}?d=chat:${seeded.projectId}`);
  });

  test("Request dialog / Request opens from the chat", async ({ agent, screen }) => {
    await agent.act(
      "Click the Request card Which header is trusted? inside the conversation messages, not the row of the Waiting for you list",
    );
    await expect(screen.getByRole("dialog")).toHaveCount(2);
    await expect(screen).toHaveURL(new RegExp(`d=request(:|%3A)${requestId(seeded)}`));
    await expect(ask(screen)).toHaveText(HEADER_ASK);
  });

  test("Request dialog / Waiting row opens the request", async ({ agent, screen }) => {
    await agent.act(
      "Click the question Which header is trusted? in the Waiting for you list, not the card in the conversation",
    );
    await expect(screen.getByRole("dialog")).toHaveCount(2);
    await expect(screen).toHaveURL(new RegExp(`d=request(:|%3A)${requestId(seeded)}`));
    await expect(ask(screen)).toHaveText(HEADER_ASK);
  });
});

test("Request header / Question header", async ({ screen }) => {
  await open(screen, "question");
  const header = topDialog(screen).getByRole("group", { name: "Request header", exact: true });
  await expect(header.getByText("Question", { exact: true })).toBeVisible();
  await expect(header.getByRole("button", /^change per-ip-cap/)).toBeVisible();
  await expect(header.getByText("Build", { exact: true })).toBeVisible();
  await expect(header.getByText(/^asked (just now|.+ ago)$/)).toBeVisible();
  await expect(header.getByText("Blocking", { exact: true })).toBeVisible();
  await expect(ask(screen)).toHaveText(HEADER_ASK);
  await expect(region(screen, "Why now")).toContainText("The limiter needs the client address");
});

test("Request evidence / Evidence opens on top", async ({ agent, screen }) => {
  await open(screen, "question");
  await agent.act("Type {note} into the Notes field", { params: { note: "check the proxy" } });
  await expect(notesBox(screen)).toHaveValue("check the proxy");
  await expect(requirementChip(screen)).toBeVisible();
  await agent.act("Click the Per-IP cap requirement chip in the Evidence list");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await expect(topDialog(screen).getByRole("navigation", "breadcrumb")).toContainText("Per-IP cap");
  await agent.act("Close the top dialog, the Per-IP cap requirement, with its close control");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(notesBox(screen)).toHaveValue("check the proxy");
});

test("Agent briefing / Unsupported claim is marked", async ({ screen }) => {
  await open(screen, "question");
  const briefing = region(screen, "Agent briefing");
  await expect(briefing).toContainText("Advice from the agent, not a decision");
  const supported = briefing.getByRole("listitem").filter({ hasText: "Nginx sets X-Real-IP" });
  const spoofed = briefing
    .getByRole("listitem")
    .filter({ hasText: "X-Forwarded-For can be spoofed" });
  await expect(supported).toContainText("Per-IP cap");
  await expect(supported).not.toContainText("unsupported");
  await expect(spoofed).toContainText("unsupported");
});

test("Answer options / Recommended option is not chosen", async ({ screen }) => {
  await open(screen, "question");
  await expect(answerGroup(screen)).toContainText(
    /X-Real-IP\s*recommended\s*The limiter reads the header Nginx sets/,
  );
  await expect(answerGroup(screen).getByText("recommended", { exact: true })).toHaveCount(1);
  await expect(radio(screen, "X-Real-IP")).not.toBeChecked();
  await expect(radio(screen, "X-Forwarded-For")).not.toBeChecked();
  await expect(radio(screen, "Write my own answer")).not.toBeChecked();
});

test("Request changes in the dialog / Gate that awaits a revision", async ({ screen }) => {
  await open(screen, "gate-awaiting");
  await expect(region(screen, "Waiting for a revision")).toContainText("Split the scenario");
  await expect(answerGroup(screen)).toHaveCount(0);
  await expect(submitButton(screen)).toHaveCount(0);
  await expect(topDialog(screen).getByRole("button", "Answer later")).toHaveCount(0);
  await expect(messageBox(screen)).toBeVisible();
});

test("Closed requests and earlier rounds / Answered request", async ({ screen }) => {
  await open(screen, "answered");
  await expect(region(screen, "Answered")).toContainText("X-Real-IP");
  await expect(region(screen, "Answered")).toContainText("behind Nginx");
  await expect(answerGroup(screen)).toHaveCount(0);
  await expect(notesBox(screen)).toHaveCount(0);
  await expect(submitButton(screen)).toHaveCount(0);
});

test("Closed requests and earlier rounds / Earlier rounds are folded", async ({
  agent,
  screen,
}) => {
  await open(screen, "gate-round-2");
  const rounds = topDialog(screen).getByRole("button", "Earlier rounds");
  await expect(rounds).toHaveAttribute("aria-expanded", "false");
  await expect(topDialog(screen)).toContainText(/Earlier rounds[\s\S]*Why now/);
  await expect(region(screen, "Round 1")).toHaveCount(0);
  await agent.act("Click Earlier rounds to unfold it");
  await expect(region(screen, "Round 1")).toContainText("Approve the spec of the per-IP cap?");
  await expect(region(screen, "Round 1")).toContainText("Split the scenario");
});

test("Request related groups / Groups of a question", async ({ screen }) => {
  await open(screen, "question");
  await expect(
    topDialog(screen).getByRole("group", /^(Spec|Work|Code|Review|Origin|History)$/),
  ).toHaveText([
    /^Spec.*Per-IP cap/,
    /^Work.*per-ip-cap/,
    /^Code\s*None$/,
    /^Review\s*None$/,
    /^Origin.*#12/,
    /^History\s*None$/,
  ]);
});

test("Closed requests and earlier rounds / Comments of an earlier round", async ({
  agent,
  screen,
}) => {
  await open(screen, "define-gate-round-2");
  await expect(region(screen, "Round 1")).toHaveCount(0);
  await agent.act("Click Earlier rounds to unfold it");
  await expect(
    region(screen, "Round 1")
      .getByRole("list", { name: "Round 1 comments", exact: true })
      .getByRole("listitem"),
  ).toHaveText([/^Per-IP cap\s*Name the limit$/]);
});
