import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { ClassificationEdit } from "../../src/domain/edits.ts";
import type { Unit } from "../../src/domain/unit.ts";
import {
  preparePlanApprovalInUnit,
  type PlanApprovalReads,
  type PreparedPlanApproval,
} from "../../src/server/plan-approval.ts";
import type { VerifyRunListing } from "../../src/server/ports.ts";
import { CHANGE, changeInfo, knownSpec, rawUnit, REQ_A } from "../testing/builders.ts";
import { must, setupUnits, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupUnits();
});
afterEach(async () => {
  await h.dispose();
});

const AT = new Date("2026-12-26T00:00:00Z");

const write = async (raw: unknown) =>
  must(await h.service.writePlan(CHANGE, raw, { actor: "agent" }));

const api = (patch: Record<string, unknown> = {}) =>
  rawUnit("api", { difficulty: "medium", verify: "bun test api.test.ts", ...patch });

const inPhase = (checks: readonly string[], patch: Parameters<typeof changeInfo>[0] = {}) =>
  h.setChange(changeInfo({ phase: { id: "plan", kind: "plan", iteration: 1, checks }, ...patch }));

const reads = (): PlanApprovalReads => ({
  change: (id) => h.changeFacts.get(id),
  spec: (id) => h.spec.of(id),
  limits: (id) => h.limits.of(id),
  runs: (id) => h.deps.verify.list(id),
});

/** Prepares the approval and, when asked, applies it, all in one transaction. */
const approve = async (edits: unknown, at?: Date, given: PlanApprovalReads = reads()) => {
  const { value, events } = await h.deps.requests.transact(async (uow) => {
    const prepared = await preparePlanApprovalInUnit(h.deps, uow, given, {
      changeId: CHANGE,
      phaseId: "plan",
      iteration: 1,
      edits,
    });
    if (at !== undefined && "apply" in prepared) await prepared.apply(at);
    return prepared;
  });
  return { prepared: value, events };
};

const refusalOf = (prepared: PreparedPlanApproval) => {
  if (!("refusal" in prepared)) throw new Error("not refused");
  return prepared.refusal;
};

const linesOf = (prepared: PreparedPlanApproval) => {
  if (!("changes" in prepared)) throw new Error(`refused: ${prepared.refusal.code}`);
  return prepared.changes;
};

const stored = async () => ({
  plan: await h.repo().plan(CHANGE),
  units: await h.repo().units(CHANGE),
});

const named = async (name: string): Promise<Unit> =>
  (await stored()).units.find((u) => u.name === name)!;

const editOf = (unit: Unit, patch: Partial<ClassificationEdit> = {}): ClassificationEdit => ({
  unit: unit.id,
  difficulty: unit.classification.difficulty,
  tags: unit.classification.tags,
  buildMode: unit.classification.buildMode,
  ...patch,
});

describe("preparePlanApprovalInUnit", () => {
  test("Edits are stored with the approval", async () => {
    await write([api()]);
    const before = await named("api");
    const edit = editOf(before, { difficulty: "high", buildMode: "subagent" });
    const { prepared, events } = await approve([edit], AT);
    expect(linesOf(prepared)).toEqual(["api: Difficulty: high", "api: Build mode: subagent"]);
    const after = await named("api");
    expect(after.classification).toMatchObject({
      difficulty: "high",
      buildMode: "subagent",
      buildModeBy: "user",
    });
    expect(after).toMatchObject({ digest: before.digest, version: 2 });
    expect((await stored()).plan).toMatchObject({ version: 2, revision: 2, revisedAt: AT });
    expect(events.map((e) => e.type)).toEqual(["units.changed"]);
  });

  test("an edit of another field keeps who proposed the build mode", async () => {
    await write([api()]);
    await approve([editOf(await named("api"), { difficulty: "high" })], AT);
    expect((await named("api")).classification.buildModeBy).toBe("rules");
  });

  test("User edits the build mode", async () => {
    h.advisor.set({ buildMode: "subagent", source: "rules" });
    await write([api()]);
    const before = await named("api");
    await approve([editOf(before, { buildMode: "inline" })], AT);
    expect(await named("api")).toMatchObject({
      digest: before.digest,
      classification: { buildMode: "inline", buildModeBy: "user" },
    });
    h.gates.approve(CHANGE, "plan", 1);
    h.setChange(changeInfo({ phase: { id: "plan", kind: "plan", iteration: 2, checks: [] } }));
    await write([api()]);
    expect((await named("api")).classification).toMatchObject({
      buildMode: "inline",
      buildModeBy: "user",
    });
  });

  test("Gap that came later", async () => {
    h.spec.set(CHANGE, {
      hasDelta: true,
      known: knownSpec(),
      delta: [
        {
          requirementId: REQ_A,
          name: "Login",
          capabilityId: idOf("doc", "cap"),
          scenarios: ["ok"],
        },
      ],
      capabilities: 1,
    });
    inPhase(["coverage"]);
    await write([api()]);
    await write([api({ scenarios: [] })]);
    const before = await stored();
    const refusal = refusalOf((await approve([], AT)).prepared);
    expect(refusal.code).toBe("plan-not-ready");
    expect(refusal.details?.["issues"]).toMatchObject([
      { code: "coverage-gap", message: expect.stringMatching(/"Login".*"ok"/) },
    ]);
    expect(await stored()).toEqual(before);
  });

  test("Inferred tag left out", async () => {
    await write([api({ files: ["web/Button.svelte"] })]);
    const before = await stored();
    const edit = editOf(await named("api"), { tags: ["backend"] });
    const refusal = refusalOf((await approve([edit], AT)).prepared);
    expect(refusal.code).toBe("invalid-edits");
    expect(refusal.message).toContain("frontend");
    expect(await stored()).toEqual(before);
  });

  test.each<[string, () => void]>([
    [
      "another phase iteration",
      () =>
        h.setChange(
          changeInfo({ phase: { id: "define", kind: "specify", iteration: 2, checks: [] } }),
        ),
    ],
    [
      "a later iteration of plan",
      () =>
        h.setChange(changeInfo({ phase: { id: "plan", kind: "plan", iteration: 2, checks: [] } })),
    ],
    ["a closed change", () => inPhase([], { stage: "closed" })],
  ])("Change left the phase: %s", async (_label, leave) => {
    await write([api()]);
    const before = await stored();
    leave();
    const edit = editOf(await named("api"), { difficulty: "high" });
    expect(refusalOf((await approve([edit], AT)).prepared).code).toBe("plan-moved");
    expect(await stored()).toEqual(before);
  });

  test("Size limit is waived", async () => {
    h.spec.set(CHANGE, { hasDelta: true, known: knownSpec(), delta: [], capabilities: 1 });
    inPhase(["size-limits"]);
    await write(
      Array.from({ length: 9 }, (_, i) => rawUnit(`u${i}`, { verify: `bun test u${i}` })),
    );
    expect(linesOf((await approve([])).prepared)).toEqual([]);
  });

  test("without a plan it is no-plan", async () => {
    expect(refusalOf((await approve(undefined)).prepared).code).toBe("no-plan");
  });

  test("a missing base run refuses and starts none", async () => {
    inPhase(["verify-red-on-base"]);
    await write([api()]);
    h.verify.calls.length = 0;
    const refusal = refusalOf((await approve([])).prepared);
    expect(refusal.details?.["issues"]).toMatchObject([{ code: "base-run-missing" }]);
    expect(h.verify.calls).toEqual([]);
  });

  test.each(["unit", "change"] as const)("a %s run is not a base run", async (kind) => {
    inPhase(["verify-red-on-base"]);
    await write([api()]);
    const baseSha = (await stored()).plan?.baseSha;
    const listing: VerifyRunListing = {
      runId: idOf("verify-run", kind),
      kind,
      unit: "api",
      command: "bun test api.test.ts",
      ...(baseSha === undefined ? {} : { baseSha }),
      state: "finished",
      result: { outcome: "red", exitCode: 1, outputTail: "" },
    };
    const { prepared } = await approve([], undefined, { ...reads(), runs: async () => [listing] });
    expect(refusalOf(prepared).details?.["issues"]).toMatchObject([{ code: "base-run-missing" }]);
  });

  test.each<[string, (unit: Unit) => unknown]>([
    ["a malformed edit", () => [{ unit: 1 }]],
    ["an edit of no unit of the plan", (u) => [editOf(u, { unit: "nope" })]],
  ])("refuses %s", async (_label, edits) => {
    await write([api()]);
    const prepared = (await approve(edits(await named("api")))).prepared;
    expect(refusalOf(prepared).code).toBe("invalid-edits");
  });

  test("an edit of a dropped unit is invalid", async () => {
    await write([api(), rawUnit("old", { verify: "bun test old" })]);
    const old = await named("old");
    await write([api()]);
    const prepared = (await approve([editOf(old)])).prepared;
    expect(refusalOf(prepared).code).toBe("invalid-edits");
  });

  test("a paused change is accepted", async () => {
    await write([api()]);
    inPhase([], { paused: true });
    expect(linesOf((await approve([])).prepared)).toEqual([]);
  });

  test("an edit equal to the stored values writes nothing and gives no line", async () => {
    await write([api()]);
    const before = await stored();
    const { prepared, events } = await approve([editOf(await named("api"))], AT);
    expect(linesOf(prepared)).toEqual([]);
    expect(await stored()).toEqual(before);
    expect(events).toEqual([]);
  });
});
