import { expect, test } from "bun:test";
import {
  formatCost,
  formatMetricCost,
  formatRate,
} from "../../../apps/web/src/lib/features/usage/domain/format.ts";

test("formatCost: priced", () => {
  expect(formatCost({ status: "priced", nanoUsd: 3e9 })).toEqual({ amount: "$3.00" });
});

test("formatCost: partial shows the unpriced count", () => {
  expect(formatCost({ status: "partial", nanoUsd: 2e9, unpricedRecords: 1 })).toEqual({
    amount: "$2.00",
    unpriced: "+ 1 unpriced",
  });
});

test("formatCost: unpriced is never zero", () => {
  expect(formatCost({ status: "unpriced", unpricedRecords: 2 })).toEqual({
    amount: "Unpriced",
    unpriced: "2 records",
  });
});

test("formatCost: four decimals below one cent", () => {
  expect(formatCost({ status: "priced", nanoUsd: 8_300_000 })).toEqual({ amount: "$0.0083" });
});

test("formatCost: a positive cost below $0.0001 reads <$0.0001", () => {
  expect(formatCost({ status: "priced", nanoUsd: 50_000 })).toEqual({ amount: "<$0.0001" });
});

test("formatCost: priced zero is $0.00", () => {
  expect(formatCost({ status: "priced", nanoUsd: 0 })).toEqual({ amount: "$0.00" });
});

test("formatMetricCost: none reads No data", () => {
  expect(formatMetricCost("none")).toEqual({ amount: "No data" });
  expect(formatMetricCost({ status: "priced", nanoUsd: 3e9 })).toEqual({ amount: "$3.00" });
});

test("formatRate", () => {
  expect(formatRate(0.7)).toBe("70%");
  expect(formatRate(undefined)).toBe("No data");
});
