import { domainError, err, ok, type Async, type Effort, type SessionId } from "@livespec/contracts";
import type { DecisionContext } from "@livespec/decider-system-one/server";
import { errorName } from "../error-name.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { sendEffort } from "./effort-apply.ts";
import { isBusy } from "./quiet.ts";
import { sessionRiskSignals } from "./risk-signals.ts";

type Round = {
  readonly rec: SessionRecord;
  readonly fixRound: number;
  readonly current: Effort;
  readonly offered: readonly Effort[];
};

/** The level the decider's policy fixes for the round; the highest offered one when it cannot. */
async function levelFor(
  core: PoolCore,
  { rec, fixRound, current, offered }: Round,
): Promise<Effort> {
  const { deps } = core;
  const highest = offered.at(-1) ?? current;
  try {
    const ctx: DecisionContext = {
      projectId: rec.projectId,
      ...(rec.subject.kind === "change" ? { changeId: rec.subject.id } : {}),
      sessionId: rec.id,
      mode: (await deps.projects.settings(rec.projectId)).mode,
      riskSignals: await sessionRiskSignals(core, rec),
      supportedEfforts: offered,
      sessionKind: "subagent",
      breaksCache: false,
      triggers: [],
      current,
      highest,
      fixRound,
    };
    const decided = await deps.deciders.decideEffort(
      {
        requestId: `session:${rec.id}:fix-round:${fixRound}`,
        sessionId: rec.id,
        currentEffort: current,
        offeredEfforts: offered,
        context: "",
      },
      ctx,
    );
    return decided.ok ? decided.value.value.level : highest;
  } catch (error) {
    deps.logger.warn("fix round effort decision failed", {
      sessionId: rec.id,
      error: errorName(error),
    });
    return highest;
  }
}

/** `SessionPool.setFixRoundEffort`. */
export function setFixRoundEffort(
  core: PoolCore,
  s: SessionId,
  fixRound: number,
): Async<void, "session-not-found" | "session-busy" | "unavailable"> {
  return core.serial.run(s, async () => {
    const rec = await core.deps.repo.find(s);
    if (rec === undefined) return err(domainError("session-not-found", `no session ${s}`));
    if (await isBusy(core, rec)) {
      return err(domainError("session-busy", `session ${s} is not idle`));
    }
    const { model, effort: current } = rec;
    if (rec.state !== "idle" || model === null || current === null) {
      return err(domainError("unavailable", `session ${s} has no agent session`));
    }
    const offered = await core.deps.pools.offeredEfforts(model);
    const level = await levelFor(core, { rec, fixRound, current, offered });
    if (level === current || (await sendEffort(core, rec, current, level))) return ok(undefined);
    return err(domainError("unavailable", "the agent refused the effort"));
  });
}
