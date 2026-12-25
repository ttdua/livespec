import { expect, test } from "bun:test";
import {
  startRows,
  withoutRow,
  withRow,
} from "../../../apps/web/src/lib/features/settings/domain/form-rows.ts";

const indexes = (list: ReturnType<typeof startRows<string>>) => list.rows.map((row) => row.index);

test("rows start at their stored values", () => {
  expect(startRows(["a", "b"]).rows).toEqual([
    { index: 0, initial: "a", added: false },
    { index: 1, initial: "b", added: false },
  ]);
});

test("a removed row leaves the index of the others alone", () => {
  expect(indexes(withoutRow(startRows(["a", "b", "c"]), 1))).toEqual([0, 2]);
});

test("an added row never takes the index of a removed one", () => {
  const list = withRow(withoutRow(startRows(["a", "b"]), 1), "c");
  expect(indexes(list)).toEqual([0, 2]);
  expect(list.rows.at(-1)).toEqual({ index: 2, initial: "c", added: true });
});
