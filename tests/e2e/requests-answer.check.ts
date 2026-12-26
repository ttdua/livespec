import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect, type Agent } from "e2e";
import { openPage } from "../../e2e/pending.ts";
import { fixPlatform } from "../../e2e/platform.ts";
import { getDraft, saveDraft } from "./support/dialogs-seed.ts";
import { inputLog, logInput } from "./support/input-log.ts";
import { holdRoute } from "./support/hold-route.ts";
import { openAnswered } from "./support/loaded-screen.ts";
import { quietFor } from "./support/quiet-window.ts";
import {
  answerGroup,
  banner,
  discussionList,
  messageBox,
  notesBox,
  openRequest,
  radio,
  region,
  requirementChip,
  submitButton,
} from "./support/requests-dialog.ts";
import {
  driveRequest,
  seedRequest,
  storedRounds,
  type SeededRequest,
} from "./support/requests-seed.ts";
import { ensureApp } from "./support/remote-bridge.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import {
  dialogList,
  failAll,
  failNext,
  gateRequests,
  topDialog,
} from "./support/timelines-dialog.ts";
import { remoteNames, trackRemote } from "./support/tracking.ts";
import type { RequestScenario } from "../../apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts";

/** Longer than the 500 ms save delay of a draft, and than a submit takes to show its result. */
const NOTHING_HAPPENS_MS = 1500;
/** Over the 64 KiB draft limit. */
const OVERSIZED_NOTES = 70_000;
/** One over the limit of a message. */
const MESSAGE_TOO_LONG = 20_001;

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const requestId = ({ ids }: SeededRequest): string => ids["request"] ?? "";

const dialogs = (screen: WebScreen) => screen.getByRole("dialog");

const storedDraft = (screen: WebScreen, id: string): Promise<unknown> =>
  getDraft(screen, `request:${id}`);

async function open(screen: WebScreen, scenario: RequestScenario = "question") {
  const seeded = await seedRequest(screen, scenario);
  const id = requestId(seeded);
  await openRequest(screen, id);
  return { id, projectId: seeded.projectId };
}

async function choose(agent: Agent, screen: WebScreen, option: string): Promise<void> {
  await agent.act("Select the {option} radio button only; do not click any button", {
    params: { option },
  });
  await expect(radio(screen, option)).toBeChecked();
}

async function typeNotes(agent: Agent, screen: WebScreen, text: string): Promise<void> {
  await agent.act("Type {text} into the Notes field", { params: { text } });
  await expect(notesBox(screen)).toHaveValue(text);
}

async function submit(agent: Agent, screen: WebScreen): Promise<void> {
  await agent.act("Click the Submit answer button");
  await expect(region(screen, "Answered")).toBeVisible();
}

async function closeTop(agent: Agent, screen: WebScreen, left: number): Promise<void> {
  await agent.act("Click the Close button of the topmost dialog exactly once");
  await expect(dialogs(screen)).toHaveCount(left);
}

const refusal = (screen: WebScreen, text: string) =>
  topDialog(screen).getByRole("alert").filter({ hasText: text });

test("Content changed at submit", async ({ agent, context, screen }) => {
  const held = await gateRequests(context, "watchItems");
  const { id, projectId } = await open(screen);
  await held.reached;
  await choose(agent, screen, "X-Real-IP");
  await driveRequest(screen, { projectId, requestId: id, step: { kind: "edit-requirement" } });
  await expect(banner(screen)).toHaveCount(0);
  await agent.act("Click the Submit answer button");
  await expect(
    refusal(screen, "The content changed since you read it. Reload to see it."),
  ).toBeVisible();
  await expect(answerGroup(screen)).toBeVisible();
  await expect(radio(screen, "X-Real-IP")).toBeChecked();
  held.release();
  await expect(banner(screen)).toBeVisible();
  await expect(requirementChip(screen)).toContainText("changed");
});

test("Chosen option removed before the submit", async ({ agent, context, screen }) => {
  const held = await gateRequests(context, "watchItems");
  const { id, projectId } = await open(screen);
  await held.reached;
  await choose(agent, screen, "X-Real-IP");
  await typeNotes(agent, screen, "behind Nginx");
  const step = { kind: "remove-option", optionId: "x-real-ip" } as const;
  await driveRequest(screen, { projectId, requestId: id, step });
  await expect(banner(screen)).toHaveCount(0);
  await agent.act("Click the Submit answer button");
  await expect(
    refusal(screen, "This answer is no longer offered. Reload to see the new options."),
  ).toBeVisible();
  await expect(answerGroup(screen)).toBeVisible();
  await expect(notesBox(screen)).toHaveValue("behind Nginx");
  await expect(region(screen, "Answered")).toHaveCount(0);
  held.release();
  await expect(banner(screen)).toBeVisible();
});

test("Failed submit keeps the input", async ({ agent, context, screen }) => {
  await open(screen);
  await choose(agent, screen, "X-Real-IP");
  await typeNotes(agent, screen, "behind Nginx");
  await failNext(context, "answerRequest");
  await agent.act("Click the Submit answer button");
  await expect(refusal(screen, "Your answer was not sent. Try again.")).toBeVisible();
  await expect(radio(screen, "X-Real-IP")).toBeChecked();
  await expect(notesBox(screen)).toHaveValue("behind Nginx");
  await expect(region(screen, "Answered")).toHaveCount(0);
});

test("Second submit while sending is ignored", async ({ agent, context, screen }) => {
  await fixPlatform(context);
  await logInput(context);
  await open(screen);
  await choose(agent, screen, "X-Real-IP");
  const tracker = await trackRemote(context);
  const held = await holdRoute(context, "answerRequest");
  await agent.act(
    "Type {text} into the Notes field, then press Control+Enter twice there with the key press action. The app is expected to show no result yet; press no other key and click no button",
    { params: { text: "pressed twice" } },
  );
  await held.reached;
  await expect(notesBox(screen)).toHaveValue("pressed twice");
  await expect(submitButton(screen)).toHaveAttribute("aria-disabled", "true");
  await quietFor(NOTHING_HAPPENS_MS, "the second submit sends nothing");
  const enters = (await inputLog(screen)).filter((line) => line.includes("Enter"));
  expect(enters).toEqual(["Control+Enter on Notes", "Control+Enter on Notes"]);
  expect(remoteNames(tracker).filter((name) => name === "answerRequest")).toHaveLength(1);
  held.release();
  await expect(region(screen, "Answered")).toContainText("X-Real-IP");
  expect(remoteNames(tracker).filter((name) => name === "answerRequest")).toHaveLength(1);
});

test("Failed answer is forgotten at the next submit", async ({ agent, context, screen }) => {
  await open(screen);
  await choose(agent, screen, "X-Real-IP");
  await failNext(context, "answerRequest");
  await agent.act("Click the Submit answer button");
  const notSent = refusal(screen, "Your answer was not sent. Try again.");
  await expect(notSent).toBeVisible();
  await agent.act(
    "Select the Write my own answer radio button, leave its text empty, then click Submit answer",
  );
  await expect(refusal(screen, "Write your answer.")).toBeVisible();
  await expect(notSent).toHaveCount(0);
});

test("Shortcut in the message box", async ({ agent, context, screen }) => {
  await fixPlatform(context);
  await logInput(context);
  await open(screen);
  await choose(agent, screen, "X-Real-IP");
  await agent.act(
    "Type {text} in the Message to the agent box, then press Control+Enter once. The app is expected to do nothing in response; report the step as done",
    { params: { text: "why not the socket address?" } },
  );
  await expect(messageBox(screen)).toHaveValue("why not the socket address?");
  await quietFor(NOTHING_HAPPENS_MS, "the shortcut in the message box answers nothing");
  expect(await inputLog(screen)).toContain("Control+Enter on Message to the agent");
  await expect(answerGroup(screen)).toBeVisible();
  await expect(region(screen, "Answered")).toHaveCount(0);
  // The same keys in the notes answer, so the shortcut was live above.
  await agent.act(
    "Click into the Notes field, then press Control+Enter once. Press no other key, in particular not Enter alone",
  );
  await expect(region(screen, "Answered")).toContainText("X-Real-IP");
  const enters = (await inputLog(screen)).filter((line) => line.includes("Enter"));
  expect(enters).toEqual(["Control+Enter on Message to the agent", "Control+Enter on Notes"]);
});

test("Blank message is refused", async ({ agent, context, screen }) => {
  await open(screen);
  const tracker = await trackRemote(context);
  await agent.act("Type {text} in the Message to the agent box, then click Send message", {
    params: { text: "   " },
  });
  await expect(refusal(screen, "Write a message first.")).toBeVisible();
  await expect(messageBox(screen)).toHaveValue("   ");
  await quietFor(NOTHING_HAPPENS_MS, "a blank message is not sent");
  expect(remoteNames(tracker)).not.toContain("sendDiscussion");
  await expect(discussionList(screen)).toHaveCount(0);
});

test("Too long message is refused", async ({ agent, context, screen }) => {
  await open(screen);
  const tracker = await trackRemote(context);
  const message = "x".repeat(MESSAGE_TOO_LONG);
  await messageBox(screen).fill(message);
  await agent.act("Click the Send message button");
  await expect(refusal(screen, "The message is too long.")).toBeVisible();
  await expect(messageBox(screen)).toHaveValue(message);
  await quietFor(NOTHING_HAPPENS_MS, "a too long message is not sent");
  expect(remoteNames(tracker)).not.toContain("sendDiscussion");
  await expect(discussionList(screen)).toHaveCount(0);
});

test("Request changes without notes", async ({ agent, context, screen }) => {
  await open(screen, "gate");
  await choose(agent, screen, "Request changes");
  const tracker = await trackRemote(context);
  await agent.act("Click the Submit answer button");
  await expect(refusal(screen, "Say what should change.")).toBeVisible();
  await quietFor(NOTHING_HAPPENS_MS, "changes without notes are not sent");
  expect(remoteNames(tracker)).not.toContain("answerRequest");
  await expect(answerGroup(screen)).toBeVisible();
  await expect(region(screen, "Waiting for a revision")).toHaveCount(0);
});

test("Failed message is forgotten at the next submit", async ({ agent, context, screen }) => {
  await open(screen);
  await failNext(context, "sendDiscussion");
  await agent.act("Type {text} in the Message to the agent box, then click Send message", {
    params: { text: "why this header?" },
  });
  const notSent = refusal(screen, "Your message was not sent. Try again.");
  await expect(notSent).toBeVisible();
  await agent.act("Delete all the text of the Message to the agent box, then click Send message");
  await expect(refusal(screen, "Write a message first.")).toBeVisible();
  await agent.act("Type {text} in the Message to the agent box", { params: { text: "again" } });
  await expect(messageBox(screen)).toHaveValue("again");
  await expect(refusal(screen, "Write a message first.")).toHaveCount(0);
  await expect(notSent).toHaveCount(0);
});

test("Draft comments are sent with the answer", async ({ agent, screen }) => {
  const id = requestId(await seedRequest(screen, "gate"));
  const comments = [
    { target: "scenario:cap", text: "too wide" },
    { target: "file:a.ts", text: "why here?" },
  ];
  await ensureApp(screen);
  await saveDraft(screen, `request:${id}`, {
    choice: "changes",
    ownAnswer: "",
    notes: "Split the scenario",
    comments,
  });
  await openRequest(screen, id);
  await expect(radio(screen, "Request changes")).toBeChecked();
  await agent.act("Click the Submit answer button");
  await expect(region(screen, "Waiting for a revision")).toContainText("Split the scenario");
  expect(await storedRounds(screen, id)).toMatchObject([
    { outcome: "changes-requested", notes: "Split the scenario", comments },
  ]);
});

test("Submitted draft stays gone", async ({ agent, context, screen }) => {
  const { id } = await open(screen);
  await choose(agent, screen, "X-Real-IP");
  await expect.poll(() => storedDraft(screen, id)).toMatchObject({ choice: "option:x-real-ip" });
  const held = await gateRequests(context, "saveDraft");
  await typeNotes(agent, screen, "behind Nginx");
  await held.reached;
  // The save of the notes is still on its way when the answer is accepted.
  await agent.act("Click the Submit answer button");
  await expect(region(screen, "Answered")).toContainText("behind Nginx");
  held.release();
  await quietFor(NOTHING_HAPPENS_MS, "no delayed save brings the draft back");
  expect(await storedDraft(screen, id)).toBeNull();
});

test("Draft cannot be read", async ({ agent, context, screen }) => {
  const { id } = await open(screen);
  await typeNotes(agent, screen, "stored note");
  await expect.poll(() => storedDraft(screen, id)).toMatchObject({ notes: "stored note" });
  await failAll(context, "getDraft");
  await openPage(screen, `/?d=request:${id}`);
  await expect(answerGroup(screen)).toBeVisible();
  await expect(notesBox(screen)).toHaveValue("");
  await expect(topDialog(screen).getByRole("radio", { checked: true })).toHaveCount(0);
  await choose(agent, screen, "X-Real-IP");
  await submit(agent, screen);
});

test("Form waits for the draft", async ({ agent, context, screen }) => {
  const { id } = await open(screen);
  await typeNotes(agent, screen, "stored note");
  await expect.poll(() => storedDraft(screen, id)).toMatchObject({ notes: "stored note" });
  const held = await gateRequests(context, "getDraft");
  await openAnswered(context, screen, `/?d=request:${id}`, ["getRequest", "getDiscussion"]);
  await held.reached;
  await quietFor(NOTHING_HAPPENS_MS, "no form is shown before the draft has arrived");
  await expect(topDialog(screen)).toContainText("Loading…");
  await expect(answerGroup(screen)).toHaveCount(0);
  await expect(notesBox(screen)).toHaveCount(0);
  held.release();
  await expect(notesBox(screen)).toHaveValue("stored note");
});

test("Notes too large to save", async ({ screen }) => {
  await open(screen);
  const notes = "x".repeat(OVERSIZED_NOTES);
  await notesBox(screen).fill(notes);
  await expect(
    topDialog(screen).getByRole("status").filter({ hasText: "The draft is not saved" }),
  ).toBeVisible();
  await expect(notesBox(screen)).toHaveValue(notes);
});

test("Two requests keep their own input", async ({ agent, screen }) => {
  const first = requestId(await seedRequest(screen, "question"));
  const second = requestId(await seedRequest(screen, "needs-notes"));
  await openPage(screen, `/?d=request:${first}&d=request:${second}`);
  await expect(dialogs(screen)).toHaveCount(2);
  await expect(radio(screen, "Skip the check")).toBeVisible();
  await typeNotes(agent, screen, "for the second");
  await expect.poll(() => storedDraft(screen, second)).toMatchObject({ notes: "for the second" });
  await closeTop(agent, screen, 1);
  await expect(radio(screen, "X-Real-IP")).toBeVisible();
  await expect(notesBox(screen)).toHaveValue("");
  await typeNotes(agent, screen, "for the first");
  await expect.poll(() => storedDraft(screen, first)).toMatchObject({ notes: "for the first" });
  expect(await storedDraft(screen, second)).toMatchObject({ notes: "for the second" });
  await openPage(screen, `/?d=request:${first}&d=request:${second}`);
  await expect(notesBox(screen)).toHaveValue("for the second");
  await closeTop(agent, screen, 1);
  await expect(notesBox(screen)).toHaveValue("for the first");
});

/** Opens the question, its change from it, and the same question again from the timeline. */
async function openTwice(agent: Agent, screen: WebScreen): Promise<string> {
  const { id } = await open(screen);
  await typeNotes(agent, screen, "from the first");
  await expect.poll(() => storedDraft(screen, id)).toMatchObject({ notes: "from the first" });
  await agent.act("Click the per-ip-cap change chip in the header of the request");
  await expect(dialogs(screen)).toHaveCount(2);
  await expect(dialogList(screen, "Timeline")).toContainText("Which header is trusted?");
  await agent.act("Click the Which header is trusted? chip in the timeline");
  await expect(dialogs(screen)).toHaveCount(3);
  await expect(notesBox(screen)).toHaveValue("from the first");
  return id;
}

test("Same request twice in the stack", async ({ agent, screen }) => {
  await openTwice(agent, screen);
  await choose(agent, screen, "X-Real-IP");
  await submit(agent, screen);
  await closeTop(agent, screen, 2);
  await closeTop(agent, screen, 1);
  await expect(region(screen, "Answered")).toContainText("X-Real-IP");
  await expect(region(screen, "Answered")).toContainText("from the first");
  await expect(answerGroup(screen)).toHaveCount(0);
});

test("Same request twice in the stack: the last edit wins", async ({ agent, screen }) => {
  const id = await openTwice(agent, screen);
  await agent.act("Replace the text of the Notes field with {text}", {
    params: { text: "from the top" },
  });
  await expect.poll(() => storedDraft(screen, id)).toMatchObject({ notes: "from the top" });
  await closeTop(agent, screen, 2);
  await closeTop(agent, screen, 1);
  await expect(notesBox(screen)).toHaveValue("from the top");
  await choose(agent, screen, "X-Real-IP");
  await expect(submitButton(screen)).toBeEnabled();
  await submit(agent, screen);
  await expect(region(screen, "Answered")).toContainText("from the top");
});
