import type { Change } from "@livespec/changes";
import type { Shaping } from "@livespec/shapings";
import type { ActionId, SessionFacts } from "./types.ts";

type SessionState = Pick<SessionFacts, "role" | "state">;

/** Pending or live: the pool has not ended the session. */
const isOpen = ({ state }: SessionState): boolean => state !== "closed" && state !== "failed";

/** What the user can do with a change now; `main` is its current main session, if it has one. */
export function changeActions(
  change: Pick<Change, "state">,
  main: SessionState | undefined,
): readonly ActionId[] {
  const { state } = change;
  if (state.stage !== "started") return [];
  return [
    state.paused ? "resume" : "pause",
    ...(main?.state === "running" ? (["interrupt"] as const) : []),
    "new-session",
  ];
}

/** A new session is offered for an active Shaping without a pending or live Shaping session. */
export function shapingActions(
  shaping: Pick<Shaping, "state">,
  sessions: readonly SessionState[],
): readonly ActionId[] {
  if (shaping.state.stage !== "active") return [];
  return sessions.some((s) => s.role === "shaping" && isOpen(s)) ? [] : ["new-session"];
}

const SUBAGENTS: readonly SessionFacts["role"][] = ["scout", "implementer", "reviewer", "verifier"];

/** Only a subagent that has not ended can be stopped by the user. */
export const canStop = (session: SessionState): boolean =>
  SUBAGENTS.includes(session.role) && isOpen(session);
