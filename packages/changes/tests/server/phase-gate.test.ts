import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  P1,
  codeOf,
  create,
  must,
  rowOf,
  setupChanges,
  started,
  type Harness,
} from "./test-support.ts";

let current: Harness | undefined;
const setup = async (options?: Parameters<typeof setupChanges>[0]) =>
  (current = await setupChanges(options));
afterEach(() => current?.dispose());

const gateOf = async (h: Harness, id: Parameters<Harness["service"]["phaseGate"]>[0]) =>
  must(await h.service.phaseGate(id));

describe("Phase gate read", () => {
  test("Required only with a delta", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const define = { phaseId: "define", kind: "specify", iteration: 1 } as const;
    expect(await gateOf(h, change.id)).toEqual({ phase: define, gate: "human", required: false });
    h.deltas.add(change.id);
    expect(await gateOf(h, change.id)).toEqual({ phase: define, gate: "human", required: true });
  });

  test("Exit checks are not asked", async () => {
    const h = await setup();
    const change = await started(h, "x");
    let calls = 0;
    const issues = h.exitCheck.issues.bind(h.exitCheck);
    h.exitCheck.issues = async (input) => {
      calls += 1;
      return issues(input);
    };
    await gateOf(h, change.id);
    expect(calls).toBe(0);
  });

  test("An escalating gate follows the plan rule and the escalation", async () => {
    const h = await setup({ rules: { dependencyBlock: "build", planGate: "on-escalation" } });
    const change = await started(h, "x");
    must(await h.service.nextPhase(change.id, "agent"));
    expect(await gateOf(h, change.id)).toMatchObject({ gate: "escalating", required: false });
    h.gates.escalate(change.id, "plan", 1);
    expect(await gateOf(h, change.id)).toMatchObject({ gate: "escalating", required: true });
  });

  test("A change that is not started has no gate", async () => {
    const h = await setup();
    const draft = await create(h, "draft");
    expect(codeOf(await h.service.phaseGate(draft.id))).toBe("not-started");
    expect(codeOf(await h.service.phaseGate(idOf("change", "nope")))).toBe("change-not-found");
  });
});

describe("Change list read", () => {
  test("The row of one change is its listed row", async () => {
    const h = await setup();
    const dep = await create(h, "dep");
    const change = await started(h, "x", { dependsOn: [dep.id] });
    expect(must(await h.service.row(change.id))).toEqual(await rowOf(h, change.id));
    expect((await h.service.listChanges(P1)).length).toBe(2);
    expect(codeOf(await h.service.row(idOf("change", "nope")))).toBe("change-not-found");
  });
});
