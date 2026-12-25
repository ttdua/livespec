import { expect, test } from "bun:test";
import type { InputClass } from "@livespec/inputs";
import { heldInputs } from "../../src/domain/hold.ts";

const at = (cls: InputClass, position: number) => ({ class: cls, position });

test("without a wait nothing is held", () => {
  expect(heldInputs(null, [])).toBe(false);
  expect(heldInputs(null, [at("signal", 6)])).toBe(false);
});

test("a wait holds while nothing is queued", () => {
  expect(heldInputs(5, [])).toBe(true);
});

test("a signal or notice stored after the interrupt does not end the wait", () => {
  expect(heldInputs(5, [at("signal", 6), at("notice", 7)])).toBe(true);
});

test("an instruction or answer from before the interrupt does not end the wait", () => {
  expect(heldInputs(5, [at("answer", 4), at("instruction", 5)])).toBe(true);
});

test("an instruction or answer stored after the interrupt ends the wait", () => {
  expect(heldInputs(5, [at("signal", 3), at("instruction", 6)])).toBe(false);
  expect(heldInputs(5, [at("answer", 6)])).toBe(false);
  expect(heldInputs(0, [at("answer", 1)])).toBe(false);
});
