import { expect, test } from "bun:test";
import { actionButtons } from "../../../apps/web/src/lib/features/timelines/domain.ts";

test("the buttons of a change, in the order offered", () => {
  const buttons = actionButtons("change", ["pause", "interrupt", "new-session"]);
  expect(buttons.map((b) => b.label)).toEqual(["Pause", "Interrupt", "New session"]);
  expect(buttons.map((b) => b.question !== undefined)).toEqual([false, false, true]);
});

test("Pause and Resume share one place, so the focus survives the change", () => {
  const slot = (action: "pause" | "resume") => actionButtons("change", [action])[0]?.slot;
  expect(slot("pause")).toBe(slot("resume"));
});

test("a new session of a paused change starts after Resume", () => {
  const question = (actions: Parameters<typeof actionButtons>[1]) =>
    actionButtons("change", actions).find((b) => b.id === "new-session")?.question;
  expect(question(["resume", "new-session"])).toContain("starts after Resume");
  expect(question(["pause", "new-session"])).not.toContain("Resume");
});

test("a Shaping opens its next session without a question", () => {
  expect(actionButtons("shaping", ["new-session"])).toEqual([
    { id: "new-session", slot: "new-session", label: "New session" },
  ]);
});
