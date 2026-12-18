import { expect, test } from "bun:test";
import { formatChip } from "@livespec/references";
import { detectTrigger } from "../../../apps/web/src/lib/features/chat/domain/triggers.ts";

test("@ at a word start opens a trigger", () => {
  expect(detectTrigger("see @rq:def", 11)).toEqual({
    char: "@",
    query: "rq:def",
    start: 4,
    end: 11,
  });
  expect(detectTrigger("@", 1)).toEqual({ char: "@", query: "", start: 0, end: 1 });
});

test("# at a word start opens a trigger", () => {
  expect(detectTrigger("fix #12", 7)).toEqual({ char: "#", query: "12", start: 4, end: 7 });
  expect(detectTrigger("line\n#", 6)).toEqual({ char: "#", query: "", start: 5, end: 6 });
});

test("a@b is not a trigger", () => {
  expect(detectTrigger("a@b", 3)).toBeUndefined();
  expect(detectTrigger("mail me a#b", 11)).toBeUndefined();
});

test("Typed number stays text", () => {
  // The trigger exists while typing, but nothing turns `#99` into a chip until a result is chosen.
  expect(detectTrigger("#99 is related", 14)).toBeUndefined();
  expect(detectTrigger("#99 is related", 3)?.query).toBe("99");
});

test("the cursor inside a chip opens nothing", () => {
  const chip = formatChip("a b", { kind: "request", id: "r1", version: 1 });
  expect(detectTrigger(chip, 5)).toBeUndefined();
});

test("no trigger at the end of a chip or in text that follows one", () => {
  const chip = formatChip("a b", { kind: "request", id: "r1", version: 1 });
  expect(detectTrigger(chip, chip.length)).toBeUndefined();
  expect(detectTrigger(chip, 0)).toBeUndefined();
  expect(detectTrigger(`${chip}foo`, chip.length + 3)).toBeUndefined();
});

test("a trigger right after a chip starts at its own @", () => {
  const chip = formatChip("a b", { kind: "request", id: "r1", version: 1 });
  expect(detectTrigger(`${chip}@x`, chip.length + 2)).toEqual({
    char: "@",
    query: "x",
    start: chip.length,
    end: chip.length + 2,
  });
});
