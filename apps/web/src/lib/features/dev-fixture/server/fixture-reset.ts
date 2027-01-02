import type { Scope } from "@livespec/di";
import { ISSUE_LINK_EFFECT } from "@livespec/inputs";
import {
  AppSettingsToken,
  CloneJobsToken,
  ModelPoolsToken,
  ProjectsToken,
  RepositorySearchToken,
  StoreToken,
  TokenSourceToken,
  type Store,
} from "#lib/server/composition/tokens.ts";
import { resetFixtureEffects } from "./fixture-effects.ts";
import type { Handles } from "./handles.ts";
import { clearTimelineData } from "./timeline-cleanup.ts";

/** The projects root of a reset fixture; the in-memory git needs no real folder. */
export const FIXTURE_PROJECTS_ROOT = "/home/u/ls_projects";

/** Stops work first: a paused clone is released, running clone jobs end, cached listings go. */
async function stopWork(scope: Scope, handles: Handles): Promise<void> {
  handles.git.release();
  await scope.resolve(CloneJobsToken).reset();
  scope.resolve(RepositorySearchToken).invalidateAll();
}

/**
 * Dev-only deletes through the store: shipments, changes and Shapings rows (children first),
 * recorded change issues, their board and version rows and the Shaping and shipping effects. What
 * else hangs on a change without a foreign key (sessions, Inputs, units, reviews, requests) goes
 * with `clearTimelineData`.
 */
export async function clearBoardData(db: Pick<Store, "deleteFrom">): Promise<void> {
  for (const table of [
    "shipment",
    "change_step",
    "change_dependency",
    "change_document",
    "change",
    "change_board",
    "shaping_source",
    "shaping_related_issue",
    "shaping_finding",
    "shaping_step",
    "shaping_change_issue",
    "shaping",
    "shaping_board",
  ] as const) {
    await db.deleteFrom(table).execute();
  }
  for (const kinds of ["shaping.%", "shipping.%"]) {
    await db.deleteFrom("store_effects").where("kind", "like", kinds).execute();
  }
}

/** Dev-only deletes of the chat: messages with their references, conversations and routing records. */
export async function clearChatData(db: Pick<Store, "deleteFrom">): Promise<void> {
  for (const table of [
    "orchestrator_clarifications",
    "orchestrator_chat_refs",
    "orchestrator_chat_messages",
    "orchestrator_conversations",
    "orchestrator_own_requests",
    "orchestrator_pending_scope_decisions",
    "orchestrator_undelivered_events",
    "orchestrator_issue_labels",
    "routing_issue_links",
    "routing_redirects",
    "routing_records",
  ] as const) {
    await db.deleteFrom(table).execute();
  }
  await deleteEffectsOfRemovedLinks(db);
}

async function deleteEffectsOfRemovedLinks(db: Pick<Store, "deleteFrom">): Promise<void> {
  await db.deleteFrom("store_effects").where("kind", "=", ISSUE_LINK_EFFECT).execute();
}

async function clearStoredData(scope: Scope, handles: Handles): Promise<void> {
  await clearTimelineData(scope, handles);
  await clearBoardData(scope.resolve(StoreToken));
  await resetFixtureEffects(scope.resolve(StoreToken));
  await clearChatData(scope.resolve(StoreToken));
  handles.signals.clear();
  handles.gates.clear();
  handles.plans.clear();
  const projects = scope.resolve(ProjectsToken);
  for (const project of await projects.list()) await projects.discard(project.id);
  const pools = scope.resolve(ModelPoolsToken);
  for (const model of await pools.listOrchestrator()) {
    await pools.removeOrchestratorModel(model.ref.modelId);
  }
  for (const provider of await pools.listProviders()) await pools.removeProvider(provider.id);
  // Dev-only delete through the store, so the forge package keeps its public API.
  await scope.resolve(StoreToken).deleteFrom("forge_connections").execute();
  scope.resolve(TokenSourceToken).clear();
}

async function restoreProjectsRoot(scope: Scope): Promise<void> {
  const settings = scope.resolve(AppSettingsToken);
  const current = await settings.get();
  if (current.value.projectsRoot === FIXTURE_PROJECTS_ROOT) return;
  const changed = await settings.change(current.version, { projectsRoot: FIXTURE_PROJECTS_ROOT });
  if (!changed.ok) throw new Error(`fixture reset: ${changed.error.message}`);
}

/**
 * Brings the composed app back to the fresh-install state: no accounts, connections, repositories,
 * projects or models, clone behaviour `succeed`, git 2.45.1 and the default projects root.
 */
export async function resetFixtureState(scope: Scope, handles: Handles): Promise<void> {
  await stopWork(scope, handles);
  handles.forge.reset();
  handles.git.reset();
  handles.environment.reset();
  handles.models.reset();
  await clearStoredData(scope, handles);
  await restoreProjectsRoot(scope);
  handles.counters.reset();
  handles.chat.reset();
  handles.timeline.reset();
}
