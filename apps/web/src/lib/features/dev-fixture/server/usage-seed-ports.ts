import { transact } from "@livespec/store";
import {
  ChangesToken,
  ClockToken,
  ModelPoolsToken,
  ProjectsToken,
  StoreToken,
  UsagePricesToken,
  UsageSettingsToken,
  UsageToken,
} from "#lib/server/composition/tokens.ts";
import type { Resolver } from "@livespec/di";
import { ensureFixtureModel } from "./fixture-model.ts";
import { clearProjectUsage } from "./usage-cleanup.ts";
import type { UsageSeedPorts } from "./usage-seed.ts";

const REPO_HOST = { forge: "github", host: "github.com" } as const;

/** Binds the seeding ports to the services of an app scope. */
export function usageSeedPorts(scope: Resolver): UsageSeedPorts {
  const db = scope.resolve(StoreToken);
  const clock = scope.resolve(ClockToken);
  const projects = scope.resolve(ProjectsToken);
  const pools = scope.resolve(ModelPoolsToken);
  const changes = scope.resolve(ChangesToken);
  return {
    async addProject(name) {
      const [owner = "", repoName = ""] = name.split("/");
      const added = await projects.add({
        repo: { ...REPO_HOST, owner, name: repoName },
        integrationBranch: "main",
        connection: "conn-1",
        orchestratorModel: await ensureFixtureModel(pools),
      });
      if (added.ok) return added.value.id;
      if (added.error.code !== "project-exists") throw new Error(added.error.message);
      const existing = (await projects.list()).find(
        (p) => p.repo.owner === owner && p.repo.name === repoName,
      );
      if (existing === undefined) throw new Error(`seeded project ${name} vanished`);
      return existing.id;
    },
    async createChange(projectId, key, base) {
      const created = await changes.create(
        { projectId, base, key, context: { summary: "Fixture" } },
        "application",
      );
      if (!created.ok) throw new Error(created.error.message);
      return created.value.id;
    },
    usage: scope.resolve(UsageToken),
    prices: scope.resolve(UsagePricesToken),
    settings: scope.resolve(UsageSettingsToken),
    emit: async (events) => {
      await transact(db, clock, async (uow) => {
        for (const e of events) uow.recordEvent(e);
      });
    },
    clearUsage: (ids) => clearProjectUsage(db, ids),
    clock,
  };
}
