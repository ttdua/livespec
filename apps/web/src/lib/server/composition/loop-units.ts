import type { Change, ChangeRepository, TimelineStep } from "@livespec/changes";
import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type DocId,
  type GitPort,
  type SessionId,
} from "@livespec/contracts";
import type { DocItem, DurableDocs, ItemByKind } from "@livespec/durable-docs";
import type {
  LoopChange,
  LoopChanges,
  LoopReceipt,
  LoopRun,
  LoopUnit,
  LoopUnits,
} from "@livespec/fix-loop";
import type { RepoWorkspace } from "@livespec/repo-git";
import type { Receipt, UnitsService, UnitView, VerifyResult } from "@livespec/units";
import type { ChangeRefs } from "./change-refs.ts";
import type { MainSessionReader } from "./main-sessions-reader.ts";

export type LoopUnitsDeps = {
  readonly refs: ChangeRefs;
  readonly units: () => Pick<UnitsService, "listUnits" | "start" | "finish">;
  readonly docs: () => Pick<DurableDocs, "preview">;
  readonly workspace: () => Pick<RepoWorkspace, "openUnit">;
  readonly git: Pick<GitPort, "status">;
};

function loopChangeOf(
  change: Change,
  steps: readonly TimelineStep[],
  mainSession: SessionId | undefined,
): LoopChange {
  const { id, projectId, name, state } = change;
  const base = { id, projectId, name, stage: state.stage, paused: false };
  if (state.stage !== "started") return base;
  const interrupt = steps.findLast((s) => s.kind === "interrupted");
  const { phaseId, kind, iteration } = state.phase;
  return {
    ...base,
    paused: state.paused,
    phase: { id: phaseId, kind, iteration },
    ...(interrupt ? { lastInterruptAt: interrupt.at } : {}),
    ...(mainSession === undefined ? {} : { mainSession }),
  };
}

/**
 * Changes from their repository; the last interrupt from the change's timeline, the main session
 * from whoever holds that role now.
 */
export function loopChangesOf(
  changes: Pick<ChangeRepository, "get" | "timeline">,
  mains: MainSessionReader,
): LoopChanges {
  return {
    get: async (id) => {
      const change = await changes.get(id);
      if (change === undefined) return undefined;
      const main = change.state.stage === "started" ? await mains.current(id) : undefined;
      return loopChangeOf(change, await changes.timeline(id), main);
    },
  };
}

type Requirement = ItemByKind["requirement"];
type Requirements = ReadonlyMap<DocId, Requirement["content"]>;

const isRequirement = (item: DocItem): item is Requirement => item.kind === "requirement";

const scenarioText = (s: Requirement["content"]["scenarios"][number]): string =>
  [...s.when.map((w) => `WHEN ${w}`), ...s.then.map((t) => `THEN ${t}`)].join("\n");

/** The covered requirements, each with the scenarios the unit's contract names. */
function requirementsOf(unit: UnitView, known: Requirements): LoopUnit["requirements"] {
  const { covers, scenarios } = unit.contract;
  return covers.flatMap((id) => {
    const content = known.get(id);
    if (content === undefined) return [];
    const named = new Set(scenarios.filter((s) => s.requirementId === id).map((s) => s.name));
    return [
      {
        name: content.name,
        text: content.text,
        scenarios: content.scenarios
          .filter((s) => named.has(s.name))
          .map((s) => ({ name: s.name, text: scenarioText(s) })),
      },
    ];
  });
}

const loopRunOf = (run: VerifyResult): LoopRun => ({
  outcome: run.outcome,
  ...(run.reason === undefined ? {} : { reason: run.reason }),
  outputTail: run.outputTail,
});

const loopMergeOf = (merge: NonNullable<Receipt["merge"]>): NonNullable<LoopReceipt["merge"]> =>
  "sha" in merge ? { sha: merge.sha } : { conflict: merge.conflict };

const loopReceiptOf = (r: Receipt): LoopReceipt => ({
  seq: r.seq,
  kind: r.kind,
  digest: r.digest,
  sha: r.sha,
  ...(r.round === undefined ? {} : { round: r.round }),
  outcome: r.outcome,
  run: loopRunOf(r.run),
  ...(r.merge ? { merge: loopMergeOf(r.merge) } : {}),
  ...(r.changeRun ? { changeRun: loopRunOf(r.changeRun) } : {}),
  ...(r.sessionId ? { sessionId: r.sessionId } : {}),
});

const loopUnitOf = (unit: UnitView, done: ReadonlySet<string>, known: Requirements): LoopUnit => ({
  id: unit.id,
  name: unit.name,
  position: unit.position,
  digest: unit.digest,
  dropped: unit.dropped,
  buildMode: unit.classification.buildMode,
  difficulty: unit.classification.difficulty,
  tags: unit.classification.tags,
  files: unit.contract.files,
  verify: unit.contract.verify,
  requirements: requirementsOf(unit, known),
  status: unit.status,
  depsDone: unit.contract.depends.every((name) => done.has(name)),
  roundsUsed: unit.round,
  budget: unit.budget,
  budgetFrom: unit.budgetFrom,
  receipts: unit.receipts.map(loopReceiptOf),
});

async function unitsOfChange(d: LoopUnitsDeps, id: ChangeId): Promise<readonly LoopUnit[]> {
  const { plan, units } = await d.units().listUnits(id);
  if (plan === undefined) return [];
  const docs = await d.docs().preview(plan.projectId, id);
  const known = new Map(docs.filter(isRequirement).map((r) => [r.id, r.content]));
  const done = new Set(units.filter((u) => u.status === "done").map((u) => u.name));
  return units.map((unit) => loopUnitOf(unit, done, known));
}

async function worktreeOf(
  d: LoopUnitsDeps,
  changeId: ChangeId,
  unit: string,
): Async<{ readonly path: string; readonly clean: boolean }, "workspace-failed"> {
  const failed = (message: string) => err(domainError("workspace-failed", message));
  const located = await d.refs(changeId);
  if (located === undefined) return failed(`change ${changeId} has no worktree`);
  const opened = await d.workspace().openUnit({ ...located.ref, unit });
  if (!opened.ok) return failed(opened.error.message);
  const { path } = opened.value;
  const status = await d.git.status(path);
  return status.ok ? ok({ path, clean: status.value.clean }) : failed(status.error.message);
}

const recorded = async (receipt: Async<Receipt, string>): Async<LoopReceipt, string> => {
  const result = await receipt;
  return result.ok ? ok(loopReceiptOf(result.value)) : result;
};

/** Units, receipts and Verify runs of the units service, with requirement texts from durable docs. */
export function loopUnitsOf(d: LoopUnitsDeps): LoopUnits {
  return {
    ofChange: (id) => unitsOfChange(d, id),
    start: (unitId, o) => recorded(d.units().start(unitId, o)),
    finish: (unitId, o) => recorded(d.units().finish(unitId, o)),
    worktree: (changeId, unitName) => worktreeOf(d, changeId, unitName),
  };
}
