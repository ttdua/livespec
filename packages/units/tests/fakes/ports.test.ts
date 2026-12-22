import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { CHANGE, PROJECT, changeInfo, unitId, verifyRun } from "../testing/builders.ts";
import {
  FakeChangeFacts,
  FakePlanGates,
  FakePlanLimits,
  FakeUnitRequests,
  FakeUnitWorkspace,
  FakeVerifyRuns,
} from "./ports.ts";

describe("FakeChangeFacts and FakePlanLimits", () => {
  test("unknown change is undefined; limits default to the product values", async () => {
    const facts = new FakeChangeFacts();
    expect(await facts.get(CHANGE)).toBeUndefined();
    facts.set(CHANGE, changeInfo());
    expect((await facts.get(CHANGE))?.name).toBe("add-login");
    expect(await new FakePlanLimits().of(CHANGE)).toEqual({
      fixRounds: 5,
      maxUnits: 8,
      maxCapabilities: 3,
    });
  });
  test("gates approve only what was approved", async () => {
    const gates = new FakePlanGates();
    gates.approve(CHANGE, "plan", 1);
    expect(await gates.approved(CHANGE, "plan", 1)).toBe(true);
    expect(await gates.approved(CHANGE, "plan", 2)).toBe(false);
  });
});

describe("FakeUnitRequests", () => {
  test("a Stuck key and an amendment key are idempotent", async () => {
    const r = new FakeUnitRequests();
    const stuck = {
      projectId: PROJECT,
      changeId: CHANGE,
      unitId: unitId("a"),
      rounds: 5,
      key: "k",
    };
    expect(await r.raiseStuck(stuck)).toBe(await r.raiseStuck(stuck));
    expect(r.stuck).toHaveLength(1);
    const amend = {
      projectId: PROJECT,
      changeId: CHANGE,
      unitName: "a",
      op: "drop" as const,
      reason: "r",
      key: "ak",
    };
    const first = await r.openAmendment(amend);
    const second = await r.openAmendment(amend);
    expect(first).toEqual(second);
    expect(r.amendments).toHaveLength(1);
  });
  test("refusing amendments returns invalid-request", async () => {
    const r = new FakeUnitRequests();
    r.refuseAmendments("no");
    const res = await r.openAmendment({
      projectId: PROJECT,
      changeId: CHANGE,
      unitName: "a",
      op: "drop",
      reason: "r",
      key: "k",
    });
    expect(res.ok).toBe(false);
  });
});

describe("FakeVerifyRuns", () => {
  test("scripted results are consumed in order, the last repeats, calls are logged", async () => {
    const v = new FakeVerifyRuns();
    const target = { kind: "unit", unit: "a" } as const;
    v.script(target, verifyRun("red"), verifyRun("green"));
    const run = () => v.run({ target, command: "t" });
    expect((await run()).outcome).toBe("red");
    expect((await run()).outcome).toBe("green");
    expect((await run()).outcome).toBe("green");
    expect(v.calls).toHaveLength(3);
    expect((await v.run({ target: { kind: "change" }, command: "c" })).outcome).toBe("green");
  });
  test("list returns the scripted base runs", async () => {
    const v = new FakeVerifyRuns();
    expect(await v.list(CHANGE)).toEqual([]);
    const listing = {
      runId: idOf("verify-run", "b1"),
      unit: "a",
      kind: "base" as const,
      command: "t",
      state: "running" as const,
    };
    v.setList(CHANGE, [listing]);
    expect(await v.list(CHANGE)).toEqual([listing]);
  });
});

describe("FakeUnitWorkspace", () => {
  test("scripted state is reported and every call is logged", async () => {
    const w = new FakeUnitWorkspace();
    w.setHead(CHANGE, "a", "h1");
    w.setClean(CHANGE, "a", false);
    w.setCommits(CHANGE, "a", [{ sha: "c1", message: "m", trailers: [], parents: [] }]);
    w.setMerge(CHANGE, "a", { conflict: ["f.ts"] });
    w.setAncestor("h1", true);
    expect(await w.open(CHANGE, "a")).toEqual({ ok: true, value: { head: "h1" } });
    expect(await w.status(CHANGE, "a")).toEqual({ ok: true, value: { clean: false, head: "h1" } });
    expect((await w.commits(CHANGE, "a", "base")).ok).toBe(true);
    expect(await w.merge(CHANGE, "a")).toEqual({ ok: true, value: { conflict: ["f.ts"] } });
    expect(await w.isAncestor(CHANGE, "h1")).toEqual({ ok: true, value: true });
    expect(await w.isAncestor(CHANGE, "zz")).toEqual({ ok: true, value: false });
    await w.remove(CHANGE, "a");
    expect(w.calls).toEqual([
      "open a",
      "status a",
      "commits a base",
      "merge a",
      "isAncestor h1",
      "isAncestor zz",
      "remove a",
    ]);
  });
  test("failWith makes calls fail with workspace-failed", async () => {
    const w = new FakeUnitWorkspace();
    w.failWith("boom");
    const res = await w.open(CHANGE, "a");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("workspace-failed");
  });
});
