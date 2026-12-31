import { describe, expect, test } from "bun:test";
import {
  answerAdditions,
  approvalHint,
  submitBlock,
  type ShownContent,
} from "../../../apps/web/src/lib/features/requests/domain.ts";

const LOADING = "Loading the content…";
const FAILED = "The content could not be read.";

const shown = (over: Partial<Extract<ShownContent, { state: "shown" }>> = {}): ShownContent => ({
  state: "shown",
  contentVersion: "2|",
  ...over,
});

const gate = (content: ShownContent | undefined, choice: string | null = "option:approve") =>
  submitBlock(content, { hasMain: true, contentVersion: "2|", choice });

describe("submit of a kind with a main view", () => {
  test("Content not shown yet", () => {
    expect(gate(undefined)).toBe(LOADING);
    expect(gate({ state: "loading" })).toBe(LOADING);
    expect(gate({ state: "failed" })).toBe(FAILED);
    expect(gate(shown())).toBeUndefined();
  });

  test("View shows an older version", () => {
    expect(gate(shown({ contentVersion: "1|" }))).toBe(LOADING);
  });

  test("what the view blocks an approval with blocks nothing else", () => {
    const content = shown({ approval: { blocked: "These changes depend on each other." } });

    expect(gate(content)).toBe("These changes depend on each other.");
    expect(gate(content, "changes")).toBeUndefined();
    expect(gate(content, null)).toBeUndefined();
  });
});

describe("submit of a kind without a main view", () => {
  test("is never blocked, whatever was reported, a question included", () => {
    for (const content of [
      undefined,
      { state: "failed" } as const,
      shown({ contentVersion: "1|" }),
    ]) {
      expect(
        submitBlock(content, { hasMain: false, contentVersion: "2|", choice: "option:a" }),
      ).toBeUndefined();
    }
  });
});

describe("what a view adds to an answer", () => {
  const own = [{ target: "a", text: "mine" }];
  const changes = [{ target: "proposed/b", label: "b", text: "renamed" }];
  const content = shown({
    approval: { proposal: "[]", hint: "They stay on this review." },
    changesComments: changes,
  });

  test("an approval takes the proposal and the user's comments", () => {
    expect(answerAdditions(content, "option:approve", own)).toEqual({
      proposal: "[]",
      comments: own,
    });
    expect(approvalHint(content, "option:approve")).toBe("They stay on this review.");
  });

  test("Request changes takes the comments of the view after the user's", () => {
    expect(answerAdditions(content, "changes", own)).toEqual({
      proposal: "",
      comments: [...own, ...changes],
    });
    expect(approvalHint(content, "changes")).toBeUndefined();
  });

  test("a blank comment is never sent", () => {
    const blank = { target: "c", text: " " };
    const view = shown({ changesComments: [blank] });

    expect(answerAdditions(view, "changes", [...own, blank]).comments).toEqual(own);
  });

  test("content that is not shown adds nothing", () => {
    expect(answerAdditions(undefined, "changes", own)).toEqual({ proposal: "", comments: own });
    expect(approvalHint({ state: "loading" }, "option:approve")).toBeUndefined();
  });
});
