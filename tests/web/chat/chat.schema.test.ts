import { describe, expect, test } from "bun:test";
import * as v from "valibot";
import {
  answerQuestionSchema,
  messagesArgSchema,
  redirectSchema,
  searchArgSchema,
  sendSchema,
} from "../../../apps/web/src/lib/features/chat/schemas/chat.schema.ts";

const send = (over: Record<string, unknown>) =>
  v.safeParse(sendSchema, { projectId: "p1", text: "hi", key: "k1", ...over });

const paths = (r: ReturnType<typeof send>) =>
  r.issues?.map((i) => i.path?.map((p) => p.key).join(".")) ?? [];

describe("send", () => {
  test("a message is accepted", () => {
    expect(send({}).success).toBe(true);
    expect(send({ thread: "change:c1", replyTo: "m1" }).success).toBe(true);
  });

  test("blank text is an issue on text", () => {
    expect(paths(send({ text: "  \n " }))).toEqual(["text"]);
  });

  test("20001 code points is an issue on text, 20000 is not", () => {
    expect(paths(send({ text: "😀".repeat(20001) }))).toEqual(["text"]);
    expect(send({ text: "😀".repeat(20000) }).success).toBe(true);
  });

  test("the key is required", () => {
    expect(paths(send({ key: "" }))).toEqual(["key"]);
    expect(v.safeParse(sendSchema, { projectId: "p1", text: "hi" }).success).toBe(false);
  });

  test("a thread is change:<id> or shaping:<id>", () => {
    expect(send({ thread: "request:r1" }).success).toBe(false);
  });
});

describe("messages", () => {
  const messages = (over: Record<string, unknown>) =>
    v.safeParse(messagesArgSchema, { projectId: "p1", ...over });

  test("both directions and none are accepted", () => {
    expect(messages({}).output).toEqual({ projectId: "p1" });
    expect(messages({ cursor: "c", direction: "older" }).output).toMatchObject({
      direction: "older",
    });
    expect(messages({ cursor: "c", direction: "newer" }).output).toMatchObject({
      direction: "newer",
    });
  });

  test("another direction is refused", () => {
    expect(messages({ direction: "sideways" }).success).toBe(false);
  });
});

describe("redirect", () => {
  const redirect = (target: unknown) =>
    v.safeParse(redirectSchema, { projectId: "p1", messageId: "m1", target });

  test("a new Shaping title is 1 to 120 characters, trimmed", () => {
    expect(redirect({ decision: "shape", title: "" }).success).toBe(false);
    expect(redirect({ decision: "shape", title: "   " }).success).toBe(false);
    expect(redirect({ decision: "shape", title: "x".repeat(121) }).success).toBe(false);
    expect(redirect({ decision: "shape", title: ` ${"x".repeat(120)} ` }).success).toBe(true);
    expect(redirect({ decision: "shape", title: ` ${"x".repeat(121)} ` }).success).toBe(false);
    expect(redirect({ decision: "shape", title: "x".repeat(120) }).success).toBe(true);
  });

  test("the other targets", () => {
    expect(redirect({ decision: "reply" }).success).toBe(true);
    expect(redirect({ decision: "attach", changeId: "c1" }).success).toBe(true);
    expect(redirect({ decision: "shape", shapingId: "s1" }).success).toBe(true);
    expect(redirect({ decision: "attach" }).success).toBe(false);
  });
});

describe("search", () => {
  test("text is at most 200 characters", () => {
    const search = (text: string) => v.safeParse(searchArgSchema, { projectId: "p1", text });
    expect(search("x".repeat(200)).success).toBe(true);
    expect(search("x".repeat(201)).success).toBe(false);
  });
});

describe("answerQuestion", () => {
  const answer = (choice: unknown) =>
    v.safeParse(answerQuestionSchema, { projectId: "p1", questionId: "msg-1", choice }).success;

  test("Pick a change: the choice is an index 0 to 3", () => {
    expect([0, 1, 2, 3].map(answer)).toEqual([true, true, true, true]);
    expect([-1, 4, 1.5, "0", undefined].map(answer)).toEqual([false, false, false, false, false]);
  });
});
