import { expect, test } from "bun:test";
import {
  mergeActivity,
  prependActivity,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";

const rows = (from: number, to: number, text = "old") =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ seq: from + i, text }));
const seqs = (list: readonly { seq: number }[]) => list.map((r) => r.seq);

test("an overlapping page appends and replaces the rows it holds", () => {
  const merged = mergeActivity(rows(1, 50), rows(50, 52, "new"));
  expect(merged.reset).toBe(false);
  expect(seqs(merged.rows)).toEqual(seqs(rows(1, 52)));
  expect(merged.rows[48]?.text).toBe("old");
  expect(merged.rows[49]?.text).toBe("new");
});

test("Burst larger than a page", () => {
  const newest = rows(151, 200);
  expect(mergeActivity(rows(71, 120), newest)).toEqual({ rows: newest, reset: true });
});

test("a page that only touches the loaded rows also resets", () => {
  // Row 100 may have grown after it was read; without an overlap nobody would see it.
  const newest = rows(101, 150);
  expect(mergeActivity(rows(51, 100), newest)).toEqual({ rows: newest, reset: true });
});

test("an empty session, its first rows, and an empty page", () => {
  expect(mergeActivity([], [])).toEqual({ rows: [], reset: false });
  expect(mergeActivity([], rows(1, 2))).toEqual({ rows: rows(1, 2), reset: false });
  expect(mergeActivity(rows(1, 2), [])).toEqual({ rows: rows(1, 2), reset: false });
});

test("an older page joins only the rows it was read for", () => {
  expect(seqs(prependActivity(rows(71, 120), rows(21, 70)))).toEqual(seqs(rows(21, 120)));
  expect(prependActivity(rows(151, 200), rows(21, 70))).toEqual(rows(151, 200));
  expect(prependActivity(rows(1, 5), [])).toEqual(rows(1, 5));
});
