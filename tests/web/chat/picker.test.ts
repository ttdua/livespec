import { expect, test } from "bun:test";
import { pickerReducer } from "../../../apps/web/src/lib/features/chat/domain/picker.ts";

const open = { open: true, index: 0, count: 3 };

test("Enter with the picker open chooses", () => {
  expect(pickerReducer(open, "Enter").action).toBe("choose");
  expect(pickerReducer(open, "Tab").action).toBe("choose");
});

test("Escape closes the picker only", () => {
  expect(pickerReducer(open, "Escape")).toEqual({
    state: { open: false, index: 0, count: 3 },
    action: "close",
  });
});

test("arrows wrap", () => {
  expect(pickerReducer(open, "ArrowUp").state.index).toBe(2);
  expect(pickerReducer({ ...open, index: 2 }, "ArrowDown").state.index).toBe(0);
});

test("a closed picker ignores keys", () => {
  const closed = { open: false, index: 0, count: 3 };
  for (const key of ["Enter", "Tab", "Escape", "ArrowUp", "ArrowDown"] as const) {
    expect(pickerReducer(closed, key)).toEqual({ state: closed });
  }
});

test("an empty list chooses nothing", () => {
  expect(pickerReducer({ open: true, index: 0, count: 0 }, "Enter").action).toBeUndefined();
});
