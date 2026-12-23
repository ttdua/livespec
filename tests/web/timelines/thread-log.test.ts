import { expect, test } from "bun:test";
import {
  withNewestMessages,
  withOlderMessages,
  type ThreadPage,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";

const page = (ids: readonly number[], next?: string): ThreadPage => ({
  messages: ids.map((n) => ({
    id: `m${n}`,
    author: "you",
    text: `message ${n}`,
    at: "2026-12-20T10:00:00.000Z",
  })),
  ...(next === undefined ? {} : { next }),
});

test("older messages go before the loaded ones and move the cursor", () => {
  const log = withOlderMessages(page([3, 4], "before-3"), page([1, 2]), "before-3");
  expect(log).toEqual(page([1, 2, 3, 4]));
});

test("new messages keep the older ones and their cursor", () => {
  const log = withOlderMessages(page([5, 6], "before-5"), page([3, 4], "before-3"), "before-5");
  expect(withNewestMessages(log, page([6, 7], "before-6"))).toEqual(
    page([3, 4, 5, 6, 7], "before-3"),
  );
});

test("a newest page that does not reach the loaded ones replaces them", () => {
  const newest = page([8, 9], "before-8");
  expect(withNewestMessages(page([3, 4], "before-3"), newest)).toEqual(newest);
});

test("a page that is the whole thread replaces it, also when a message left the thread", () => {
  expect(withNewestMessages(page([1, 2, 3]), page([2, 3]))).toEqual(page([2, 3]));
  expect(withNewestMessages(page([1]), page([]))).toEqual(page([]));
  expect(withNewestMessages(undefined, page([1]))).toEqual(page([1]));
});

test("an older page read with a cursor that is gone changes nothing", () => {
  const log = page([8, 9], "before-8");
  expect(withOlderMessages(log, page([1, 2]), "before-3")).toEqual(log);
});
