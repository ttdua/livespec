import { expect, test } from "bun:test";
import { newlyWaiting } from "../../../apps/web/src/lib/features/notifications/domain.ts";
import { row } from "./support.ts";

test("first rows are fresh and seen", () => {
  const r = newlyWaiting(new Set(), [row("a")]);
  expect(r.fresh).toEqual([row("a")]);
  expect([...r.seen]).toEqual(["a#1"]);
});
test("known rows are not fresh", () => {
  expect(newlyWaiting(new Set(["a#1"]), [row("a"), row("b")]).fresh).toEqual([row("b")]);
});
test("round 2 re-notifies", () => {
  expect(newlyWaiting(new Set(["a#1"]), [row("a", 2)]).fresh).toEqual([row("a", 2)]);
});
test("seen is pruned to rows still waiting", () => {
  expect([...newlyWaiting(new Set(["a#1", "b#1"]), [row("b")]).seen]).toEqual(["b#1"]);
});
