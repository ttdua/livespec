import type { ActionId, TimelineRef } from "./types.ts";

const LABELS: Readonly<Record<ActionId, string>> = {
  pause: "Pause",
  resume: "Resume",
  interrupt: "Interrupt",
  "new-session": "New session",
};

export type ActionButton = Readonly<{
  id: ActionId;
  /** Actions that replace each other share a slot, so their button keeps the focus. */
  slot: string;
  label: string;
  /** Asked before the action runs. */
  question?: string;
}>;

const newSessionQuestion = (isPaused: boolean): string =>
  isPaused
    ? "Start a new main session? A current one is closed, and the new one starts after Resume."
    : "Start a new main session? A current one is closed.";

/** The buttons of the offered actions, in their order. */
export function actionButtons(
  kind: TimelineRef["kind"],
  actions: readonly ActionId[],
): readonly ActionButton[] {
  const isPaused = actions.includes("resume");
  return actions.map((id) => ({
    id,
    slot: id === "resume" ? "pause" : id,
    label: LABELS[id],
    ...(kind === "change" && id === "new-session"
      ? { question: newSessionQuestion(isPaused) }
      : {}),
  }));
}
