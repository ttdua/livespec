## Design Summary

Give the running app a real `ProjectForge`, so `read_forge` (every agent session) and the Shaping forge effects (labels and one comment per issue after an approved Shaping) reach the project's forge in production instead of always answering `unavailable`. It also unblocks `orchestrator-forge-routing` (#215).

Business grounding (design docs and living specs):

- Agents have no forge token; they read the forge only through the application (`01-workflow.md` › Agents cannot push, `30-platform.md` › Shared read tools).
- Every forge write uses the user's connected account, and only after the user approved the step that causes it (`01-workflow.md` §12 Forge). The Shaping already enqueues its effects only in the approving transaction (`shaping` › No forge write before approval, Forge effects on approval).
- A Project holds its repository (`forge`, `host`, `owner`, `name`) and the project setting `connection`, an opaque reference that `project-settings` does not check. Only adding a project checks that the connection reaches the repository (`add-project.ts`), and the connection can be changed later. So the forge of a project must be resolved when it is used, and the rule "the connection serves the repository's forge and host" must hold at that time.
- `ProjectForge` is a port the consumer declares (`@livespec/mcp`, mirrored by `ShapingForge`); `@livespec/projects` must not know the forge (dependencies point inward).

Existing requirements involved:

- `composition-root` › the composition root requirement: "The status reader and the project forge used by the shared read tools are adapters passed to the wiring; when none is passed, the wiring MUST bind ones that answer every read with `failed` and code `unavailable`", its "Unwired project forge answers unavailable" scenario, and the effects outbox handlers "over the project forge adapter (absent → handlers that fail with `unavailable`)". **This change alters that requirement**: when no project forge is passed, the wiring binds the production project forge.
- `mcp-server` › Forge reading tool: unchanged; forge errors are still answered as `failed` with the forge error code.
- `shaping` › Forge effects on approval: unchanged; a handler fails (the outbox retries) when the forge returns an error.
- `project-settings` › `connection` stays an opaque reference; no new check on settings changes.

Goals: a connected project answers `read_forge` and gets its Shaping labels and comment; a project whose connection cannot serve it answers `unavailable` with a reason, never a crash.
Non-goals: routing issues and PRs in the orchestrator (#215); validating `connection` when project settings change.
Anti-goals: any token or body in a log or error message; a cache that keeps serving an old connection after the setting changed.

## Alternatives Considered

### Alternative A: Project forge in the `projects` feature
- **Approach**: `apps/web/src/lib/features/projects/server/project-forge.ts`, next to `repository-search.ts`, `clone-url.ts` and `run-clone-job.ts`, which already own the project ↔ connection ↔ forge knowledge. A pure rule says whether a connection serves a repository; the factory dispatch by forge kind is shared with the repository search. The composition root only binds it.
- **Pros**: the owner of the knowledge holds the rule; the factory dispatch is not duplicated; the composition root stays thin; one binding serves MCP, Shapings and #215.
- **Cons**: a small refactor of `repository-search.ts`.

### Alternative B: Adapter in the composition root
- **Approach**: `apps/web/src/lib/server/composition/project-forge.ts`, like `shapings-adapters.ts`.
- **Pros**: follows the existing bridge pattern.
- **Cons**: a business rule (the connection serves the repository) lives in the composition root; the factory dispatch is duplicated.
- **Why not chosen**: puts domain knowledge where only wiring should be.

### Alternative C: In `@livespec/forge`
- **Approach**: a `forRepo(repo, accountRef)` service in the forge package.
- **Pros**: reusable outside the web app.
- **Cons**: still needs glue that reads the Project; the forge package would learn about projects, against the dependency direction.
- **Why not chosen**: wrong dependency direction and no real reuse.

## Agreed Approach

Alternative A, approved by the user: the `projects` feature owns the production `ProjectForge`; the composition root binds it once as the default and both the MCP shared read tools and the Shaping effects dispatcher use that one binding. A `projectForge` adapter passed to the wiring still overrides it for tests.

## Key Decisions

- Resolve per call, no cache: a changed `connection` setting takes effect at the next read; tokens are already cached by the token source.
- The connection serves the repository only when its forge kind and host equal the repository's.
- Outcomes are values, never exceptions: unknown project → `not-found`; connection not connected → `unavailable` with a reason naming the connection reference; connection on another forge or host → `unavailable` with a reason naming both hosts; a factory error keeps its forge error code.
- The adapter logs nothing; reasons name only references and hosts, never tokens or bodies.
- Glossary: no new term; Project, connection, Shaping, forge effect are used as in the design docs.

## Open Questions

- Open business rule, not decided here: should changing a project's `connection` setting to one that does not serve the repository be refused at once? This change only answers `unavailable` at use; refusing it would be a separate `project-settings` change.
