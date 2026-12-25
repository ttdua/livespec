import { describe, expect, test } from "bun:test";
import { submitsAnswer } from "../../../apps/web/src/lib/features/requests/domain.ts";

const answerForm = { name: "answer" };

describe("submit shortcut", () => {
  test("Submit with the keyboard", () => {
    expect(submitsAnswer({ form: answerForm }, answerForm)).toBe(true);
  });

  test("it submits without focus and with the focus outside any form", () => {
    expect(submitsAnswer(null, answerForm)).toBe(true);
    expect(submitsAnswer({ form: null }, answerForm)).toBe(true);
  });

  test("Shortcut in the message box", () => {
    expect(submitsAnswer({ form: { name: "message" } }, answerForm)).toBe(false);
  });
});
