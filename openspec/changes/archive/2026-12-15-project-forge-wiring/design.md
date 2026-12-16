## Context

`ProjectForge` (`packages/mcp/src/ports.ts`) resolves `{ forge: ForgePort, repo: RepoRef }` for a project id. `bindMcp` (`wire-mcp.ts`) and `bindShapings` (`wire-shapings.ts`) each fall back to `unavailableProjectForge` when `AppAdapters.projectForge` is absent, which is always the case in production. Everything needed already exists: `ProjectService.get` (`@livespec/projects`) gives the project's `repo` (`forge`, `host`, `owner`, `name`) and `settings.connection`; `ForgeConnections.get(ref)` gives the stored `Connection`; `GithubForgeFactory` / `GiteaForgeFactory` `forConnection(c)` build a `ForgePort` (stateless, tokens cached by the token source). `repository-search.ts` already dispatches a connection to its factory in a private `forgeOf`.

## Goals / Non-Goals

**Goals:**
- One production project forge, owned by the `projects` feature, bound once in the composition root and used by the shared read tools and the Shaping effect handlers.
- Outcomes as values with the existing error codes; no token or body in a reason.

**Non-Goals:**
- Orchestrator issue and PR routing (#215).
- Checking `connection` when project settings change.
- Caching resolved forges.

## Decisions

- **Location: `apps/web/src/lib/features/projects/server/project-forge.ts`** (brainstorm Alternative A). It implements the `ProjectForge` port structurally, depending on `Pick<ProjectService, "get">`, `Pick<ForgeConnections, "get">` and the two factories, so tests drive it with fakes.
- **Pure rule `connectionServes(repo, connection)`** in `projects/server/connection-serves.ts`: true only when `connection.forge === repo.forge` and `connection.host === repo.host`. It is a decision without IO, so it gets its own tests. The feature has no `domain/` folder today and the rule is one function over two foreign types (`ProjectRepo` from `@livespec/projects`, `Connection` from `@livespec/forge`); a separate file under `server/` keeps it pure without creating a new layer for one function.
- **Shared factory dispatch `forgeOf(factories, connection)`** in `projects/server/forge-of.ts`, used by `project-forge.ts` and `repository-search.ts` (replacing its private copy). One place decides which factory serves which forge kind.
- **Resolution order and outcomes** (each a `Result`, never a throw):
  1. `projects.get(id)` fails → `not-found` ("project <id> not found").
  2. `connections.get(settings.connection)` fails → `unavailable` ("the project's connection <ref> is not connected"). The connection store answers `not-found` for an unknown ref; from the caller's view the project's forge is unavailable, not the project missing, so the code is `unavailable`.
  3. `connectionServes` false → `unavailable` ("connection <ref> serves <forge>:<host>, not the project's <forge>:<host>").
  4. `forgeOf` fails → that error unchanged (a forge error code, for example `invalid` for a Gitea connection without base URL).
  5. Otherwise `{ forge, repo: { host, owner, name } }`; `repo` drops the `forge` kind to match `RepoRef`.
- **No logging in the adapter.** Callers already log failures (the effects dispatcher logs kind and key; the tool dispatcher audits the code). Reasons contain only ids, refs, forge kinds and hosts.
- **Composition: `ProjectForgeToken`** in `tokens.ts`, bound in `wire.ts` as `a.projectForge ?? createProjectForge({ projects: ProjectsToken, connections: ForgeConnectionsToken, factories: Github/GiteaForgeFactoryToken })`. `bindMcp` and `bindShapings` resolve the token instead of reading `a.projectForge`; `unavailableProjectForge` stays exported by `@livespec/mcp` (public entry, still used by tests) but the wiring no longer uses it. Resolving through the token means a wrapped project service (`wrapProjects`, dev fixtures) and fixture forge factories are honoured automatically.
- **Host equality is safe**: a project's `repo.host` is copied from `connection.host` when the project is added (`add-project.ts`), and both are URL authorities (host plus port for Gitea, `hostOf` in `@livespec/forge`), so plain string equality compares like with like.
- **No cache**: a changed connection setting applies at the next call; the cost is one SQLite read per call, negligible next to a forge HTTP call.

## Risks / Trade-offs

- [A project's connection was removed or never connected (e.g. a store copied from another machine)] → `unavailable` with the connection ref; the effects outbox keeps the effects `failed` and the start-up retry delivers them once the connection is back.
- [The connection setting points to an account on another host] → `unavailable` naming both hosts; deciding whether settings should refuse it is left open (brainstorm Open Questions).
- [Moving `forgeOf` changes `repository-search.ts`] → behaviour-preserving refactor covered by its existing tests (`tests/web/projects/repository-search.test.ts`).
- [Binding order: the token is bound where the forge tokens are, and resolved lazily by singletons in `bindMcp` / `bindShapings`] → registry bindings are lazy singletons, so resolution order follows use, not binding order.

## Migration Plan

None: no schema or data change. Deploying makes `read_forge` and the Shaping effects work; effects already `failed` in the outbox are retried at the next start by the existing start-up retry.

## Open Questions

None for the implementation. The business question on refusing a mismatched connection setting is recorded in brainstorm.md.
