import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { holdRoute } from "./support/hold-route.ts";
import { banner, notesBox, region, submitButton } from "./support/requests-dialog.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { chooseAnswer, commentBox, openReview, writeComment } from "./support/review-dialog.ts";
import { failNext, topDialog } from "./support/timelines-dialog.ts";

const TAKEN = "A name was taken in the meantime. Check the new names and submit again.";
const UNREAD = "The final names could not be read.";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const openShaping = (screen: WebScreen) => openReview(screen, "shaping-review", "Proposed changes");

/** The card of a proposed change, titled with its final name. */
const change = (screen: WebScreen, name: string) => region(screen, name);

const alert = (screen: WebScreen, text: string) =>
  topDialog(screen).getByRole("alert").filter({ hasText: text });

test("Name taken before the approval", async ({ agent, screen }) => {
  const { drive } = await openShaping(screen);
  await expect(change(screen, "rate-limit")).toBeVisible();
  await chooseAnswer(agent, screen, "Approve");
  await agent.act("Type {text} into the Notes field", { params: { text: "keep it small" } });
  await expect(notesBox(screen)).toHaveValue("keep it small");
  await expect(submitButton(screen)).toBeEnabled();
  await drive({ kind: "take-name", name: "rate-limit" });
  await agent.act("Click the Submit answer button");
  await expect(alert(screen, TAKEN)).toBeVisible();
  await expect(change(screen, "rate-limit-2")).toContainText(
    "Will be named rate-limit-2, because rate-limit is taken.",
  );
  await expect(banner(screen)).toHaveCount(0);
  await expect(notesBox(screen)).toHaveValue("keep it small");
  await expect(submitButton(screen)).toBeEnabled();
  await agent.act("Click the Submit answer button again");
  await expect(region(screen, "Answered")).toContainText("keep it small");
  await expect(change(screen, "rate-limit-2")).toBeVisible();
});

test("Failed name preview is tried again", async ({ agent, context, screen }) => {
  const { drive } = await openShaping(screen);
  await chooseAnswer(agent, screen, "Approve");
  await expect(submitButton(screen)).toBeEnabled();
  // Taken before the preview, so only a read that succeeds can show the suffix.
  await drive({ kind: "take-name", name: "request-limit" });
  await failNext(context, "previewNames");
  await agent.act("Replace the Name of the proposed change rate-limit with {name}", {
    params: { name: "request-limit" },
  });
  await expect(alert(screen, UNREAD)).toBeVisible();
  await expect(submitButton(screen)).toBeDisabled();
  await agent.act("Click the Try again button");
  await expect(alert(screen, UNREAD)).toHaveCount(0);
  await expect(change(screen, "request-limit-2")).toContainText(
    "Will be named request-limit-2, because request-limit is taken.",
  );
  await expect(submitButton(screen)).toBeEnabled();
});

test("Locked while sending", async ({ agent, context, screen }) => {
  await openShaping(screen);
  await writeComment(agent, screen, "rate-limit", "Per route, please");
  await chooseAnswer(agent, screen, "Approve");
  const card = change(screen, "per-ip-cap");
  const fields = [
    card.getByRole("textbox", { name: "Name", exact: true }),
    card.getByRole("combobox", { name: "Priority", exact: true }),
    card.getByRole("checkbox", { name: "rate-limit", exact: true }),
  ] as const;
  const [name, priority, dependency] = fields;
  await expect(name).not.toHaveAttribute("readonly", "");
  await expect(priority).toBeEnabled();
  await expect(dependency).toBeEnabled();
  const held = await holdRoute(context, "answerRequest");
  // The typed note gives the step an effect to record while the answer is held.
  await agent.act(
    "Type {text} into the Notes field, then click the Submit answer button. The app is expected to show no result yet",
    { params: { text: "go on" } },
  );
  await held.reached;
  await expect(name).toHaveAttribute("readonly", "");
  await expect(priority).toBeDisabled();
  await expect(dependency).toBeDisabled();
  await expect(commentBox(screen, "rate-limit")).toHaveAttribute("readonly", "");
  await expect(commentBox(screen, "rate-limit")).toHaveValue("Per route, please");
  held.release();
  await expect(region(screen, "Answered")).toContainText("Per route, please");
});
