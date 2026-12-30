import { sameModel, type ModelRef, type ModelTier, type WorkBrief } from "@livespec/contracts";
import type { Attempt } from "../domain/attempt.ts";
import type { Build } from "../domain/build.ts";
import { firstRoundOf, isEscalated, type SessionChoice } from "../domain/choose-session.ts";
import type { LoopChange, LoopFinding, LoopSession, LoopUnit } from "../domain/facts.ts";
import { latestFailure } from "../domain/finish-result.ts";
import { findingText } from "./data-text.ts";
import type { FixLoopServiceDeps } from "./deps.ts";
import type { LoopOpenRequest } from "./ports.ts";

export type ImplementerRequest = {
  readonly build: Build;
  readonly change: LoopChange;
  readonly unit: LoopUnit;
  readonly round: number;
  readonly taskId: string;
  readonly sessionId: LoopOpenRequest["id"];
  readonly cwd: string;
  readonly choice: Extract<SessionChoice, { kind: "open" }>;
  /** The unit's attempts before the one being opened, oldest first. */
  readonly earlier: readonly Attempt[];
  readonly findings: readonly LoopFinding[];
};

type Used = Pick<Attempt, "round" | "openedAt"> & { readonly sessions: readonly LoopSession[] };

/** The sessions of the current budget's earlier attempts, oldest first. */
async function usedSessions(deps: FixLoopServiceDeps, r: ImplementerRequest): Promise<Used[]> {
  const current = r.earlier.filter((a) => a.budgetFrom === r.build.budgetFrom);
  return Promise.all(
    current.map(async (a) => ({
      round: a.round,
      openedAt: a.openedAt,
      sessions: await deps.sessions.ofTask(r.build.changeId, a.taskId),
    })),
  );
}

function triedModels(used: readonly Used[]): readonly ModelRef[] {
  const models = used.flatMap((u) => u.sessions.flatMap((s) => (s.model ? [s.model] : [])));
  return models.filter((m, i) => models.findIndex((other) => sameModel(other, m)) === i);
}

/** Tier of the last model used before round four. */
const previousTier = (used: readonly Used[]): ModelTier | undefined =>
  used
    .filter((u) => !isEscalated(u.round))
    .flatMap((u) => u.sessions)
    .findLast((s) => s.tier !== undefined)?.tier;

/** The latest session the current dispatch used; one of an earlier dispatch is not followed. */
const followedSession = (used: readonly Used[], build: Build): LoopSession | undefined =>
  used
    .filter((u) => u.openedAt >= build.dispatchedAt)
    .flatMap((u) => u.sessions)
    .at(-1);

function failureText(r: ImplementerRequest): string | undefined {
  if (r.round < 2) return undefined;
  const failure = latestFailure(r.unit);
  if (failure?.kind === "output") return failure.text;
  if (failure?.kind === "conflict") return `Conflicting paths:\n${failure.paths.join("\n")}`;
  return r.findings.length === 0 ? undefined : r.findings.map(findingText).join("\n\n");
}

function workBrief(r: ImplementerRequest): WorkBrief {
  const { unit } = r;
  const failure = failureText(r);
  return {
    kind: "implementer",
    title: unit.name,
    description: unit.requirements.map((q) => `${q.name}\n${q.text}`).join("\n\n"),
    acceptance: unit.requirements.flatMap((q) => q.scenarios.map((s) => `${s.name}\n${s.text}`)),
    files: unit.files,
    ...(failure === undefined ? {} : { lastFailure: failure }),
  };
}

/** The request that opens the implementer session of a round. */
export async function implementerRequest(
  deps: FixLoopServiceDeps,
  r: ImplementerRequest,
): Promise<LoopOpenRequest> {
  const used = await usedSessions(deps, r);
  const roundFour = r.choice.roundFour ? firstRoundOf("fresh-implementer", r.round) : undefined;
  const fixRound = roundFour ?? r.round;
  const tier = isEscalated(fixRound) ? previousTier(used) : undefined;
  const follows = followedSession(used, r.build)?.id;
  const pack = await deps.pack.pin(r.build.changeId);
  return {
    id: r.sessionId,
    taskId: r.taskId,
    projectId: r.build.projectId,
    changeId: r.build.changeId,
    role: "implementer",
    cwd: r.cwd,
    ...(follows ? { follows } : {}),
    work: {
      kind: "implementer",
      difficulty: r.unit.difficulty,
      tags: r.unit.tags,
      files: r.unit.files,
      fixRound,
      ...(tier ? { previousTier: tier } : {}),
    },
    brief: workBrief(r),
    phaseKind: r.change.phase?.kind ?? "build",
    ...(pack ? { pack } : {}),
    unitId: r.build.unitId,
    attempt: r.round,
    triedModels: triedModels(used),
    ...(r.choice.pin ? { pin: r.choice.pin } : {}),
  };
}
