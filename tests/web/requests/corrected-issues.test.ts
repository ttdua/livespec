import { describe, expect, test } from "bun:test";
import {
  correctedIssues,
  type AnswerMode,
} from "../../../apps/web/src/lib/features/requests/domain.ts";
import { answerFailures } from "../../../apps/web/src/lib/features/requests/schemas/answer.schema.ts";
import { messageFailures } from "../../../apps/web/src/lib/features/requests/schemas/discussion.schema.ts";

const id = "01a2af60-5dba-76eb-bbac-43bdc0faf275";
const mode: Extract<AnswerMode, { kind: "form" }> = {
  kind: "form",
  options: [{ id: "a", label: "A", consequence: "a", recommended: false, requiresNotes: true }],
  ownAnswer: true,
  requestChanges: false,
  later: false,
};
const answer = (choice: string, notes = "", ownAnswer = "") => ({
  id,
  choice,
  notes,
  ownAnswer,
  contentVersion: "v",
});

describe("the preflight failures of a submit", () => {
  test("are the messages of what is missing", () => {
    expect(answerFailures(mode, answer(""))).toEqual(["Choose an answer."]);
    expect(answerFailures(mode, answer("own"))).toEqual(["Write your answer."]);
    expect(answerFailures(mode, answer("option:a"))).toEqual(["This answer needs notes."]);
    expect(answerFailures(mode, answer("option:a", "why"))).toEqual([]);
    expect(messageFailures({ id, text: " " })).toEqual(["Write a message first."]);
    expect(messageFailures({ id, text: "hi" })).toEqual([]);
  });
});

describe("correctedIssues", () => {
  const submitted = ["Choose an answer."];

  test("holds a submitted failure once it no longer fails", () => {
    expect([...correctedIssues(new Set(), submitted, submitted)]).toEqual([]);
    expect([...correctedIssues(new Set(), submitted, [])]).toEqual(submitted);
  });

  test("never takes a failure back, so an issue does not return without a submit", () => {
    const corrected = correctedIssues(new Set(), submitted, []);
    expect([...correctedIssues(corrected, submitted, submitted)]).toEqual(submitted);
  });

  test("ignores what was not submitted: a new failure and a server refusal stay as they are", () => {
    expect([...correctedIssues(new Set(), [], ["Write your answer."])]).toEqual([]);
    expect([...correctedIssues(new Set(), [], [])]).toEqual([]);
  });
});
