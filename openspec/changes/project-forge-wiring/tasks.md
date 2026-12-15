## 1. Project forge in the projects feature

Blocked by: none

- [x] 1.1 Extract the factory dispatch by forge kind from `repository-search.ts` into `apps/web/src/lib/features/projects/server/forge-of.ts` and use it there; `tests/web/projects/repository-search.test.ts` stays green
- [x] 1.2 Add the pure rule `connectionServes(repo, connection)` in `apps/web/src/lib/features/projects/server/connection-serves.ts` with tests for same forge and host, other host, other forge kind
- [x] 1.3 Add `createProjectForge({ projects, connections, factories })` in `apps/web/src/lib/features/projects/server/project-forge.ts` implementing `ProjectForge`, test-first in `tests/web/projects/project-forge.test.ts` for every `project-forge` scenario (connected GitHub, connected Gitea, changed connection applies next call, connection not connected, other host, other forge kind, unknown project, factory failure keeps its code, composed messages name only references and hosts)

## 2. Composition root binds the project forge

Blocked by: 1

- [ ] 2.1 Add `ProjectForgeToken` in `apps/web/src/lib/server/composition/tokens.ts` and bind it in `wire.ts` to `a.projectForge` or, when absent, `createProjectForge` over `ProjectsToken`, `ForgeConnectionsToken`, `GithubForgeFactoryToken` and `GiteaForgeFactoryToken`
- [ ] 2.2 Make `bindMcp` (`wire-mcp.ts`) and `bindShapings` (`wire-shapings.ts`) resolve `ProjectForgeToken` instead of falling back to `unavailableProjectForge`; update the `AppAdapters.projectForge` doc comment
- [ ] 2.3 In `tests/web/composition/wire.test.ts`, rewrite "Unwired project forge answers unavailable" (project whose connection is not connected → `unavailable` naming the connection, audited) and add "Default project forge reads the connected project's issue" and "Default project forge carries the Shaping effects" with fake forge factories, a connected `gh` account and no `projectForge`; keep the existing Shaping outbox tests green
- [ ] 2.4 Run `bun run check`
