import { expect, test } from "bun:test";
import { focusAfterUpdate } from "../../../apps/web/src/lib/features/timelines/domain.ts";

test("the focus stays where it is unless the focused button vanished", () => {
  expect(focusAfterUpdate({ focused: "none", hasGroup: true })).toBe("keep");
  expect(focusAfterUpdate({ focused: "shown", hasGroup: true })).toBe("keep");
  expect(focusAfterUpdate({ focused: "none", hasGroup: false })).toBe("keep");
});

test("Interrupt vanished: the focus goes to the actions that are left", () => {
  expect(focusAfterUpdate({ focused: "vanished", hasGroup: true })).toBe("group");
});

test("the last action vanished: the focus goes to the heading", () => {
  expect(focusAfterUpdate({ focused: "vanished", hasGroup: false })).toBe("heading");
});
