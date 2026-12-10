## Design Summary

Issue ttdua/livespec#107 is settled; the issue lists no open questions, so this brainstorm confirms the design and records the points the issue leaves implicit.

Today adding a project runs one long `git clone` with no feedback and no way to stop it. This change makes the clone observable and cancellable, so `ui-connections-projects` (#50) can show a live progress bar and a Cancel button:

- the git adapter reports clone phase and percent while it runs;
- the caller can cancel; a cancelled clone leaves no directory behind;
- the workspace service publishes `project.clone-progress` (throttled) and `project.clone-finished` to the event bus, and both join the domain event catalog.

Existing requirements involved (living spec `repo-workspace`, plus the `GitPort` and event catalog requirements of `domain-contracts`):

- *Clone with per-call credentials*: unchanged; progress and cancel MUST NOT leak the token (stderr progress lines are parsed, never logged raw).
- *Reuse of an existing clone*: a reused clone does not clone, so it publishes no progress.
- *Workspace serialisation per clone* and *Workspace observability*: the clone still runs inside the per-clone queue and the `repo.openProject` span.
- *Git CLI adapter* and the `GitPort` contract suite: gain progress and cancel cases; `InMemoryGit` gains matching hooks.
- This change **adds** to specified behaviour and alters one signature (`GitPort.clone` gets an optional fourth argument); nothing specified is silently re-decided. The event catalog count (30 types) in `domain-contracts` grows to 32, which is a consequence, not a new decision.

## Alternatives Considered

### Alternative A: Callback and signal on `clone`, service publishes events
- **Approach**: `clone(url, dir, auth, { signal, onProgress })`; `ProjectClones` throttles and publishes events.
- **Pros**: matches the issue; the port stays free of the event bus; reuses the Verify throttle pattern.
- **Cons**: the service needs a bus, clock and id source it did not have.
- **Why not chosen**: this is the chosen approach.

### Alternative B: The git adapter publishes events itself
- **Approach**: the adapter gets the bus and emits the events.
- **Pros**: no callback plumbing.
- **Cons**: breaks the port boundary (adapter would know domain events and project ids); the fake could not share the behaviour.
- **Why not chosen**: violates ports-and-adapters.

### Alternative C: Return an async iterator of progress from `clone`
- **Approach**: `clone` returns a stream plus a final result.
- **Pros**: no callbacks.
- **Cons**: changes the return type for every caller and fake; cancel still needs a signal.
- **Why not chosen**: larger breaking change for no gain.

## Agreed Approach

Alternative A. Cancel and progress are optional, so existing callers and tests are unaffected. Throttling and event publication live in `ProjectClones`, the only place that knows the project; the adapter only parses and reports.

## Key Decisions

- Progress is a `{ phase, percent }` value; phases are the ones git prints (`receiving`, `resolving`, plus a leading `counting` for the pre-transfer phases). Percent is 0 to 100 and the last event of a successful clone is 100.
- At most one `project.clone-progress` per 250 ms; a newer pending value is flushed before `project.clone-finished`, and the 100 % event is always delivered on success.
- `project.clone-finished` carries `outcome`: `succeeded`, `failed` or `cancelled`. A cancelled clone removes the partial directory (only if the clone created it, as today) and returns an error. The issue scopes the change to `repo-workspace` only, so `GitErrorCode` stays closed: a cancel is `failed` with `details.cancelled = true`, and `ProjectClones` reads that flag to choose the outcome. Recommended; adding a `cancelled` code would need a `domain-contracts` delta.
- Cancel kills the git process (SIGTERM, then SIGKILL after a grace period, as the runner does for timeouts).
- `RepoRef` has no `ProjectId`, so `openProject` takes an optional `events: { projectId, signal }` in its options. Events are published only when the caller passes the project id (the catalog events carry `projectId`); a caller without one clones silently, as today.
- Events publish after the work, never inside git calls, and a failing bus is logged, never thrown (existing `publishAfterCommit`).
- The service takes the bus, clock and id source as new optional dependencies; the composition root wiring belongs to the later UI change and is out of scope.
- Out of scope, as the issue says: the add-project screen.

## Open Questions

None. The design is settled; the issue lists no open questions.
