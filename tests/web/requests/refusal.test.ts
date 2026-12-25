import { describe, expect, test } from "bun:test";
import type { RequestErrorCode } from "@livespec/requests";
import {
  answerRefusal,
  REFUSAL_COPY,
  type Choice,
} from "../../../apps/web/src/lib/features/requests/domain.ts";

const option: Choice = { kind: "option", id: "a" };
const refused = (code: RequestErrorCode, choice: Choice = option, message = "domain text") =>
  answerRefusal({ code, message }, choice);

describe("refusal of an answer", () => {
  test("changed content", () => {
    expect(refused("stale")).toEqual({
      path: "contentVersion",
      message: "The content changed since you read it. Reload to see it.",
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

describe("copy of a send that failed", () => {
  test("an answer and a message each say that they were not sent", () => {
    expect(REFUSAL_COPY.notSent).toBe("Your answer was not sent. Try again.");
    expect(REFUSAL_COPY.messageNotSent).toBe("Your message was not sent. Try again.");
  });
});
