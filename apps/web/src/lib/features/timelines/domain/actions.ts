import type { Change } from "@livespec/changes";
import type { Shaping } from "@livespec/shapings";
import type { ActionId, SessionFacts } from "./types.ts";

type SessionState = Pick<SessionFacts, "role" | "state">;

const OPEN_STATES: readonly SessionState["state"][] = ["pending", "starting", "idle", "running"];

/** Pending or live; a resting session is neither. */
const isOpen = ({ state }: SessionState): boolean => OPEN_STATES.includes(state);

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

/** A Shaping session is pending or live. */
export const hasOpenShapingSession = (sessions: readonly SessionState[]): boolean =>
  sessions.some((s) => s.role === "shaping" && isOpen(s));

/** A new session is offered for an active Shaping without a pending or live Shaping session. */
export function shapingActions(
  shaping: Pick<Shaping, "state">,
  sessions: readonly SessionState[],
): readonly ActionId[] {
  if (shaping.state.stage !== "active") return [];
  return hasOpenShapingSession(sessions) ? [] : ["new-session"];
}

const SUBAGENTS: readonly SessionFacts["role"][] = ["scout", "implementer", "reviewer", "verifier"];

/** The user may stop a session of this role; never a main or Shaping session. */
export const isSubagent = ({ role }: Pick<SessionFacts, "role">): boolean =>
  SUBAGENTS.includes(role);

/** Only a pending or live subagent can be stopped by the user. */
export const canStop = (session: SessionState): boolean => isSubagent(session) && isOpen(session);
