import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createFixtureAttention } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-attention.ts";

test("set counts only the given project", async () => {
  const { source, set } = createFixtureAttention();
  const p = idOf("project", "p1");
  set(p, 2);
  expect(await source.waitingCount(p)).toBe(2);
  expect(await source.waitingCount(idOf("project", "p2"))).toBe(0);
});
