import { describe, expect, test } from "bun:test";
import * as v from "valibot";
import {
  offeredDraft,
  shownDraft,
  withEdits,
  type AnswerDraft,
  type AnswerMode,
} from "../../../apps/web/src/lib/features/requests/domain.ts";
import { isSaveDraft } from "../../../apps/web/src/lib/features/dialogs/schemas/draft.schema.ts";
import { answerDraftSchema } from "../../../apps/web/src/lib/features/requests/schemas/answer.schema.ts";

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
    expect(offeredDraft(draft("option:a"), { kind: "awaiting", notes: "n", comments: [] })).toEqual(
      draft(null),
    );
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

describe("stored draft", () => {
  test("Draft saved before edits existed", () => {
    const before = { choice: "option:a", ownAnswer: "mine", notes: "kept", comments: [] };
    const after = {
      ...before,
      edits: [{ base: "rate-limit" }],
      comments: [{ target: "t", label: "Burst", text: "c" }],
    };

    expect(v.parse(answerDraftSchema, before)).toStrictEqual(before);
    expect(shownDraft(v.parse(answerDraftSchema, before), form).edits).toBeUndefined();
    expect(v.parse(answerDraftSchema, after)).toStrictEqual(after);
  });
});

describe("edits of a draft", () => {
  const saved = (value: AnswerDraft) => isSaveDraft({ key: "request:rq-1", value });

  test("a draft whose edits were dropped can still be saved", () => {
    const edited = withEdits(draft("option:a"), [{ base: "rate-limit" }]);
    const dropped = withEdits(edited, undefined);

    expect(edited.edits).toEqual([{ base: "rate-limit" }]);
    expect(dropped).toStrictEqual(draft("option:a"));
    expect(saved(edited)).toBe(true);
    expect(saved(dropped)).toBe(true);
  });

  test("Option removed by a revision keeps the edits", () => {
    const edited = withEdits(draft("option:gone"), ["edit"]);

    expect(offeredDraft(edited, form)).toEqual({ ...draft(null), edits: ["edit"] });
  });
});
