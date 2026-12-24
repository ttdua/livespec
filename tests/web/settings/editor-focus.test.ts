import { expect, test } from "bun:test";
import {
  returnFocus,
  selectorAfterRemount,
} from "../../../apps/web/src/lib/features/settings/hooks/editor-focus.ts";

function target(isConnected: boolean) {
  const seen = { focused: 0 };
  return { seen, node: { isConnected, focus: () => void seen.focused++ } };
}

test("focus returns to the control that opened the form", () => {
  const trigger = target(true);
  const heading = target(true);
  returnFocus(trigger.node, heading.node);
  expect([trigger.seen.focused, heading.seen.focused]).toEqual([1, 0]);
});

test("focus goes to the heading when the row of the control is gone", () => {
  const trigger = target(false);
  const heading = target(true);
  returnFocus(trigger.node, heading.node);
  expect([trigger.seen.focused, heading.seen.focused]).toEqual([0, 1]);
});

test("without either target nothing is focused", () => {
  expect(returnFocus(undefined, undefined)).toBeUndefined();
});

test("a remounted form gets the focus back where it was", () => {
  expect(selectorAfterRemount({ inForm: true, name: "command/a", lost: false })).toBe(
    '[name="command/a"]',
  );
  expect(selectorAfterRemount({ inForm: true, name: null, lost: false })).toBe("[type=submit]");
  expect(selectorAfterRemount({ inForm: false, name: null, lost: true })).toBe("[type=submit]");
});

test("focus that left the form stays where it is", () => {
  expect(selectorAfterRemount({ inForm: false, name: "runtime", lost: false })).toBeNull();
});
