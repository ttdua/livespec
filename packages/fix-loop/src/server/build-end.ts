import type { Span } from "@livespec/contracts";
import { STOP_REQUESTS, type Build, type HaltReason } from "../domain/build.ts";
import type { LoopFinding, LoopUnit } from "../domain/facts.ts";
import { inputKeys } from "../domain/input-keys.ts";
import { readRepo, replaceBuild, usedTask } from "./build-store.ts";
import type { FixLoopServiceDeps } from "./deps.ts";
import { messageEffect } from "./effects.ts";
import { buildEndMessage, type BuildEnd } from "./message-text.ts";
import { openFindings } from "./unit-findings.ts";

export type BuildOutcome =
  | { readonly kind: "green"; readonly stopped: boolean }
  | { readonly kind: "stuck" }
  | { readonly kind: "halted"; readonly reason: HaltReason };

const isStop = (reason: HaltReason): boolean => STOP_REQUESTS.some((s) => s === reason);

const closes = (end: BuildOutcome): boolean =>
  (end.kind === "green" && end.stopped) || (end.kind === "halted" && isStop(end.reason));

function messageEnd(
  end: BuildOutcome,
  unit: LoopUnit | undefined,
  findings: readonly LoopFinding[] | "unread",
  dirtyWorktree: string | undefined,
): BuildEnd {
  if (end.kind === "halted") return { ...end, dirtyWorktree };
  if (end.kind !== "green") return end;
  return { kind: "green", openFindings: findings, stuckRaised: unit?.status === "stuck" };
}

/** What becomes of the implementer: a stop closes its session, any other end rests it. */
async function releaseOf(
  deps: FixLoopServiceDeps,
  build: Build,
  end: BuildOutcome,
): Promise<Build["release"]> {
  const attempts = await readRepo(deps).attemptsOfUnit(build.unitId);
  const taskId = usedTask(build, attempts) ?? attempts.at(-1)?.taskId;
  if (taskId === undefined) return build.release;
  const owed = build.release?.how === "close";
  return { taskId, how: owed || closes(end) ? "close" : "rest" };
}

/** The open findings of a green end; `say-so` answers `unread` when they cannot be read. */
async function findingsOf(
  deps: FixLoopServiceDeps,
  build: Build,
  unread: "throw" | "say-so",
): Promise<readonly LoopFinding[] | "unread"> {
  try {
    return await openFindings(deps, build);
  } catch (error) {
    if (unread === "throw") throw error;
    deps.logger.warn("fix loop open findings not read", {
      changeId: build.changeId,
      unitId: build.unitId,
      code: "findings-unread",
    });
    return "unread";
  }
}

/**
 * The unit's worktree when it has uncommitted changes, else the change's; `undefined` when it
 * cannot be read.
 */
async function dirtyWorktreeOf(
  deps: FixLoopServiceDeps,
  build: Build,
  unit: LoopUnit | undefined,
): Promise<string | undefined> {
  const unread = () => {
    deps.logger.warn("fix loop dirty worktree not read", {
      changeId: build.changeId,
      unitId: build.unitId,
      code: "worktree-unread",
    });
    return undefined;
  };
  if (unit === undefined) return unread();
  try {
    const worktree = await deps.units.worktree(build.changeId, unit.name);
    if (!worktree.ok) return unread();
    if (!worktree.value.clean) return worktree.value.path;
    return await deps.git.changeWorktree(build.changeId);
  } catch {
    return unread();
  }
}

/**
 * Ends the build, its release and its one message in one transaction. `again` performs the
 * release, or decides anew when the build has moved.
 */
export async function endBuild(
  deps: FixLoopServiceDeps,
  build: Build,
  end: BuildOutcome,
  o: {
    readonly unit: LoopUnit | undefined;
    readonly span: Span;
    /** `say-so` ends a green build even when its findings cannot be read. */
    readonly unreadFindings?: "say-so";
  },
): Promise<"again"> {
  const { round } = build.state;
  const at = deps.clock.now();
  const release = await releaseOf(deps, build, end);
  const findings =
    end.kind === "green" ? await findingsOf(deps, build, o.unreadFindings ?? "throw") : [];
  const dirtyWorktree =
    end.kind === "halted" && end.reason === "dirty-worktree"
      ? await dirtyWorktreeOf(deps, build, o.unit)
      : undefined;
  const message = buildEndMessage({
    unitName: o.unit?.name ?? build.unitId,
    round,
    end: messageEnd(end, o.unit, findings, dirtyWorktree),
  });
  const state =
    end.kind === "halted"
      ? ({ kind: "halted", round, reason: end.reason, at } as const)
      : ({ kind: "ended", round, outcome: end.kind, at } as const);
  const after = { ...build, state, ...(release ? { release } : {}) };
  const effects = [messageEffect(build.changeId, message, inputKeys.end(build))];
  if ((await replaceBuild(deps, build, after, { effects })) === "moved") return "again";
  const code = end.kind === "halted" ? end.reason : end.kind;
  if (end.kind === "halted") o.span.setAttribute("error.code", code);
  deps.logger.info("fix loop build ended", {
    changeId: build.changeId,
    unitId: build.unitId,
    round,
    code,
  });
  return "again";
}
