import { describe, expect, test } from "bun:test";
import {
  offeredDraft,
  shownDraft,
  type AnswerDraft,
  type AnswerMode,
} from "../../../apps/web/src/lib/features/requests/domain.ts";

const form: Extract<AnswerMode, { kind: "form" }> = {
  kind: "form",
  options: [{ id: "a", label: "A", consequence: "c", recommended: false, requiresNotes: false }],
  ownAnswer: false,
  requestChanges: false,
  later: false,
};

const draft = (choice: string | null): AnswerDraft => ({
  choice,
  ownAnswer: "mine",
  notes: "kept",
  comments: [{ target: "t", text: "c" }],
});

describe("draft against the offered choices", () => {
  test("Option removed by a revision", () => {
    expect(offeredDraft(draft("option:gone"), form)).toEqual(draft(null));
    expect(offeredDraft(draft("option:a"), form)).toEqual(draft("option:a"));
  });

  test("Request changes and an own answer survive only where they are offered", () => {
    expect(offeredDraft(draft("changes"), form).choice).toBeNull();
    expect(offeredDraft(draft("own"), form).choice).toBeNull();
    expect(offeredDraft(draft("changes"), { ...form, requestChanges: true }).choice).toBe(
      "changes",
    );
    expect(offeredDraft(draft("own"), { ...form, ownAnswer: true }).choice).toBe("own");
  });

  test("a request without a form offers nothing and keeps the texts", () => {
    expect(offeredDraft(draft("option:a"), { kind: "awaiting", notes: "n" })).toEqual(draft(null));
  });
});

describe("draft the form shows", () => {
  test("nothing stored is an empty draft", () => {
    expect(shownDraft(undefined, form)).toEqual({
      choice: null,
      ownAnswer: "",
      notes: "",
      comments: [],
    });
  });

  test("a stored draft loses a choice that is not offered, once the content is known", () => {
    expect(shownDraft(draft("option:gone"), form)).toEqual(draft(null));
    expect(shownDraft(draft("option:gone"), undefined)).toEqual(draft("option:gone"));
  });
});
