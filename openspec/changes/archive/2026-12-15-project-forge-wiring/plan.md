# Project Forge Wiring Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`project-forge`, `composition-root`) and `design.md`.

**Goal:** Bind a production `ProjectForge`, resolved from each project's connection setting, so `read_forge` and the Shaping forge effects reach the project's forge.

**Architecture:** The `projects` feature owns the project forge (`projects/server/project-forge.ts`) over `ProjectService.get`, `ForgeConnections.get` and the GitHub/Gitea factories, with a pure `connectionServes` rule and a shared `forgeOf` dispatch. The composition root binds it once under `ProjectForgeToken` (a passed `projectForge` adapter overrides it); `bindMcp` and `bindShapings` resolve that token.

**Tech Stack:** TypeScript, Bun (`bun test`), `@livespec/di` registry, `@livespec/contracts` `Result`/`domainError`, `InMemoryForge` fake.

## Global Constraints

- Bun only; exact versions; no new dependency, no schema change.
- Code, comments and commits in English; TDD (failing test first).
- `#lib` imports inside `apps/web`; tests import app sources by relative path like the existing `tests/web/**` files.
- Outcomes are `Result` values, never throws; the project forge never logs; no token or forge body in any message.
- No lint suppression (`lint/exceptions.json` untouched).

## Review Focus

- A project whose `connection` setting names a ref no longer stored (account disconnected, store copied) → `unavailable` naming the ref, never `not-found` (which would read as "project missing"). Pinned in Task 1 test "connection not connected".
- A connection on the right forge kind but another host (GHE vs github.com) → `unavailable`, factory not called. Pinned in Task 1.
- Changing the connection setting after a first resolution → next call uses the new connection (no cache). Pinned in Task 1.
- The Shaping retry-at-start test (`withForge: false`) now fails through the real adapter (`conn-1` not connected) instead of `unavailableProjectForge`; it must stay green. Checked in Task 2 Step 6.
- Dev fixture (`wrapProjects`, fixture `forgeFactories`) must keep composing: the token resolves the wrapped project service and the fixture factories. Checked by `tests/web/dev-fixture/fixture-modes.test.ts` in Task 2 Step 6.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `forgeOf` | new | `forgeOf(factories: ForgeFactories, c: Connection): Result<ForgePort, DomainError<ForgeErrorCode>>` in `projects/server/forge-of.ts`; `type ForgeFactories = { github: GithubForgeFactory; gitea: GiteaForgeFactory }` exported from the same file | no |
| `connectionServes` | new | `connectionServes(repo: ProjectRepo, c: Pick<Connection, "forge" \| "host">): boolean` in `projects/server/connection-serves.ts` | no |
| `ProjectForgeDeps` | new | `{ projects: Pick<ProjectService, "get">; connections: Pick<ForgeConnections, "get">; factories: ForgeFactories }` | no |
| `createProjectForge` | new | `createProjectForge(d: ProjectForgeDeps): ProjectForge` (`ProjectForge` from `@livespec/mcp`) in `projects/server/project-forge.ts` | no |
| `ProjectForgeToken` | new | `token<ProjectForge>("ProjectForge")` in `composition/tokens.ts` | no |
| `bindMcp` | modified | `bindMcp(registry: Registry, a: Pick<AppAdapters, "statusReader">): Registry` (drops `projectForge` from the pick) | no |
| `ShapingAdapters` | modified | drops `projectForge?: ProjectForge` | no |
| `AppAdapters.projectForge` | modified | same type; doc: "Absent → the production project forge over the project's connection." | no |

---

## Task 1: Project forge in the projects feature — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/features/projects/server/forge-of.ts`, `apps/web/src/lib/features/projects/server/connection-serves.ts`, `apps/web/src/lib/features/projects/server/project-forge.ts`
- Modify: `apps/web/src/lib/features/projects/server/repository-search.ts`
- Test: `tests/web/projects/connection-serves.test.ts`, `tests/web/projects/project-forge.test.ts`; existing `tests/web/projects/repository-search.test.ts`

**Interfaces:**
- Consumes: `ProjectService.get(id): Async<Project, "project-not-found">` (`@livespec/projects`), `ForgeConnections.get(ref): Async<Connection, ForgeErrorCode>`, `GithubForgeFactory`/`GiteaForgeFactory.forConnection(c)` (`@livespec/forge`), `ProjectForge` (`@livespec/mcp`).
- Produces: `forgeOf`, `ForgeFactories`, `connectionServes`, `createProjectForge`, `ProjectForgeDeps` (see Contracts).

- [ ] **Step 1: Refactor `forgeOf` out of `repository-search.ts`**
  Move the private `forgeOf` into `forge-of.ts` with the Contracts signature and export `ForgeFactories`; `repository-search.ts` `Deps.factories` uses `ForgeFactories` and calls `forgeOf(d.factories, connection.value)`.
  Run: `bun test tests/web/projects/repository-search.test.ts` → all pass.

- [ ] **Step 2: Write failing tests for `connectionServes`** in `tests/web/projects/connection-serves.test.ts`:
  - `"a connection on the repository's forge and host serves it"`: repo `{ forge: "github", host: "github.com", owner: "acme", name: "api" }`, connection `{ forge: "github", host: "github.com" }` → `true`.
  - `"a connection on another host does not serve it"`: connection host `ghe.example` → `false`.
  - `"a connection of another forge kind does not serve it"`: connection `{ forge: "gitea", host: "github.com" }` → `false`.
  Run: `bun test tests/web/projects/connection-serves.test.ts` → FAIL (module missing).

- [ ] **Step 3: Implement `connectionServes`** (equality of `forge` and `host`). Run the test → PASS.

- [ ] **Step 4: Write failing tests for `createProjectForge`** in `tests/web/projects/project-forge.test.ts`. Fixture: a `projects.get` fake over a mutable map of `Project`-shaped values (only `id`, `repo`, `settings.value.connection` are read; build each as a complete `Project` literal in a helper, no cast), a `connections.get` fake over a map of `Connection`s (unknown ref → `err(domainError("not-found", …))`), and factories that record the connection they were called with and return a distinct `InMemoryForge` per forge kind. Tests (names = scenario names):
  - `"Connected GitHub project"`: project `p1`, repo `github.com/acme/api`, connection `github:github.com:octo` stored → `ok`, `forge` is the GitHub factory's forge, `repo` equals `{ host: "github.com", owner: "acme", name: "api" }` (no `forge` key), GitHub factory called with that connection.
  - `"Connected Gitea project"`: repo on `gitea`/`git.example`, connection `gitea:git.example:work` (forge `gitea`, host `git.example`, `baseUrl` set) → the Gitea factory's forge.
  - `"Changed connection applies at the next call"`: resolve once, change `settings.value.connection` to `github:github.com:other` (stored, same host), resolve again → the GitHub factory's last call got `other`.
  - `"Connection not connected"`: connection `github:github.com:gone` not stored → `!ok`, `error.code === "unavailable"`, `error.message` contains `github:github.com:gone`.
  - `"Connection on another host"`: stored GitHub connection on `ghe.example` → `unavailable`, message contains `github:github.com` and `github:ghe.example`, no factory call recorded.
  - `"Connection of another forge kind"`: Gitea connection on `github.com` for a GitHub repo → `unavailable`, no factory call.
  - `"Unknown project"`: `projects.get` fails with `project-not-found` → `error.code === "not-found"`.
  - `"Factory failure keeps its code"`: Gitea factory returns `err(domainError("invalid", "no base URL"))` → `error.code === "invalid"`.
  - `"Composed messages name only references and hosts"`: for the not-found, not-connected and mismatch outcomes, the message matches only the exact strings of Step 5 (assert equality), so no token or body can appear.
  Run: `bun test tests/web/projects/project-forge.test.ts` → FAIL (module missing).

- [ ] **Step 5: Implement `createProjectForge`** per design.md › Resolution order: `projects.get` → `connections.get(project.settings.value.connection)` → `connectionServes` → `forgeOf` → `ok({ forge, repo: { host, owner, name } })`. Messages exactly:
  - not-found: `` `project ${id} not found` ``
  - not connected: `` `the project's connection ${ref} is not connected` ``
  - mismatch: `` `connection ${ref} serves ${c.forge}:${c.host}, not the project's ${repo.forge}:${repo.host}` ``
  No logging; no try/catch (ports return `Result`).
  Run: `bun test tests/web/projects/` → all pass.

- [ ] **Step 6: Commit**
  ```bash
  git add apps/web/src/lib/features/projects/server/{forge-of,connection-serves,project-forge,repository-search}.ts tests/web/projects/{connection-serves,project-forge}.test.ts
  git commit -m "feat(projects): resolve a project's forge from its connection (#214)"
  ```

---

## Task 2: Composition root binds the project forge — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `apps/web/src/lib/server/composition/tokens.ts`, `apps/web/src/lib/server/composition/wire.ts`, `apps/web/src/lib/server/composition/wire-mcp.ts`, `apps/web/src/lib/server/composition/wire-shapings.ts`
- Test: `tests/web/composition/wire.test.ts`

**Interfaces:**
- Consumes: `createProjectForge`, `ForgeFactories` (Task 1); `ProjectsToken`, `ForgeConnectionsToken`, `GithubForgeFactoryToken`, `GiteaForgeFactoryToken`.
- Produces: `ProjectForgeToken`; modified `bindMcp` and `ShapingAdapters` (Contracts).

- [ ] **Step 1: Write failing composition tests** in `tests/web/composition/wire.test.ts`:
  - In the MCP describe, add a local helper `wireDefaultForge(db)` next to `wire` (~line 920) that keeps the `fakeForgeAdapters()` handle, passes `forgeFactories` over one `InMemoryForge` holding repo `github.com/acme/api` and issue #1, no `projectForge`, and ensures app settings `"/home/u"`; it returns `{ app, gh, forge }`. Each test calls `read_forge` with `{ ...mainBinding, projectId: added.value.id }`.
  - Rewrite "Unwired project forge answers unavailable" (~line 970): wire with fakes (no `projectForge`), migrate with `MODULES`, ensure app settings, add a project `p`-whatever with `connection: "github:github.com:gone"` (never connected), call `read_forge` `{ item: "issue", number: 1 }` with a `main` binding whose `projectId` is the added project's id → `{ outcome: "failed", code: "unavailable" }`, the result message contains `github:github.com:gone`, audit count 1.
  - Add `"Default project forge reads the connected project's issue"`: through `wireDefaultForge`, `gh.setAccounts([{ host: "github.com", user: "octo" }])`, `connections.connect("github:github.com:octo")`, add the project with that connection → `read_forge` answers `outcome: "ok"` with issue number 1.
  - In the Shaping outbox describe (~line 1290): extend `setup` with an option `defaultForge?: true` that keeps the `fakeForgeAdapters()` handle (today built inline), passes no `projectForge`, passes `forgeFactories` over the fixture `InMemoryForge`, makes the project's connection ref a variable (today hard-coded `conn-1`), sets the `gh` account `github.com`/`octo`, connects `github:github.com:octo` before adding the project, and adds the project with that connection. Add `"Default project forge carries the Shaping effects"`: `approvable` → approve as user → `EffectDispatcherToken.runDue()` → issue #1 labels `[livespec:<created name>]`, one comment.
  Run: `bun test tests/web/composition/wire.test.ts` → the three tests FAIL (read_forge answers the unavailable adapter's generic message / effects fail).

- [ ] **Step 2: Add `ProjectForgeToken`** to `tokens.ts` (Contracts shape) next to the forge tokens.

- [ ] **Step 3: Bind it in `wire.ts`** after `GiteaForgeFactoryToken`: `singleton((r) => a.projectForge ?? createProjectForge({ projects: r.resolve(ProjectsToken), connections: r.resolve(ForgeConnectionsToken), factories: { github: r.resolve(GithubForgeFactoryToken), gitea: r.resolve(GiteaForgeFactoryToken) } }))`. Update the `AppAdapters.projectForge` doc comment (Contracts).

- [ ] **Step 4: Resolve the token in `wire-mcp.ts` and `wire-shapings.ts`**: `projectForge: r.resolve(ProjectForgeToken)` and `shapingForgeOf(r.resolve(ProjectForgeToken))`; drop `projectForge` from the `bindMcp` pick and from `ShapingAdapters`; remove the now-unused `unavailableProjectForge` imports and the `ProjectForge` type import in `wire-shapings.ts`; add `ProjectForgeToken` to the `./tokens.ts` imports of both files. In `wire.ts` import `ProjectForgeToken`, `createProjectForge` and `ForgeFactories`, and type `AppAdapters.forgeFactories` as `ForgeFactories` (removes the duplicate inline type). Update the `bindMcp` doc comment to "an unwired status reader answers `unavailable`".

- [ ] **Step 5: Run the composition tests** → `bun test tests/web/composition/wire.test.ts` all pass, including "Failed forge effects are retried at the next start" and "approved Shaping reaches the forge through the outbox".

- [ ] **Step 6: Full gate** → `bun run check` passes (typecheck, lint, format, test, build); in particular `tests/web/dev-fixture/fixture-modes.test.ts` and `tests/web/composition/clone-wiring.test.ts`.

- [ ] **Step 7: Commit**
  ```bash
  git add apps/web/src/lib/server/composition/{tokens,wire,wire-mcp,wire-shapings}.ts tests/web/composition/wire.test.ts
  git commit -m "feat(web): bind the production project forge in the composition root (#214)"
  ```

---

## Scenario → test

- project-forge › Connected GitHub project → `tests/web/projects/project-forge.test.ts` "Connected GitHub project"
- project-forge › Connected Gitea project → same file "Connected Gitea project"
- project-forge › Changed connection applies at the next call → same file "Changed connection applies at the next call"
- project-forge › Connection not connected → same file "Connection not connected"
- project-forge › Connection on another host → same file "Connection on another host" (+ `connection-serves.test.ts` "a connection on another host does not serve it")
- project-forge › Connection of another forge kind → same file "Connection of another forge kind" (+ `connection-serves.test.ts`)
- project-forge › Unknown project → same file "Unknown project"
- project-forge › Factory failure keeps its code → same file "Factory failure keeps its code"
- project-forge › Composed messages name only references and hosts → same file "Composed messages name only references and hosts"
- composition-root › Default project forge reads the connected project's issue → `tests/web/composition/wire.test.ts` same name
- composition-root › Unwired project forge answers unavailable → `tests/web/composition/wire.test.ts` same name (rewritten)
- composition-root › Default project forge carries the Shaping effects → `tests/web/composition/wire.test.ts` same name
- composition-root › every other scenario of "Composition root" → unchanged existing tests in `tests/web/composition/`
