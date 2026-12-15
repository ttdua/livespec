## Why

Shapings do not run in production: the session pool accepts Shaping sessions and the decider has a `shaping` work brief, but nothing opens a session when a Shaping becomes active. The decider also needs the work's content to size the session, and today a Shaping stores only the titles of its sources. Opening the session now, with a brief built from the content the router read, lets Shapings run and be sized on what they are about.

## What Changes

**Shaping sources carry content and tags**
- From: a source is an issue (number, version, title), a message (id, version) or a reference (ref, version).
- To: any source may also carry `content` (the issue body or message text, supplied by the caller, at most 20 000 characters) and `tags` (capability tags), stored with that source version and returned by `get`.
- Reason: the work brief and the work profile need them; the orchestrator already reads them when it routes (filled by #215).
- Impact: non-breaking; both fields optional; one `shapings` migration.

**Shaping sessions**
- New: activating a Shaping opens exactly one Shaping session (role `shaping`, read-only, in the project's main clone, no pack), idempotent per Shaping and generation, with the `shaping` work brief and a first `instruction` Input listing its title, sources with their content and related issues.
- New: approving or declining closes the Shaping session and the Shaping's running scouts.
- New: a Shaping session that fails or exits while the Shaping is active is replaced by the next generation, at most three failures in a row without a finished turn; a start gives a capped Shaping one more try.
- New: at start, every active Shaping without a live or pending Shaping session gets one.

Out of scope, tracked: orchestrator routing of issues and PRs by content and filling `content`/`tags` (#215); a production `ProjectForge` (#214).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `shaping`: *Opening a Shaping*, *Adding sources* and *Shaping list read* change: sources carry optional content and tags; `get` returns them, the list returns tags only.
- `session-pool`: adds *Shaping session source*, *Ensuring a Shaping session*, *Shaping session context*, *Shaping session failure cap* and *Closing a Shaping's sessions* beside *Main sessions for changes*.
- `composition-root`: adds *Shaping sessions wiring*, *Shaping sessions at start*, *Shaping session request*, *Shaping session work*, *Shaping session brief* and *Shaping session context text*.

## Impact

- `packages/shapings`: domain source type, validation, rows, migration, repository, reads, fakes.
- `packages/session-pool/src/server`: new `shaping-sessions.ts` exported from `./server`.
- `apps/web/src/lib/server/composition`: new Shaping session request builder and wiring; `compose.ts` start step.
- No new dependency; no UI; no change to the session pool's store schema.
