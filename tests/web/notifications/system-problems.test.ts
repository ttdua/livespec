import { expect, test } from "bun:test";
import {
  InMemorySystemProblems,
  noSystemProblems,
} from "../../../apps/web/src/lib/features/notifications/server/system-problems.ts";
import { p } from "./support.ts";

const problem = {
  projectId: p,
  key: "k",
  title: "t",
  detail: "d",
  target: { kind: "change", id: "c1" },
};

test("delivers raised and cleared until unsubscribed", () => {
  const feed = new InMemorySystemProblems();
  const seen: string[] = [];
  const off = feed.subscribe((e) => seen.push(e.type));
  feed.raise(problem);
  feed.clear(p, "k");
  off();
  feed.raise(problem);
  expect(seen).toEqual(["raised", "cleared"]);
});
test("noSystemProblems.subscribe returns a no-op", () => {
  expect(() => noSystemProblems.subscribe(() => {})()).not.toThrow();
});
