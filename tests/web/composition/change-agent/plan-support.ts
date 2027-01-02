import {
  idOf,
  isRecord,
  type VerifyOutcome,
  type VerifyPort,
  type VerifyRequest,
} from "@livespec/contracts";
import type { AppAdapters } from "../../../../apps/web/src/lib/server/composition/wire.ts";
import { requirement } from "../../../../apps/web/src/lib/features/dev-fixture/server/specs-seed.ts";
import {
  RequestsToken,
  UnitsToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { until } from "../../support/sessions.ts";
import { SwitchableVerify } from "../support/units-world.ts";
import { GATE } from "./gate-support.ts";
import { agentHarness, call, userAnswers, type AgentWorld } from "./support.ts";

/**
 * A Verify port whose runs end only when the test ends them, red, or when the runner cancels
 * them.
 */
export class HeldVerify implements VerifyPort {
  private readonly held: (() => void)[] = [];

  run({ signal }: VerifyRequest): Promise<VerifyOutcome> {
    const { promise, resolve } = Promise.withResolvers<VerifyOutcome>();
    const ran = { durationMs: 1, outputTail: "1 failing" };
    const cancel = () => resolve({ kind: "cannot-run", reason: "cancelled", ...ran });
    if (signal?.aborted === true) cancel();
    signal?.addEventListener("abort", cancel);
    this.held.push(() => resolve({ kind: "red", exitCode: 1, signal: null, ...ran }));
    return promise;
  }

  /** Ends the oldest run that is still going, once there is one. */
  async endNext(): Promise<void> {
    await until(() => this.held.length > 0, "a run to end");
    this.held.shift()?.();
  }
}

export const answerOf = async (w: AgentWorld, tool: string, args: unknown, session = w.s1) => {
  const result = await call(w, tool, args, session);
  if (result.outcome !== "ok") throw new Error(JSON.stringify(result));
  const data: unknown = JSON.parse(JSON.stringify(result.data));
  if (!isRecord(data)) throw new Error(`${tool} answered no object`);
  return data;
};

const appliedItem = (data: Record<string, unknown>): string => {
  const [first]: unknown[] = Array.isArray(data.applied) ? data.applied : [];
  if (!isRecord(first)) throw new Error(JSON.stringify(data));
  return String(first.item);
};

export const REQUIREMENT = "Per-IP cap";
export const SCENARIO = `${REQUIREMENT} holds`;

/** The change document and a delta of one requirement with one scenario; answers its id. */
export async function writeSpec(w: AgentWorld): Promise<string> {
  await answerOf(w, "write_change_document", { problem: "Burst traffic", scope: "The API" });
  const add = async (kind: string, content: unknown) =>
    appliedItem(
      await answerOf(w, "edit_spec_delta", { operations: [{ op: "add", kind, content }] }),
    );
  const capability = await add("capability", {
    name: "rate-limit",
    purpose: "Caps requests.",
    paths: ["src/limits/**"],
  });
  return add(
    "requirement",
    requirement(idOf("doc", capability), REQUIREMENT, "Requests SHALL be capped."),
  );
}

export const unitArg = (
  name: string,
  requirementId: string,
  over: Readonly<Record<string, unknown>> = {},
) => ({
  name,
  covers: [requirementId],
  scenarios: [{ requirement: requirementId, name: SCENARIO }],
  files: [`src/limits/${name}.ts`],
  depends: [],
  verify: `bun test src/limits/${name}.test.ts`,
  difficulty: "low",
  ...over,
});

export type Planning = AgentWorld & { readonly requirementId: string };

/** Wired apps whose change has an approved Define gate and is in `plan`. */
export function planHarness() {
  const harness = agentHarness();
  return {
    ...harness,
    async planning(
      extra: Partial<AppAdapters> = { verify: new SwitchableVerify() },
    ): Promise<Planning> {
      const w = await harness.briefed(extra);
      const requirementId = await writeSpec(w);
      const gate = await answerOf(w, "request_gate", GATE);
      await userAnswers(w.app).approve(String(gate.requestId));
      await answerOf(w, "next_phase", {});
      return { ...w, requirementId };
    },
  };
}

export const runsEnded = (w: AgentWorld) =>
  until(async () => {
    const { units } = await w.app.resolve(UnitsToken).listUnits(w.changeId);
    return units.every((unit) => unit.dropped || unit.baseRun.state === "finished");
  }, "base runs finished");

export const planGatesOf = async ({ app, projectId, changeId }: AgentWorld) =>
  (await app.resolve(RequestsToken).listByItem(projectId, { kind: "change", changeId })).filter(
    (request) => request.kind === "plan-gate",
  );

export const openPlanGatesOf = async (w: AgentWorld) =>
  (await planGatesOf(w)).filter((request) => request.state === "open");
