## Why

The running app never gets a `ProjectForge`: production `compose()` passes none, so the wiring falls back to the unavailable adapter. Every `read_forge` call of every agent session and every Shaping forge effect (labels and one comment after approval) answers `unavailable`, although the forge connections and the GitHub and Gitea factories already exist. Agents have no forge token and must read the forge through the app, and an approved Shaping must reach its issues, so this blocks real use and `orchestrator-forge-routing` (#215).

## What Changes

**Project forge resolution (new)**
- A production project forge resolves a project's forge from the project's repository and its `connection` setting, through the forge connections and the GitHub and Gitea factories, at every call (no cache).
- The connection serves the project only when its forge kind and host equal the repository's; otherwise, or when the connection is not connected, the answer is `unavailable` with a reason. An unknown project is `not-found`; factory errors keep their forge error code. Reasons never carry a token or a body.

**Composition root default project forge**
- From: when no project forge is passed to the wiring, `read_forge` and the Shaping effect handlers answer `unavailable`.
- To: when none is passed, the wiring binds the production project forge once, and both the shared read tools and the effects dispatcher use that binding; a passed project forge still replaces it.
- Reason: give production a working forge for agents and approved Shapings.
- Impact: non-breaking; tests that passed a project forge keep theirs.

## Capabilities

### New Capabilities
- `project-forge`: resolving the forge and repository of a project from its connection setting, and the outcomes when the connection cannot serve it.

### Modified Capabilities
- `composition-root`: the Composition root requirement binds the production project forge as the default instead of an unavailable one, and its "Unwired project forge answers unavailable" scenario is replaced.

## Impact

- `apps/web/src/lib/features/projects/server/`: new project forge, and the factory dispatch by forge kind shared with `repository-search.ts`.
- `apps/web/src/lib/server/composition/`: a `ProjectForgeToken`, bound in `wire.ts` and resolved by `wire-mcp.ts` and `wire-shapings.ts`.
- Tests: `tests/web/projects/` (resolution outcomes) and `tests/web/composition/wire.test.ts` (a composed app with fake forge factories answers `read_forge` and writes the Shaping label and comment; a project without a connection answers `unavailable`).
- No new dependency, no schema change, no public API change of a package.
