## Design Summary

**Intent.** An active Shaping gets its Shaping agent session in the session pool, so Shapings run in production. Today the pool accepts Shaping sessions (subject `shaping`, role `shaping`, generation) and the decider has rules and a work brief kind for them, but nothing opens one: only the change main session has an opener (`poolMainSessions`, `main-session-request.ts`), and `shaping.activated` is consumed only by usage.

**What a Shaping session receives, and why.** Two different inputs leave the Shaping when its session opens; neither is the shaping brief, which is the agent's output (`submit_shaping_brief`, unchanged here).

| Input | Read by | Used for | Content |
|---|---|---|---|
| Work brief (`decider-rules` › *Work brief*, kind `shaping`) | the decider, once at launch | choosing tier, model and effort; tier and model are then fixed for the whole Shaping session, so this is the only chance to size it | title, sources (title and body), related issues, bounded |
| First Input (`instruction`) | the Shaping agent | starting the investigation | title, sources with their content, related issues |

The decider sizes tier by capability needed (depth, novelty, ambiguity, breadth; `decider-work-brief` #171). Titles alone rarely tell a typo from a cross-service redesign; the body of the issue or the text of the message does. Source tags feed the Shaping's work profile (`decider-rules` › *Work profiles*: "plus the tags of its sources"), which drives the model fit.

**Where the content comes from.** The orchestrator reads an issue, a PR or a message before it routes it (routing skill: `read_forge`, `read_item`, `search_project` before every decision) and classifies it. It is the natural supplier of a source's content and tags when it opens a Shaping or adds a source. The Shaping therefore accepts, per source, an optional content snapshot (issue body or message text) and optional capability tags from the caller, stored with the source version; it never calls the forge itself. Making the orchestrator route issues and PRs by content and fill these fields is tracked in #215; a production `ProjectForge` (needed by `read_forge`) in #214. Until then sources carry no content or tags, and the session still opens, with a thinner brief.

**Lifecycle the owner sees.**
- Activating a Shaping (opened active, activated from the queue, or found active without a live session at start) opens exactly one Shaping session; repeating the activation or restarting opens no second one.
- The session works read-only in the project's main clone.
- The launch decision request of that session carries the Shaping's work brief; the session's first Input lists the sources and references.
- Approving or declining the Shaping closes its session and any running scout of that Shaping.
- A session that fails or whose agent exits while the Shaping is active is replaced by the next generation, which takes over its unread Inputs; after three failures in a row with no finished turn, no further replacement is opened until the next start, and an error is logged.

**Goals.** Shapings run in production; one session per Shaping and generation; the decider sees the work's content; the agent starts with its sources.
**Non-goals.** The Shaping agent's tools (#39) and prompts (`role-prompts`); routing chat or issues to a Shaping (#44, #215); the production `ProjectForge` (#214); PRs from outside the app (backlog after v1).
**Anti-goals.** A second live session for one Shaping; a failing agent reopened without end; the `shapings` package calling the forge; storing in the Shaping what the pool already stores (its sessions).

**Existing requirements altered.**
- `shaping` › *Opening a Shaping* and *Adding sources*: a source may carry an optional content snapshot and optional capability tags, stored with its version. Validation, idempotency and the version rules stay as specified.
- `shaping` › *Shapings service surface* / reads: `get` returns each source's content and tags.
- `session-pool`: a new requirement *Shaping sessions* beside *Main sessions for changes*; *Opening a session* and *Slot use* already cover the Shaping subject, generation and tier, and stay unchanged.

## Alternatives Considered

### Alternative A: Read the issue body from the forge when the session opens
- **Approach**: the session opener calls `ProjectForge.getIssue` for each issue source, best effort with a timeout.
- **Pros**: no change to the Shaping aggregate.
- **Cons**: a message source still has no text; the read repeats at each open; the brief may not match the source version the Shaping holds; production has no `ProjectForge` yet.
- **Why not chosen**: the orchestrator already reads the content to route it; storing what it read with the source version is cheaper and consistent.

### Alternative B: The Shaping aggregate stores its session and generation (as a Change does)
- **Approach**: add session id and generation to the Shaping with `ensureSession`/`replaceSession` commands.
- **Pros**: symmetric with the change main session.
- **Cons**: a migration, ports and commands to store what the pool already stores; no Shaping business rule depends on the session id.
- **Why not chosen**: the pool's sessions per subject and its unique `(subject, role, generation)` key already give idempotency and the current generation.

### Alternative C: The session pool subscribes to Shaping events itself
- **Approach**: `session-pool` listens to `shaping.*` and opens and closes sessions on its own.
- **Pros**: fewest files.
- **Cons**: the pool would read Shapings, build their briefs and know their lifecycle, crossing the boundary of a package that only knows sessions.
- **Why not chosen**: wrong ownership.

## Agreed Approach

An application-level coordinator, with the pool as the source of truth for sessions (rejecting B and C), and source content and tags supplied by the caller and stored with the Shaping's sources (rejecting A). The coordinator opens, closes and replaces Shaping sessions from Shaping and session events and once at start, builds the work brief and the first Input from the stored Shaping, and leaves the Shaping aggregate unaware of sessions. Owner-approved in the brainstorm (2026-12-15).

## Key Decisions

1. Work brief = decider input; shaping brief = agent output; first Input = agent input. This change builds the first two inputs only.
2. Content and tags come from the caller (orchestrator), never from a forge call inside `shapings`; both optional.
3. Out of scope work is tracked: #215 (orchestrator routes issues and PRs by content and fills content and tags), #214 (production `ProjectForge`).
4. One Shaping session per Shaping and generation; repeated activation and restart open none twice.
5. Read-only session in the project's main clone, without a workflow pack (packs have phases for changes only).
6. Close on approve or decline, including running scouts of the Shaping.
7. Replace on failure with the next generation, at most three failures in a row without a finished turn; a restart is a new try.
8. The pool keeps the sessions; the Shaping aggregate stores no session id or generation.

## Open Questions

- None for the owner. Bounds of the stored content and of the first Input text, and the exact failure-count rule, are settled in `design.md`.
