import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { transact } from "@livespec/store";
import type { Shipment } from "../../src/domain/shipment.ts";
import type { ShipmentUnit } from "../../src/server/deps.ts";
import {
  shipmentAbandonedInUnit,
  shipmentMergedInUnit,
  shipmentReturnedInUnit,
} from "../../src/server/in-unit.ts";
import { CHANGE, PROJECT, shipmentIn } from "../testing/builders.ts";
import { GREEN, codeOf, setupShipping, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupShipping();
});
afterEach(() => h.dispose());

const closed = { projectId: PROJECT, changeId: CHANGE };
const FNS = {
  merged: shipmentMergedInUnit,
  abandoned: shipmentAbandonedInUnit,
  returned: shipmentReturnedInUnit,
};

/** Stores `s` and runs one of the functions in its own unit. */
async function run(fn: keyof typeof FNS, s?: Shipment, fail = false) {
  if (s !== undefined) await h.repo().insert(s);
  const { value, events, enqueuedEffects } = await transact(
    h.store.db,
    h.clock,
    async (unit: ShipmentUnit) => {
      const answer = await FNS[fn](h.deps, unit, closed);
      if (fail) throw new Error("rolled back");
      return answer;
    },
  );
  return {
    answer: value,
    events: events.map((e) => ({ type: e.type, payload: e.payload })),
    effects: enqueuedEffects.map((e) => [e.kind, e.idempotencyKey]),
  };
}
const stored = () => h.shipment(CHANGE);
const effects = () =>
  h.store.db.selectFrom("store_effects").select(["kind", "payload"]).orderBy("id").execute();
const CHANGED = [{ type: "shipment.changed", payload: { changeId: CHANGE, version: 2 } }];
const RELEASE = [["shipping.release", `change:${CHANGE}:release`]];
const AFTER_MERGE = [
  ["shipping.close-issues", `change:${CHANGE}:close-issues`],
  ["shipping.clean-up", `change:${CHANGE}:clean-up`],
];

describe("merged", () => {
  test.each(["landing", "unrecorded"] as const)("a %s shipment becomes merged", async (stage) => {
    const r = await run("merged", shipmentIn[stage]());
    expect(await stored()).toEqual({ ...shipmentIn.merged(), version: 2 });
    expect(r).toEqual({ answer: undefined, events: CHANGED, effects: AFTER_MERGE } as never);
    const payload = JSON.stringify({ projectId: PROJECT, changeId: CHANGE });
    expect((await effects()).map((e) => e.payload)).toEqual([payload, payload]);
  });

  test("a change without a shipment has nothing to clean up", async () => {
    expect(await run("merged")).toEqual({ answer: undefined, events: [], effects: [] });
    expect(await stored()).toBeUndefined();
  });

  test.each(["publishing", "open", "merging", "merged", "abandoned"] as const)(
    "a %s shipment is a defect and writes nothing",
    async (stage) => {
      const s = shipmentIn[stage]();
      await expect(run("merged", s)).rejects.toThrow(`merged from ${stage}`);
      expect(await stored()).toEqual(s);
      expect(await effects()).toEqual([]);
    },
  );
});

describe("abandoned", () => {
  test.each(["publishing", "open", "unrecorded"] as const)(
    "a %s shipment becomes abandoned",
    async (stage) => {
      const s = shipmentIn[stage]();
      const r = await run("abandoned", s);
      const pull = s.pull === undefined ? {} : { pull: s.pull };
      expect(await stored()).toEqual({ ...shipmentIn.abandoned(), ...pull, version: 2 } as never);
      expect(r).toEqual({ answer: "done", events: CHANGED, effects: RELEASE } as never);
    },
  );

  test("a change without a shipment is still released", async () => {
    expect(await run("abandoned")).toEqual({ answer: "done", events: [], effects: RELEASE });
    expect(await stored()).toBeUndefined();
  });

  test("a second abandon writes nothing more", async () => {
    await run("abandoned", shipmentIn.open());
    expect(await run("abandoned")).toEqual({ answer: "done", events: [], effects: [] });
    expect((await stored())?.version).toBe(2);
  });
});

describe("returned", () => {
  test.each(["publishing", "open", "unrecorded"] as const)(
    "a %s shipment only gets a new version",
    async (stage) => {
      const s = shipmentIn[stage]();
      expect(await run("returned", s)).toEqual({ answer: "done", events: [], effects: [] });
      expect(await stored()).toEqual({ ...s, version: 2 });
    },
  );

  test("a change without a shipment is returned", async () => {
    expect(await run("returned")).toEqual({ answer: "done", events: [], effects: [] });
  });
});

test.each([
  ["abandoned", "merging"],
  ["abandoned", "landing"],
  ["returned", "merging"],
  ["returned", "landing"],
] as const)("%s is refused while %s, without a write", async (fn, stage) => {
  const s = shipmentIn[stage]();
  expect(await run(fn, s)).toEqual({ answer: "merge-in-progress", events: [], effects: [] });
  expect(await stored()).toEqual(s);
  expect(await effects()).toEqual([]);
});

test.each([
  ["merged", "landing"],
  ["abandoned", "open"],
  ["returned", "open"],
] as const)("%s rolls back with its unit", async (fn, stage) => {
  const s = shipmentIn[stage]();
  await expect(run(fn, s, true)).rejects.toThrow("rolled back");
  expect(await stored()).toEqual(s);
  expect(await effects()).toEqual([]);
});

test("only the shipment of the change is moved", async () => {
  const other = { ...shipmentIn.open(), changeId: idOf("change", "chg-2") };
  await h.repo().insert(other);
  await run("abandoned", shipmentIn.open());
  expect(await h.shipment(other.changeId)).toEqual(other);
});

test("Return while the forge is read", async () => {
  await h.approve(1);
  h.setChecks(GREEN);
  h.shipForge.intercept("getChecks", async (read) => {
    expect(await h.returnTo("build")).toBe("done");
    return read();
  });
  expect(codeOf(await h.merge())).toBe("change-moved");
  expect(h.shipForge.count("squashMerge")).toBe(0);
});

test.each(["abandon", "return"])("Abandon while the forge merges (%s)", async (move) => {
  await h.approve(1);
  h.setChecks(GREEN);
  h.shipForge.intercept("squashMerge", async (send) => {
    const answer = await (move === "abandon" ? h.abandon() : h.returnTo("build"));
    expect(answer).toBe("merge-in-progress");
    return send();
  });
  expect(codeOf(await h.merge())).toBe("ok");
  expect((await h.shipment())?.stage).toBe("merged");
  expect(h.changes.recorded).toHaveLength(1);
});
