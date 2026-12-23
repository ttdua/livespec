import { expect, test } from "bun:test";
import { lineOf } from "../../../src/domain/tuning/line.ts";
import type { TuningHistoryEntry } from "../../../src/domain/tuning/types.ts";

const base: Omit<TuningHistoryEntry, "line"> = {
  id: "h1",
  parameter: "effort-cuts",
  mode: "standard",
  cause: "tune",
  applied: true,
  from: { lowMax: 0.38, mediumMax: 0.98, highMax: 1.83 },
  to: { lowMax: 0.32, mediumMax: 0.9, highMax: 1.75 },
  at: new Date(0),
  metrics: { reason: "12 points out of band" },
};

test("Line of an applied change", () => {
  expect(lineOf(base)).toBe(
    "decider tune: standard effort-cuts 0.38/0.98/1.83 → 0.32/0.9/1.75 (12 points out of band) · undo",
  );
});

test("Drift line has no undo", () => {
  expect(lineOf({ ...base, cause: "drift", applied: false }).endsWith("· undo")).toBe(false);
});

test("an undo entry has no suffix", () => {
  expect(lineOf({ ...base, cause: "undo" }).endsWith("· undo")).toBe(false);
});
