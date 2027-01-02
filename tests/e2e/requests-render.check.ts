import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { openPage } from "../../e2e/pending.ts";
import {
  answerGroup,
  ask,
  discussionList,
  messageBox,
  openRequest,
  region,
  requirementChip,
  submitButton,
} from "./support/requests-dialog.ts";
import { driveRequest, seedRequest, type SeededRequest } from "./support/requests-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { topDialog } from "./support/timelines-dialog.ts";
import type { RequestScenario } from "../../apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const requestId = ({ ids }: SeededRequest): string => ids["request"] ?? "";

async function open(screen: WebScreen, scenario: RequestScenario): Promise<void> {
  await openRequest(screen, requestId(await seedRequest(screen, scenario)));
}

const later = (screen: WebScreen) =>
  topDialog(screen).getByRole("button", { name: "Answer later", exact: true });

test("Unknown request", async ({ screen }) => {
  await openPage(screen, "/?d=request:request_nope");
  const dialog = topDialog(screen);
  await expect(dialog.getByRole("heading", "Not found")).toBeVisible();
  await expect(dialog).toContainText("request");
  await expect(dialog).toContainText("request_nope");
});

test("Changed evidence is marked", async ({ screen }) => {
  const seeded = await seedRequest(screen, "question");
  await driveRequest(screen, {
    projectId: seeded.projectId,
    requestId: requestId(seeded),
    step: { kind: "edit-requirement" },
  });
  await openRequest(screen, requestId(seeded));
  await expect(requirementChip(screen)).toContainText("changed");
});

test("Closed request has no message box", async ({ screen }) => {
  await open(screen, "answered");
  await expect(region(screen, "Answered")).toContainText("behind Nginx");
  await expect(discussionList(screen).getByRole("listitem")).toHaveCount(2);
  await expect(messageBox(screen)).toHaveCount(0);
  await expect(answerGroup(screen)).toHaveCount(0);
});

test("Blocking question", async ({ screen }) => {
  await open(screen, "question");
  await expect(answerGroup(screen)).toBeVisible();
  await expect(topDialog(screen)).toContainText("The change waits");
  await expect(later(screen)).toHaveCount(0);
  await open(screen, "not-blocking");
  await expect(later(screen)).toBeVisible();
});

test("Withdrawn request", async ({ screen }) => {
  await open(screen, "withdrawn");
  await expect(region(screen, "Withdrawn")).toContainText("change abandoned");
  await expect(answerGroup(screen)).toHaveCount(0);
  await expect(submitButton(screen)).toHaveCount(0);
});

test("Markup in texts is shown as characters", async ({ screen }) => {
  const seeded = await seedRequest(screen, "question");
  const target = { projectId: seeded.projectId, requestId: requestId(seeded) };
  await driveRequest(screen, {
    ...target,
    step: { kind: "revise", ask: "Is <b>bold</b> trusted?" },
  });
  await driveRequest(screen, { ...target, step: { kind: "reply", text: "No <i>italic</i>" } });
  await openRequest(screen, target.requestId);
  await expect(ask(screen)).toHaveText("Is <b>bold</b> trusted?");
  await expect(discussionList(screen)).toContainText("No <i>italic</i>");
});

test("Cited session opens its dialog", async ({ agent, screen }) => {
  await open(screen, "question-session");
  await agent.act("Click the Session button in the evidence");
  await expect(
    topDialog(screen).getByRole("heading", { name: "Inputs", exact: true }),
  ).toBeVisible();
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await agent.act("Close the dialog on top with its Close button");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(ask(screen)).toHaveText("Which header is trusted?");
});
