import { expect, test } from "bun:test";
import {
  withNewestActivity,
  withOlderActivity,
  type ActivityPage,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";

const page = (from: number, to: number, hasOlder = from > 1): ActivityPage => ({
  version: to,
  rows: Array.from({ length: to - from + 1 }, (_, i) => ({
    seq: from + i,
    kind: "message",
    text: `row ${from + i}`,
    at: "2026-12-20T10:00:00.000Z",
  })),
  hasOlder,
});
const span = ({ rows }: { rows: ActivityPage["rows"] }) => [rows[0]?.seq, rows.at(-1)?.seq];

test("Older activity loads on request", () => {
  const first = withNewestActivity(undefined, page(71, 120));
  expect(first.hasOlder).toBe(true);
  const both = withOlderActivity(first, page(21, 70));
  expect(span(both)).toEqual([21, 120]);
  expect(both.rows).toHaveLength(100);
  expect(both.hasOlder).toBe(true);
  expect(withOlderActivity(both, page(1, 20)).hasOlder).toBe(false);
});

test("new rows keep the older pages and what is known about their end", () => {
  const all = withOlderActivity(withNewestActivity(undefined, page(51, 100)), page(1, 50));
  const grown = withNewestActivity(all, page(53, 102));
  expect(span(grown)).toEqual([1, 102]);
  expect(grown.hasOlder).toBe(false);
});

test("Burst larger than a page", () => {
  const all = withOlderActivity(withNewestActivity(undefined, page(51, 100)), page(1, 50));
  const burst = withNewestActivity(all, page(151, 200));
  expect(span(burst)).toEqual([151, 200]);
  expect(burst.hasOlder).toBe(true);
});

test("an older page read before a burst changes nothing", () => {
  const burst = withNewestActivity(undefined, page(151, 200));
  expect(withOlderActivity(burst, page(1, 50))).toEqual(burst);
});

test("a session that gets its first rows", () => {
  const empty = withNewestActivity(undefined, page(1, 0, false));
  expect(empty).toEqual({ rows: [], hasOlder: false });
  expect(withNewestActivity(empty, page(11, 60)).hasOlder).toBe(true);
});
