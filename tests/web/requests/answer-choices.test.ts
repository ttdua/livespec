import { describe, expect, test } from "bun:test";
import {
  answerChoices,
  type AnswerMode,
} from "../../../apps/web/src/lib/features/requests/domain.ts";

const form: Extract<AnswerMode, { kind: "form" }> = {
  kind: "form",
  options: [
    { id: "changes", label: "Keep", consequence: "stays", recommended: true, requiresNotes: false },
    { id: "skip", label: "Skip", consequence: "skipped", recommended: false, requiresNotes: true },
  ],
  ownAnswer: false,
  requestChanges: false,
  later: false,
};

describe("the choices of the answer form", () => {
  test("lists the options in order, encoded so an option id stays an option", () => {
    expect(answerChoices(form).map((c) => [c.value, c.label, c.requiresNotes])).toEqual([
      ["option:changes", "Keep", false],
      ["option:skip", "Skip", true],
    ]);
  });

  test("offers an own answer and Request changes last, only when the mode does", () => {
    const all = answerChoices({ ...form, ownAnswer: true, requestChanges: true });
    expect(all.slice(2).map((c) => [c.value, c.label, c.requiresNotes])).toEqual([
      ["own", "Write my own answer", false],
      ["changes", "Request changes", true],
    ]);
  });
});
