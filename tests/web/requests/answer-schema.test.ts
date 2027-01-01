import { describe, expect, test } from "bun:test";
import * as v from "valibot";
import {
  answerDraftSchema,
  answerFormSchema,
  answerPreflightSchema,
} from "../../../apps/web/src/lib/features/requests/schemas/answer.schema.ts";
import { discussionFormSchema } from "../../../apps/web/src/lib/features/requests/schemas/discussion.schema.ts";

const mode = {
  kind: "form",
  options: [
    { id: "a", label: "A", consequence: "c", recommended: true, requiresNotes: false },
    { id: "skip", label: "Skip", consequence: "c", recommended: false, requiresNotes: true },
  ],
  ownAnswer: true,
  requestChanges: true,
  later: false,
} as const;

const data = { id: "rq-1", choice: "option:a", ownAnswer: "", notes: "", contentVersion: "1|" };

const issues = (schema: v.GenericSchema, input: unknown) =>
  (v.safeParse(schema, input).issues ?? []).map((i) => [v.getDotPath(i), i.message]);

const preflight = (over: Partial<typeof data>) =>
  issues(answerPreflightSchema(mode), { ...data, ...over });

describe("answer preflight", () => {
  test("a chosen option passes, with and without comments", () => {
    expect(preflight({})).toEqual([]);
    expect(
      issues(answerPreflightSchema(mode), { ...data, comments: [{ target: "t", text: "c" }] }),
    ).toEqual([]);
  });

  test("Submit without a choice", () => {
    expect(preflight({ choice: "" })).toEqual([["choice", "Choose an answer."]]);
    expect(issues(answerPreflightSchema(mode), { id: "rq-1", contentVersion: "1|" })).toEqual([
      ["choice", "Choose an answer."],
    ]);
  });

  test("own answer without text", () => {
    expect(preflight({ choice: "own", ownAnswer: "  " })).toEqual([
      ["ownAnswer", "Write your answer."],
    ]);
  });

  test("Request changes without notes", () => {
    expect(preflight({ choice: "changes" })).toEqual([["notes", "Say what should change."]]);
    expect(preflight({ choice: "changes", notes: "Split it" })).toEqual([]);
  });

  test("Option that needs notes", () => {
    expect(preflight({ choice: "option:skip", notes: " " })).toEqual([
      ["notes", "This answer needs notes."],
    ]);
    expect(preflight({ choice: "option:skip", notes: "why" })).toEqual([]);
  });

  test("a proposal and the labels of comments pass", () => {
    const comments = [
      { target: "t", label: "Burst", text: "c" },
      { target: "u", text: "d" },
    ];
    const sent = { ...data, proposal: "[]", comments };

    expect(v.parse(answerPreflightSchema(mode), sent)).toStrictEqual(sent);
    expect(v.parse(answerFormSchema, data).proposal).toBe("");
  });

  test("a malformed request id is an issue", () => {
    expect(v.is(answerFormSchema, { ...data, id: "a b" })).toBe(false);
  });
});

describe("discussion message", () => {
  const send = (text: string) => issues(discussionFormSchema, { id: "rq-1", text });

  test("Blank message is refused", () => {
    expect(send("   ")).toEqual([["text", "Write a message first."]]);
  });

  test("Too long message is refused", () => {
    expect(send("x".repeat(20_001))).toEqual([["text", "The message is too long."]]);
  });

  test("20000 characters are accepted", () => {
    expect(send("x".repeat(20_000))).toEqual([]);
  });
});

describe("stored draft", () => {
  test("reads a draft and refuses another shape", () => {
    const draft = { choice: null, ownAnswer: "", notes: "n", comments: [] };

    expect(v.parse(answerDraftSchema, draft)).toEqual(draft);
    expect(v.is(answerDraftSchema, { choice: 1 })).toBe(false);
  });
});
