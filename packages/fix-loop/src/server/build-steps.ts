import type { Span } from "@livespec/contracts";
import { storedId } from "@livespec/store";
import type { Build } from "../domain/build.ts";
import { endBuild } from "./build-end.ts";
import { readFacts } from "./build-facts.ts";
import { activeState, readRepo } from "./build-store.ts";
import { buildingStep } from "./building-step.ts";
import type { LoopRuntime } from "./deps.ts";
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

/** Halts an active build whose step kept failing; false when there is none to halt. */
export async function haltFailed(rt: LoopRuntime, key: string): Promise<boolean> {
  const build = await buildOfKey(rt, key);
  if (build === undefined || activeState(build) === undefined) return false;
  await rt.tracer.span(
    "fix_loop.halt",
    async (span) => {
      const { unit } = await readFacts(rt, build).catch(() => ({ unit: undefined }));
      const end = { kind: "halted", reason: "internal-error" } as const;
      await endBuild(rt, build, end, { unit, span });
    },
    attributes(build),
  );
  return true;
}
