import { idOf, type AgentId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import {
  InputDeliveryToken,
  ProjectsToken,
  SessionPoolToken,
  ShapingSessionsToken,
  ShapingsToken,
  StoreToken,
} from "#lib/server/composition/tokens.ts";
import type { Handles } from "./handles.ts";

/** The agent of every seeded session; its row also tells that a timeline is seeded. */
export const FIXTURE_AGENT_ID: AgentId = idOf("agent", "fixture-agent");

const OPEN_STATES = ["pending", "starting", "idle", "running", "resting"] as const;

/** Children before parents. The surveys and the rows of the fix loop go before the sessions close, so not listed here. */
const TIMELINE_TABLES = [
  "session_activity",
  "session_effort_triggers",
  "session_turns",
  "sessions",
  "input_transitions",
  "inputs",
  "unit_receipt",
  "unit_amendment",
  "unit",
  "unit_plan",
  "verify_runs",
  "review_finding",
  "review_round",
  "review_budget",
  "review_version",
  "request_message",
  "request_round",
  "request",
] as const;

/** The end of a scout's session would report its open survey to the main session. */
async function clearSurveys(scope: Scope): Promise<void> {
  const db = scope.resolve(StoreToken);
  await db.deleteFrom("scout_finding").execute();
  await db.deleteFrom("scout_survey").execute();
  await db.deleteFrom("store_effects").where("kind", "like", "scouts.%").execute();
}

/** The end of an implementer's or reviewer's session would move its build or review dispatch. */
async function clearFixLoop(scope: Scope): Promise<void> {
  const db = scope.resolve(StoreToken);
  for (const table of ["fixloop_build", "fixloop_attempt", "fixloop_review"] as const) {
    await db.deleteFrom(table).execute();
  }
  await db.deleteFrom("store_effects").where("kind", "like", "fixloop.%").execute();
}

/** Waits for a Shaping session that is still being opened, then closes it. */
async function closeShapingSessions(scope: Scope): Promise<void> {
  const shapings = scope.resolve(ShapingsToken);
  const sessions = scope.resolve(ShapingSessionsToken);
  for (const project of await scope.resolve(ProjectsToken).list()) {
    for (const shaping of await shapings.listShapings(project.id)) await sessions.close(shaping.id);
  }
}

async function closePoolSessions(scope: Scope): Promise<void> {
  const pool = scope.resolve(SessionPoolToken);
  const delivery = scope.resolve(InputDeliveryToken);
  const open = await sqliteSessionRepository(scope.resolve(StoreToken)).listByStates(OPEN_STATES);
  for (const session of open) {
    const closed = await pool.close(session.id);
    if (!closed.ok) throw new Error(`fixture reset: ${closed.error.message}`);
    await delivery.settled(session.id);
  }
}

/**
 * Ends every pool session through the pool, then deletes what the timeline seeds store: sessions,
 * Inputs, units, reviews, requests and their drafts, surveys, fix-loop rows and the fixture agent.
 * Call it while the changes and Shapings are still stored.
 */
export async function clearTimelineData(
  scope: Scope,
  handles: Pick<Handles, "agent" | "sessions">,
): Promise<void> {
  await clearSurveys(scope);
  await clearFixLoop(scope);
  await closeShapingSessions(scope);
  await closePoolSessions(scope);
  const db = scope.resolve(StoreToken);
  for (const table of TIMELINE_TABLES) await db.deleteFrom(table).execute();
  await db.deleteFrom("dialog_drafts").where("key", "like", "request:%").execute();
  await db.deleteFrom("pool_agents").where("id", "=", FIXTURE_AGENT_ID).execute();
  handles.sessions.clear();
  await handles.agent.disposeAll();
}
