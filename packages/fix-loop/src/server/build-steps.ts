import type { Span } from "@livespec/contracts";
import { storedId } from "@livespec/store";
import type { ActiveBuildState, Build } from "../domain/build.ts";
import type { LoopUnit } from "../domain/facts.ts";
import { endBuild, type BuildOutcome } from "./build-end.ts";
import { stopOf, unitOf } from "./build-facts.ts";
import { activeState, readRepo } from "./build-store.ts";
import { buildingStep } from "./building-step.ts";
import type { LoopRuntime } from "./deps.ts";
import { finishReceipt } from "./round-records.ts";
import { releaseSession } from "./session-release.ts";
import { settleStep } from "./settle-step.ts";
import { finishRound } from "./finish-round.ts";
import { startRound } from "./start-round.ts";

const SPAN_NAMES = {
  starting: "start_round",
  building: "build",
  finishing: "finish_round",
  ended: "release",
  halted: "release",
} as const;

const attributes = (build: Build) => ({ "change.id": build.changeId, "unit.id": build.unitId });

async function perform(rt: LoopRuntime, build: Build, span: Span): Promise<"again" | "wait"> {
  const { state } = build;
  if (state.kind === "ended" || state.kind === "halted") return settleStep(rt, build);
  if (build.release !== undefined) {
    return (await releaseSession(rt, build)) === "done" ? "again" : "wait";
  }
  if (state.kind === "starting") return startRound(rt, build, state, span);
  if (state.kind === "building") return buildingStep(rt, build, state, span);
  return finishRound(rt, build, state, span);
}

const buildOfKey = (rt: LoopRuntime, key: string): Promise<Build | undefined> =>
  readRepo(rt).build(storedId("unit", "fix loop driver", key));

/** The next step of a unit's build, from its stored state. */
export async function buildStep(rt: LoopRuntime, key: string): Promise<"again" | "wait"> {
  const build = await buildOfKey(rt, key);
  if (build === undefined) return "wait";
  return rt.tracer.span(
    `fix_loop.${SPAN_NAMES[build.state.kind]}`,
    (span) => perform(rt, build, span),
    attributes(build),
  );
}

/** A fact that was read; `undefined` in its place means that reading it failed. */
type Read<T> = { readonly value: T } | undefined;

const attemptRead = <T>(read: () => Promise<T>): Promise<Read<T>> =>
  read().then(
    (value) => ({ value }),
    () => undefined,
  );

/**
 * How a build whose step kept failing ends: green when its finish has a green receipt, else the
 * stop, else `internal-error`. A change or unit that cannot be read leaves the recorded stop.
 */
async function outcomeAfterFailure(
  rt: LoopRuntime,
  build: Build,
  state: ActiveBuildState,
  unit: Read<LoopUnit | undefined>,
): Promise<BuildOutcome> {
  const change = await attemptRead(() => rt.changes.get(build.changeId));
  const stop =
    change && unit
      ? await stopOf(rt, build, { change: change.value, unit: unit.value }).catch(() => state.stop)
      : state.stop;
  const receipt =
    state.kind === "finishing" ? finishReceipt(unit?.value, state.startSeq) : undefined;
  if (receipt?.outcome === "green") return { kind: "green", stopped: stop !== undefined };
  return { kind: "halted", reason: stop ?? "internal-error" };
}

/**
 * Ends an active build whose step kept failing; false when there is none to end, or when the
 * receipts of a finishing build cannot be read and its step has to run again.
 */
export async function haltFailed(rt: LoopRuntime, key: string): Promise<boolean> {
  const build = await buildOfKey(rt, key);
  const state = build && activeState(build);
  if (build === undefined || state === undefined) return false;
  const unit = await attemptRead(() => unitOf(rt, build));
  if (state.kind === "finishing" && unit === undefined) return false;
  await rt.tracer.span(
    "fix_loop.halt",
    async (span) => {
      const end = await outcomeAfterFailure(rt, build, state, unit);
      await endBuild(rt, build, end, { unit: unit?.value, span, unreadFindings: "say-so" });
    },
    attributes(build),
  );
  return true;
}
