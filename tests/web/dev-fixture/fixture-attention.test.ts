import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createFixtureAttention } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-attention.ts";
import { createFixtureWaiting } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-waiting.ts";

test("set counts only the given project", async () => {
  const { source, set } = createFixtureAttention();
  const p = idOf("project", "p1");
  set(p, 2);
  expect(await source.waitingCount(p)).toBe(2);
  expect(await source.waitingCount(idOf("project", "p2"))).toBe(0);
});

test("without an explicit count the seeded waiting rows count", async () => {
  const waiting = createFixtureWaiting();
  const { source, set } = createFixtureAttention(waiting.source);
  const p = idOf("project", "p1");
  waiting.add(p, { id: idOf("request", "r1"), round: 1, ask: "a", whyNow: "w" });
  expect(await source.waitingCount(p)).toBe(1);
  set(p, 5);
  expect(await source.waitingCount(p)).toBe(5);
});
