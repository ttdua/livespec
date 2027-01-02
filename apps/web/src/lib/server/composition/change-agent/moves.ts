import type { Change } from "@livespec/changes";
import { idOf, ok } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { ChangeMoves, MovedTo } from "@livespec/mcp";
import { ChangesToken } from "../tokens.ts";

function movedTo({ id, state }: Change): MovedTo {
  if (state.stage !== "started") throw new Error(`change ${id} moved without a phase`);
  const { phaseId, kind, iteration } = state.phase;
  return { result: "moved", phase: phaseId, kind, iteration };
}

/** Moves of the change between phases as the agent, through the changes service. */
export function changeMovesOf(r: Resolver): ChangeMoves {
  return {
    next: async (by) => {
      const moved = await r.resolve(ChangesToken).nextPhase(by.changeId, "agent");
      return moved.ok ? ok(movedTo(moved.value)) : moved;
    },
    back: async (by, { phase, reason, stuckRequestId }) => {
      const returned = await r.resolve(ChangesToken).returnToPhase(
        by.changeId,
        {
          phaseId: phase,
          reason,
          ...(stuckRequestId === undefined
            ? {}
            : { stuckRequestId: idOf("request", stuckRequestId) }),
        },
        "agent",
      );
      if (!returned.ok) return returned;
      const outcome = returned.value;
      return ok(
        outcome.kind === "moved"
          ? movedTo(outcome.change)
          : { result: "stuck-raised", requestId: outcome.requestId },
      );
    },
  };
}
