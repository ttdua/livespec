import { expect, test } from "bun:test";
import {
  itemVersion,
  withPanelVersion,
} from "../../../apps/web/src/lib/features/dialogs/domain.ts";

test("only the item's part tells whether the item changed", () => {
  expect(itemVersion(withPanelVersion("e.1", 2))).toBe("e.1");
  expect(withPanelVersion("e.1", 2)).not.toBe(withPanelVersion("e.1", 3));
});

test("a version without a panel part, a missing item and an unknown version stay as they are", () => {
  expect(["e.1", null, undefined].map((v) => itemVersion(v))).toEqual(["e.1", null, undefined]);
});
