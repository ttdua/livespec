import type { Span } from "@livespec/contracts";
import { isDeepStrictEqual } from "node:util";
import type { Build, BuildState } from "../domain/build.ts";
import type { LoopUnit } from "../domain/facts.ts";
import { evidenceOnly } from "../domain/finish-result.ts";
import { endBuild } from "./build-end.ts";
import { readFacts, stopOf, type BuildFacts } from "./build-facts.ts";
import { putBuildState, readRepo, replaceBuild } from "./build-store.ts";
import type { LoopRuntime } from "./deps.ts";
import { roundAttempt, startSeqOf } from "./round-records.ts";
import { roundSession } from "./round-session.ts";

type Starting = Extract<BuildState, { kind: "starting" }>;
type Ready = { readonly unit: LoopUnit } | { readonly next: "again" | "wait" };

/** Applies a stop or a pause; returns the unit when the round may go on. */
async function gate(rt: LoopRuntime, build: Build, facts: BuildFacts, span: Span): Promise<Ready> {
  const stop = await stopOf(rt, build, facts);
  const { change, unit } = facts;
  if (stop !== undefined) {
    return { next: await endBuild(rt, build, { kind: "halted", reason: stop }, { unit, span }) };
  }
  if (change?.paused !== false || unit === undefined) return { next: "wait" };
  return { unit };
}

/** Records the start receipt, unless the unit is already running; then gates once more. */
async function startReceipt(
  rt: LoopRuntime,
  build: Build,
  unit: LoopUnit,
  span: Span,
): Promise<Ready> {
  if (unit.status === "running") return { unit };
  const started = await rt.units.start(build.unitId, { signal: rt.signal });
  const code = started.ok ? undefined : started.error.code;
  if (code === "cancelled" || code === "change-paused") return { next: "wait" };
  if (!isDeepStrictEqual(await readRepo(rt).build(build.unitId), build)) return { next: "again" };
  const gated = await gate(rt, build, await readFacts(rt, build), span);
  if (code === undefined || "next" in gated) return gated;
  return { next: await endBuild(rt, build, { kind: "halted", reason: code }, { unit, span }) };
}

/** Moves to the finish without an implementer when only the evidence has to be repeated. */
async function enterRound(rt: LoopRuntime, build: Build, unit: LoopUnit, state: Starting) {
  const round = unit.roundsUsed + 1;
  const { counters } = state;
  if (evidenceOnly(unit)) {
    const startSeq = startSeqOf(unit);
    await putBuildState(rt, build, { kind: "finishing", round, counters, startSeq });
    return;
  }
  const attempts = await readRepo(rt).attemptsOfUnit(build.unitId);
  const session = await roundSession(rt, { build, round, attempts, reuse: true });
  const next = { kind: "building", round, counters, reported: false, ...session } as const;
  const attempt = roundAttempt(rt, build, round, session);
  await replaceBuild(rt, build, { ...build, state: next }, { attempt });
}

/** The step of a starting build: stop, pause, start receipt, then the round's session. */
export async function startRound(
  rt: LoopRuntime,
  build: Build,
  state: Starting,
  span: Span,
): Promise<"again" | "wait"> {
  const gated = await gate(rt, build, await readFacts(rt, build), span);
  if ("next" in gated) return gated.next;
  const started = await startReceipt(rt, build, gated.unit, span);
  if ("next" in started) return started.next;
  await enterRound(rt, build, started.unit, state);
  return "again";
}
