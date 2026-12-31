import { describe, expect, test } from "bun:test";
import type { RequestErrorCode } from "@livespec/requests";
import {
  answerRefusal,
  messageRefusal,
  REFUSAL_COPY,
  submittedAnswerRefusal,
  type Choice,
} from "../../../apps/web/src/lib/features/requests/domain.ts";

const option: Choice = { kind: "option", id: "a" };
const refused = (code: RequestErrorCode, choice: Choice = option, message = "domain text") =>
  answerRefusal({ code, message }, choice);

describe("refusal of an answer", () => {
  test("Approval of an incomplete spec", () => {
    expect(refused("gate-conditions-unmet")).toEqual({
      path: undefined,
      message: "The spec cannot be approved as it is. Request changes to have it fixed.",
    });
  });

  test("changed content", () => {
    expect(refused("stale")).toEqual({
      path: "contentVersion",
      message: "The content changed since you read it. Reload to see it.",
    });
  });

  test("Shown name taken before the submit", () => {
    const error = { code: "stale", message: "domain text", details: { reason: "names" } } as const;

    expect(answerRefusal(error, option)).toEqual({
      path: undefined,
      message: "A name was taken in the meantime. Check the new names and submit again.",
    });
  });

  test("removed option", () => {
    expect(refused("unknown-option")).toEqual({
      path: "choice",
      message: "This answer is no longer offered. Reload to see the new options.",
    });
  });

  test("own answer without text", () => {
    expect(refused("invalid-answer", { kind: "own" })).toEqual({
      path: "ownAnswer",
      message: "Write your answer.",
    });
  });

  test("changes without notes", () => {
    expect(refused("invalid-answer", { kind: "changes" })).toEqual({
      path: "notes",
      message: "Say what should change.",
    });
  });

  test("a refused proposal", () => {
    const error = {
      code: "invalid-answer",
      message: "domain text",
      details: { reason: "proposal" },
    } as const;

    expect(answerRefusal(error, option)).toEqual({
      path: undefined,
      message: "Your answer was not sent. Try again.",
    });
  });

  test("option without its notes", () => {
    expect(refused("invalid-answer")).toEqual({
      path: "notes",
      message: "This answer needs notes.",
    });
  });

  test.each([
    ["request-closed", "This request is already closed."],
    ["awaiting-revision", "This request waits for a revision."],
    ["open-findings", "Review findings are still open."],
    ["no-asker", "No agent can revise this request."],
    ["shaping-refused", "domain text"],
    ["not-the-asker", "Your answer was not sent. Try again."],
  ] as const)("%s", (code, message) => {
    expect(refused(code)).toEqual({ path: undefined, message });
  });
});

describe("refusal of a submitted choice", () => {
  const error = { code: "invalid-answer", message: "domain text" } as const;

  test("Submit without a choice", () => {
    const refusal = { path: "choice", message: "Choose an answer." } as const;
    expect(submittedAnswerRefusal(error, "")).toEqual(refusal);
    expect(submittedAnswerRefusal(error, "option:")).toEqual(refusal);
  });

  test("a choice that parses is refused as answerRefusal says", () => {
    expect(submittedAnswerRefusal(error, "changes")).toEqual(
      answerRefusal(error, { kind: "changes" }),
    );
    expect(submittedAnswerRefusal({ ...error, code: "stale" }, "option:a").path).toBe(
      "contentVersion",
    );
  });
});

describe("refusal of a message", () => {
  test.each([
    ["invalid-answer", "text", "Write a message first."],
    ["request-closed", undefined, "This request is already closed."],
    ["stale", undefined, "Your message was not sent. Try again."],
  ] as const)("%s", (code, path, message) => {
    expect(messageRefusal(code)).toEqual({ path, message });
  });
});

describe("copy of a send that failed", () => {
  test("an answer and a message each say that they were not sent", () => {
    expect(REFUSAL_COPY.notSent).toBe("Your answer was not sent. Try again.");
    expect(REFUSAL_COPY.messageNotSent).toBe("Your message was not sent. Try again.");
  });
});
