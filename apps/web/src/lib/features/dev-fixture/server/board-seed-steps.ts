import type { ChangesService } from "@livespec/changes";
import type { ChangeId, ProjectId, Result, ShapingId } from "@livespec/contracts";
import type { RoutingLog } from "@livespec/inputs";
import type { PackSource } from "@livespec/packs";
import type { ShapingsService } from "@livespec/shapings";
import type { FixtureGates } from "./fixture-gates.ts";
import type { FixtureSignals, SignalReason } from "./fixture-signals.ts";

/** What the board seeds run over; narrow so the unit test can inject in-memory services. */
export type BoardSeedPorts = {
  /** Creates or reuses the project `acme/<repo>`. */
  projects: { ensure(repo: string): Promise<ProjectId> };
  changes: Pick<
    ChangesService,
    "create" | "get" | "start" | "pause" | "nextPhase" | "recordMerge" | "abandon"
  >;
  shapings: Pick<ShapingsService, "open" | "recordFindings" | "submitBrief" | "decline">;
  /** Approves the Shaping's open review request as the user; rejects when it is refused. */
  approveReview(id: ShapingId): Promise<void>;
  routing: Pick<RoutingLog, "record">;
  gates: Pick<FixtureGates, "approve">;
  signals: Pick<FixtureSignals, "set">;
  /** Raises the app's Shaping session limit (the total limit is raised along with it). */
  setShapingLimit(limit: number): Promise<void>;
  /** Installs a workflow pack from memory. */
  installPack(source: PackSource): Promise<void>;
  /** Dev-only store update: the project's `workflowPack` setting, which `changeSettings` refuses. */
  setWorkflowPack(projectId: ProjectId, packId: string): Promise<void>;
  /** Lets the clock move by at least 2 ms, so two rows never share an update time. */
  tick(): Promise<void>;
};

export type SeedContext = { ports: BoardSeedPorts; projectId: ProjectId; scenario: string };

/** The ports the change and Shaping steps use; the chat seed supplies just these. */
export type StepPorts = Pick<BoardSeedPorts, "changes" | "shapings" | "gates" | "signals">;
export type StepContext = { ports: StepPorts; projectId: ProjectId; scenario: string };

export function unwrap<T>(result: Result<T, { readonly message: string }>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

const keyOf = (scenario: string, name: string) => `board:${scenario}:${name}`;

/** Creates the change (or returns the one with the same key); `dependsOn` is by id. */
export async function createChange(
  ctx: StepContext,
  name: string,
  dependsOn: readonly ChangeId[] = [],
): Promise<ChangeId> {
  const created = await ctx.ports.changes.create(
    {
      projectId: ctx.projectId,
      base: name,
      key: keyOf(ctx.scenario, name),
      priority: "normal",
      dependsOn,
      context: { summary: `Fixture change ${name}`, references: [], notes: [] },
    },
    "user",
  );
  return unwrap(created).id;
}

/** Starts the change if it is not started yet. */
export async function startChange(ctx: StepContext, id: ChangeId): Promise<void> {
  const change = unwrap(await ctx.ports.changes.get(id));
  if (change.state.stage === "not-started") unwrap(await ctx.ports.changes.start(id, "user"));
}

/** Starts the change and walks it forward, approving every gate, until it is in `phaseId`. */
export async function moveTo(ctx: StepContext, id: ChangeId, phaseId: string): Promise<void> {
  await startChange(ctx, id);
  for (;;) {
    const { state } = unwrap(await ctx.ports.changes.get(id));
    if (state.stage !== "started" || state.phase.phaseId === phaseId) return;
    ctx.ports.gates.approve(id);
    unwrap(await ctx.ports.changes.nextPhase(id, "user"));
  }
}

export async function mergeChange(ctx: StepContext, id: ChangeId): Promise<void> {
  await moveTo(ctx, id, "ship");
  if (unwrap(await ctx.ports.changes.get(id)).state.stage === "started") {
    unwrap(await ctx.ports.changes.recordMerge(id, "fixture-sha"));
  }
}

export async function abandonChange(ctx: StepContext, id: ChangeId): Promise<void> {
  if (unwrap(await ctx.ports.changes.get(id)).state.stage !== "closed") {
    unwrap(await ctx.ports.changes.abandon(id, "user"));
  }
}

export async function signalChange(
  ctx: StepContext,
  changeId: ChangeId,
  reasons: readonly SignalReason[],
): Promise<void> {
  await ctx.ports.signals.set({ projectId: ctx.projectId, changeId, reasons });
}

export const issueSource = (number: number) => ({
  kind: "issue",
  number,
  version: "v1",
  title: `Issue ${number}`,
});

/** Opens (or reuses) a Shaping whose sources are `sources`. */
export async function openShaping(
  ctx: StepContext,
  title: string,
  sources: readonly unknown[],
): Promise<ShapingId> {
  const opened = await ctx.ports.shapings.open(
    { projectId: ctx.projectId, title, sources, key: keyOf(ctx.scenario, title) },
    "agent",
  );
  return unwrap(opened).id;
}

export const FINDINGS = [
  {
    claim: "The limit is checked per request",
    status: "confirmed",
    evidence: [{ kind: "file", path: "src/limits/check.ts", line: 12 }],
  },
];

export const proposedChange = (base: string, covers: readonly number[]) => ({
  base,
  intent: `Intent of ${base}`,
  scope: "api",
  outOfScope: "ui",
  covers,
});
