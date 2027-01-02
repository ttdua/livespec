import type { ProjectId, ShapingId } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import {
  AppSettingsToken,
  ChangesToken,
  PacksToken,
  ProjectsToken,
  RequestsToken,
  ShapingsToken,
  ModelPoolsToken,
  RoutingLogToken,
  StoreToken,
  UserAnswersToken,
} from "#lib/server/composition/tokens.ts";
import type { PackSource } from "@livespec/packs";
import { approvalOrder } from "@livespec/shapings/proposal";
import { ensureFixtureModel } from "./fixture-model.ts";
import type { Handles } from "./handles.ts";
import { unwrap, type BoardSeedPorts } from "./board-seed-steps.ts";

/** One seed step moves the fixture clock by this much, so update times differ. */
export const TICK_MS = 2;

async function ensureProject(scope: Resolver, repo: string): Promise<ProjectId> {
  const projects = scope.resolve(ProjectsToken);
  const added = await projects.add({
    repo: { forge: "github", host: "github.com", owner: "acme", name: repo },
    integrationBranch: "main",
    connection: "conn-1",
    orchestratorModel: await ensureFixtureModel(scope.resolve(ModelPoolsToken)),
  });
  if (added.ok) return added.value.id;
  if (added.error.code !== "project-exists") throw new Error(added.error.message);
  const existing = (await projects.list()).find(
    (p) => p.repo.owner === "acme" && p.repo.name === repo,
  );
  if (existing === undefined) throw new Error("seeded project vanished");
  return existing.id;
}

/** Dev-only store update: `changeSettings` refuses a pack that is not installed. */
async function setWorkflowPack(scope: Resolver, projectId: ProjectId, packId: string) {
  const db = scope.resolve(StoreToken);
  const row = await db
    .selectFrom("projects")
    .select("settings")
    .where("id", "=", projectId)
    .executeTakeFirstOrThrow();
  const settings = JSON.stringify({ ...JSON.parse(row.settings), workflowPack: packId });
  await db.updateTable("projects").set({ settings }).where("id", "=", projectId).execute();
}

async function installPack(scope: Resolver, source: PackSource): Promise<void> {
  const installed = await scope.resolve(PacksToken).install(source);
  if (!installed.ok) throw new Error(installed.error.message);
}

async function raiseShapingLimit(scope: Resolver, limit: number): Promise<void> {
  const settings = scope.resolve(AppSettingsToken);
  const current = await settings.get();
  const { totalSessions, shapingSessions } = current.value.limits;
  if (shapingSessions >= limit) return;
  const changed = await settings.change(current.version, {
    limits: { totalSessions: Math.max(totalSessions, limit), shapingSessions: limit },
  });
  if (!changed.ok) throw new Error(changed.error.message);
}

/** The stored brief's own values, shown under the names the changes would get now. */
export async function ownProposal(scope: Resolver, id: ShapingId) {
  const { brief, projectId } = unwrap(await scope.resolve(ShapingsToken).get(id));
  const changes = brief?.changes ?? [];
  const order = approvalOrder(changes);
  const names = await scope.resolve(ChangesToken).previewNames(
    projectId,
    order.flatMap((i) => changes[i]?.base ?? []),
  );
  return changes.map(({ base, priority, dependsOn }, i) => ({
    base,
    priority,
    dependsOn,
    name: names[order.indexOf(i)] ?? base,
  }));
}

async function approveReview(scope: Resolver, id: ShapingId): Promise<void> {
  const { state } = unwrap(await scope.resolve(ShapingsToken).get(id));
  if (state.stage !== "active" || state.review === undefined) {
    throw new Error(`seed: shaping ${id} is not in review`);
  }
  const { requestId } = state.review;
  const { contentVersion } = unwrap(await scope.resolve(RequestsToken).get(requestId));
  unwrap(
    await scope.resolve(UserAnswersToken).answer(requestId, {
      optionId: "approve",
      proposal: await ownProposal(scope, id),
      contentVersion,
    }),
  );
}

/** Binds the board seed ports to the services of an app scope. */
export function boardSeedPorts(
  scope: Resolver,
  handles: Pick<Handles, "gates" | "signals" | "clock">,
) {
  const ports: BoardSeedPorts = {
    projects: { ensure: (repo) => ensureProject(scope, repo) },
    changes: scope.resolve(ChangesToken),
    shapings: scope.resolve(ShapingsToken),
    approveReview: (id) => approveReview(scope, id),
    routing: scope.resolve(RoutingLogToken),
    gates: handles.gates,
    signals: handles.signals,
    setShapingLimit: (limit) => raiseShapingLimit(scope, limit),
    installPack: (source) => installPack(scope, source),
    setWorkflowPack: (projectId, packId) => setWorkflowPack(scope, projectId, packId),
    tick: async () => handles.clock.advance(TICK_MS),
  };
  return ports;
}
