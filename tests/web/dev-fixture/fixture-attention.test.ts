import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createFixtureAttention } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-attention.ts";

test("set overrides the real count of the given project only", async () => {
  const { decorate, set } = createFixtureAttention();
  const source = decorate({ waitingCount: async () => 1 });
  const p = idOf("project", "p1");
  set(p, 2);
  expect(await source.waitingCount(p)).toBe(2);
  expect(await source.waitingCount(idOf("project", "p2"))).toBe(1);
});
