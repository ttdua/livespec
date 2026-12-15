import { expect, test } from "bun:test";
import { orderRows } from "../../../apps/web/src/lib/features/board/domain/order.ts";
import { at, boardRow } from "./support.ts";

test("Waiting rows come first", () => {
  const rows = [
    boardRow("alpha", { updatedAt: at(30).toISOString() }),
    boardRow("beta", { updatedAt: at(20).toISOString(), waiting: true }),
    boardRow("gamma", { updatedAt: at(10).toISOString() }),
  ];
  expect(orderRows(rows).map((r) => r.name)).toEqual(["beta", "gamma", "alpha"]);
});

test("ties fall back to name", () => {
  const t = at(5).toISOString();
  const rows = [
    boardRow("c", { updatedAt: t }),
    boardRow("a", { updatedAt: t }),
    boardRow("b", { updatedAt: t }),
  ];
  expect(orderRows(rows).map((r) => r.name)).toEqual(["a", "b", "c"]);
  expect(orderRows(rows.toReversed()).map((r) => r.name)).toEqual(["a", "b", "c"]);
});
