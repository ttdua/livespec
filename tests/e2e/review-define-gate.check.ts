import { beforeEach, test, type WebContext, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { whenHydrated } from "../../e2e/pending.ts";
import { fixPlatform } from "../../e2e/platform.ts";
import { getDraft } from "./support/dialogs-seed.ts";
import { holdRoute } from "./support/hold-route.ts";
import { inputLog, logInput } from "./support/input-log.ts";
import { quietFor } from "./support/quiet-window.ts";
import {
  answerGroup,
  banner,
  notesBox,
  openRequest,
  region,
  submitButton,
} from "./support/requests-dialog.ts";
import { storedRounds } from "./support/requests-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import {
  chooseAnswer,
  commentBox,
  commentButton,
  openReview,
  reloadDialog,
  seedReview,
  writeComment,
} from "./support/review-dialog.ts";
import { gateRequests, topDialog } from "./support/timelines-dialog.ts";

/** Longer than a submit takes to show its result. */
const NOTHING_HAPPENS_MS = 1500;
const ASKED_TEXT = "IP SHALL be capped, answers cached.";
const EDITED_TEXT = "Retries count too.";
const EDITED_NOTICE =
  "The spec was edited after the question was asked. You see the newest version.";
const NEWER_NOTICE = "The spec was edited after this answer. You see the newest version.";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const openGate = (screen: WebScreen) => openReview(screen, "define-gate", "Spec changes");

/** The entry of the changed requirement. */
const changedEntry = (screen: WebScreen) => region(screen, "Per-IP cap");

/**
 * Holds the reads of the gate's content until `fail()`, and fails each one until `recover()`: the
 * view reads a failed content again by itself.
 */
async function failingReads(context: WebContext) {
  const released = Promise.withResolvers<void>();
  let failing = true;
  await context.route(/\/_app\/remote\/[^/]+\/getDefineGate(?![A-Za-z])/, async (route) => {
    await released.promise;
    await (failing ? route.abort() : route.continue());
  });
  return {
    fail: () => released.resolve(),
    recover: () => {
      failing = false;
    },
  };
}

test("Edited while open", async ({ agent, screen }) => {
  const { drive } = await openGate(screen);
  await expect(changedEntry(screen)).not.toContainText(EDITED_TEXT);
  await drive({ kind: "edit-draft", edit: "text" });
  await expect(banner(screen)).toBeVisible();
  await quietFor(NOTHING_HAPPENS_MS, "the shown spec waits for the reload");
  await expect(changedEntry(screen)).toContainText(ASKED_TEXT);
  await expect(changedEntry(screen)).not.toContainText(EDITED_TEXT);
  await reloadDialog(agent, screen);
  await expect(changedEntry(screen)).toContainText(EDITED_TEXT);
});

test("Edited after the question", async ({ agent, screen }) => {
  const { id, drive } = await seedReview(screen, "define-gate");
  await drive({ kind: "edit-draft", edit: "text" });
  await openRequest(screen, id);
  await expect(topDialog(screen)).toContainText(EDITED_NOTICE);
  await expect(changedEntry(screen)).toContainText(EDITED_TEXT);
  await chooseAnswer(agent, screen, "Approve");
  await agent.act("Click the Submit answer button");
  await expect(region(screen, "Answered")).toContainText("Approve");
});

test("Changed words are marked", async ({ screen }) => {
  await openGate(screen);
  // `ins` and `del` carry the roles insertion and deletion, which `getByRole` does not offer.
  const marked = (tag: "ins" | "del") => screen.locator(tag, { within: changedEntry(screen) });
  await expect(marked("ins")).toHaveCount(1);
  await expect(marked("ins")).toContainText("client");
  await expect(marked("del")).toHaveCount(0);
});

test("Drafts gone after the merge", async ({ screen }) => {
  const { id, drive } = await seedReview(screen, "define-gate");
  await drive({ kind: "answer", optionId: "approve" });
  await drive({ kind: "merge" });
  await openRequest(screen, id);
  await expect(region(screen, "Change document")).toContainText("The request limiter");
  await expect(region(screen, "Spec changes")).toContainText(
    "The spec changes are part of the specs now.",
  );
});

test("Delta emptied while the gate waits", async ({ screen }) => {
  const { id, drive } = await seedReview(screen, "define-gate");
  await drive({ kind: "empty-draft" });
  await openRequest(screen, id);
  await expect(region(screen, "Spec changes")).toContainText("The spec delta holds no change.");
});

test("Drafts edited after the answer", async ({ screen }) => {
  const { id, drive } = await seedReview(screen, "define-gate");
  await drive({ kind: "answer", optionId: "approve" });
  await drive({ kind: "edit-draft", edit: "text" });
  await openRequest(screen, id);
  await expect(topDialog(screen)).toContainText(NEWER_NOTICE);
  await expect(changedEntry(screen)).toContainText(EDITED_TEXT);
});

test("Only a reference changes", async ({ agent, screen }) => {
  const { id, drive } = await seedReview(screen, "define-gate");
  await drive({ kind: "retarget-reference" });
  await openRequest(screen, id);
  await agent.act("Click the Raw text button of the spec changes");
  const changes = region(screen, "Spec changes");
  await expect(changes).toContainText("specs/rate-limit/spec.md");
  const line = /Bursts SHALL be absorbed, as Per-IP cap, seed-docs, #12 Rate limit bug explain\./;
  // `ins` and `del` carry the roles insertion and deletion, which `getByRole` does not offer.
  const marked = (tag: "ins" | "del") => screen.locator(tag, { within: changes });
  await expect(marked("del").filter({ hasText: line })).toHaveCount(1);
  await expect(marked("ins").filter({ hasText: line })).toHaveCount(1);
  await expect(changes).toContainText(/explain\.\s*reference changed/);
  await expect(changes).not.toContainText("ref:");
});

test("Content not shown yet", async ({ agent, context, screen }) => {
  const reads = await failingReads(context);
  const { id, drive } = await seedReview(screen, "define-gate");
  await screen.navigate(`/?d=request:${id}`);
  await whenHydrated(screen);
  await expect(region(screen, "Why now")).toBeVisible();
  await chooseAnswer(agent, screen, "Approve");
  await expect(submitButton(screen)).toBeDisabled();
  await expect(topDialog(screen)).toContainText("Loading the content…");
  reads.fail();
  await expect(topDialog(screen)).toContainText("The content could not be read.");
  await expect(submitButton(screen)).toBeDisabled();
  reads.recover();
  await drive({ kind: "edit-draft", edit: "text" });
  await expect(banner(screen)).toBeVisible();
  await reloadDialog(agent, screen);
  await expect(changedEntry(screen)).toContainText(EDITED_TEXT);
  await expect(submitButton(screen)).toBeEnabled();
});

test("View shows an older version", async ({ agent, context, screen }) => {
  const { drive } = await openGate(screen);
  await chooseAnswer(agent, screen, "Approve");
  await expect(submitButton(screen)).toBeEnabled();
  await drive({ kind: "edit-draft", edit: "text" });
  await expect(banner(screen)).toBeVisible();
  const held = await gateRequests(context, "getDefineGate");
  await reloadDialog(agent, screen);
  await held.reached;
  await expect(changedEntry(screen)).toContainText(ASKED_TEXT);
  await expect(changedEntry(screen)).not.toContainText(EDITED_TEXT);
  await expect(submitButton(screen)).toBeDisabled();
  held.release();
  await expect(changedEntry(screen)).toContainText(EDITED_TEXT);
  await expect(submitButton(screen)).toBeEnabled();
});

test("Locked while sending", async ({ agent, context, screen }) => {
  await openGate(screen);
  await writeComment(agent, screen, "Per-IP cap", "Name the limit");
  await chooseAnswer(agent, screen, "Approve");
  await expect(commentButton(screen, "Retry after")).toBeEnabled();
  const held = await holdRoute(context, "answerRequest");
  // The typed note gives the step an effect to record while the answer is held.
  await agent.act(
    "Type {text} into the Notes field, then click the Submit answer button. The app is expected to show no result yet",
    { params: { text: "go on" } },
  );
  await held.reached;
  await expect(commentBox(screen, "Per-IP cap")).toHaveAttribute("readonly", "");
  await expect(commentBox(screen, "Per-IP cap")).toHaveValue("Name the limit");
  await expect(commentButton(screen, "Retry after")).toBeDisabled();
  held.release();
  await expect(region(screen, "Answered")).toContainText("Name the limit");
});

test("Shortcut in a view's editor", async ({ agent, context, screen }) => {
  await fixPlatform(context);
  await logInput(context);
  await openGate(screen);
  await chooseAnswer(agent, screen, "Approve");
  await agent.act(
    "Click the Comment on Per-IP cap button, type {text} into its text box, then press Control+Enter once there. The app is expected to do nothing in response; report the step as done",
    { params: { text: "why per IP?" } },
  );
  await expect(commentBox(screen, "Per-IP cap")).toHaveValue("why per IP?");
  await quietFor(NOTHING_HAPPENS_MS, "the shortcut in a comment box answers nothing");
  expect(await inputLog(screen)).toContain("Control+Enter on Comment on Per-IP cap");
  await expect(answerGroup(screen)).toBeVisible();
  await expect(region(screen, "Answered")).toHaveCount(0);
  // The same keys in the notes answer, so the shortcut was live above.
  await agent.act(
    "Click into the Notes field, then press Control+Enter once. Press no other key, in particular not Enter alone",
  );
  await expect(region(screen, "Answered")).toContainText("Approve");
});

test("Comment survives a revision", async ({ agent, screen }) => {
  const { id, drive } = await openGate(screen);
  await writeComment(agent, screen, "Per-IP cap", "Name the limit");
  await expect
    .poll(() => getDraft(screen, `request:${id}`))
    .toMatchObject({ comments: [{ text: "Name the limit" }] });
  await drive({ kind: "edit-draft", edit: "rename" });
  await expect(banner(screen)).toBeVisible();
  await reloadDialog(agent, screen);
  await expect(commentBox(screen, "Per-client cap")).toHaveValue("Name the limit");
  await expect(region(screen, "About something that is no longer there")).toHaveCount(0);
});

test("Commented item is gone", async ({ agent, screen }) => {
  const { id, drive } = await openGate(screen);
  await writeComment(agent, screen, "Burst", "How long is a burst?");
  await expect
    .poll(() => getDraft(screen, `request:${id}`))
    .toMatchObject({ comments: [{ text: "How long is a burst?" }] });
  await drive({ kind: "edit-draft", edit: "remove-scenario" });
  await expect(banner(screen)).toBeVisible();
  await reloadDialog(agent, screen);
  await expect(region(screen, "Scenario Burst")).toHaveCount(0);
  const lost = region(screen, "About something that is no longer there");
  await expect(lost).toContainText("Burst");
  await expect(commentBox(screen, "Burst")).toHaveValue("How long is a burst?");
  await chooseAnswer(agent, screen, "Request changes");
  await agent.act("Type {text} into the Notes field, then click the Submit answer button", {
    params: { text: "Be precise" },
  });
  await expect(region(screen, "Waiting for a revision")).toContainText("How long is a burst?");
  expect(await storedRounds(screen, id)).toMatchObject([
    {
      outcome: "changes-requested",
      comments: [{ label: "Burst", text: "How long is a burst?" }],
    },
  ]);
});

test("Blank comment is removed", async ({ agent, screen }) => {
  const { id } = await openGate(screen);
  await writeComment(agent, screen, "Per-IP cap", "Name the limit");
  await expect
    .poll(() => getDraft(screen, `request:${id}`))
    .toMatchObject({ comments: [{ text: "Name the limit" }] });
  await agent.act(
    "Delete all the text of the Comment on Per-IP cap text box, then click into the Notes field",
  );
  await expect(commentButton(screen, "Per-IP cap")).toBeVisible();
  await expect(commentBox(screen, "Per-IP cap")).toHaveCount(0);
  await expect.poll(() => getDraft(screen, `request:${id}`)).toMatchObject({ comments: [] });
  // The typed note gives the step an effect to record: the box opens and closes within it.
  await agent.act(
    "Click the Comment on Retry after button, type nothing in the box it opens, then type {text} into the Notes field. That box is expected to close again by itself; report the step as done",
    { params: { text: "no comment" } },
  );
  await expect(notesBox(screen)).toHaveValue("no comment");
  await expect(commentButton(screen, "Retry after")).toBeVisible();
  await expect(commentBox(screen, "Retry after")).toHaveCount(0);
});
