import type { ProjectService } from "@livespec/projects";

export type FixtureCounts = {
  ghCalls: number;
  scopeChecks: number;
  tokenReads: number;
  projectLists: number;
  /** `listOpenItems` and `searchItems` calls on the fixture forges. */
  forgeLists: number;
  /** `getItems` calls on the fixture forges. */
  forgeReads: number;
};

export interface FixtureCounters {
  count(name: keyof FixtureCounts): void;
  snapshot(): FixtureCounts;
  reset(): void;
  /** A project service whose `list` calls are counted as `projectLists`. */
  wrapProjects(service: ProjectService): ProjectService;
}

/** Call counters the e2e checks read to prove how often the app reaches a collaborator. */
export function createFixtureCounters(): FixtureCounters {
  const counts: FixtureCounts = {
    ghCalls: 0,
    scopeChecks: 0,
    tokenReads: 0,
    projectLists: 0,
    forgeLists: 0,
    forgeReads: 0,
  };
  return {
    count(name) {
      counts[name] += 1;
    },
    snapshot: () => ({ ...counts }),
    reset() {
      counts.ghCalls = 0;
      counts.scopeChecks = 0;
      counts.tokenReads = 0;
      counts.projectLists = 0;
      counts.forgeLists = 0;
      counts.forgeReads = 0;
    },
    wrapProjects(service) {
      return {
        ...service,
        async list() {
          counts.projectLists += 1;
          return service.list();
        },
      };
    },
  };
}
