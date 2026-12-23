## Design Summary

Issue ttdua/livespec#216. A project's holders are its started changes and its queued or active
Shapings. Two commands must not run while a project has holders: switching its workflow pack and
deleting it. Today both read the holders first and write later, so work that becomes a holder in
between is missed. The pack then changes under running work, or a project with work in progress is
deleted.

This change makes the holder check and the write one atomic step for both commands. It implements
rule R2 of `docs/design/workbench/30-platform.md` §7. That table lists the rule's trigger, work that
becomes a holder without a user action, as not met. The orchestrator already opens Shapings on its
own when it routes a message, so the trigger is met and the table is corrected.

Behaviour after the change:

- **Pack switch:** a holder that appears at any moment before the switch is stored refuses it with
  `pack-switch-refused`, naming the holder. Nothing is stored and no event is published.
- **Project delete:** a holder that appears at any moment before the project is removed refuses the
  delete with `project-held` and today's message. Nothing is removed and no event is published.
- **Clone-failure cleanup:** still removes its project without a holder check.
- **Delete form:** a refusal shows its message. If the project is gone by the time the page is read
  again, the user is redirected to `/` and never sees a 404.

Existing requirements this change alters:

- `project-settings` › *Changing project settings*: the pack guard's answer holds at the moment the
  settings are stored.
- `project-settings` › *Removing a project*: removal refuses a held project. Removing a project
  without a holder check becomes a separate operation.
- `project-settings` › *Orchestrator model guard*: its order relative to the pack guard is restated.
  The outcome stays the same: the pack refusal wins.
- `workflow-packs` › *Pack switch guard*: the guard reads as part of storing the setting.
- `project-delete` › *Work in progress blocks the delete* and *Server refuses a held delete*: the
  check is part of the removal, and the case where the project is gone after a refusal is specified.
- `ui-connections-projects` › *Failed or cancelled clone removes the project*: it names
  `ProjectService.remove` today and will name the operation without a holder check.

Existing requirements it relies on without altering:

- `change-lifecycle` › *Change holder source* and `shaping` › *Shaping holder source*: what counts
  as a holder.
- `workflow-packs` › *Holder source port* and *Pack list read*.
- `ui-settings-library`: the `Workflow pack` section and its scenario *Refused switch keeps the pack*.

## Alternatives Considered

### Alternative A: The projects module is handed a holder reader bound to its own write
- **Approach**: The composition root, which knows every module, opens the write and gives the
  project commands a reader that sees the same state as the write.
- **Pros**: Closes the gap completely. Follows the pattern already used for Stuck and unit requests.
  The projects module learns nothing about changes, Shapings or packs.
- **Cons**: One more port, and the guard's contract changes for its implementer and its tests.
- **Why chosen**: See Agreed Approach.

### Alternative B: Make the project service generic over the whole app database
- **Approach**: The service carries the app's database type and passes its write to the guard, as the
  Shapings service does.
- **Pros**: Also closes the gap completely. No port that opens the write.
- **Cons**: The type parameter spreads through every project command, the app settings service that
  shares its dependencies, and their callers.
- **Why not chosen**: Same guarantee at a higher lasting cost.

### Alternative C: Keep a copy of the holders in the projects module
- **Approach**: Changes and Shapings record holders in a projects table that the commands read.
- **Pros**: The project commands read only their own tables.
- **Cons**: Needs a migration, a sync path and a rebuild path. A stale copy blocks or allows wrongly.
- **Why not chosen**: Breaks rule R8 (read the source instead of keeping a copy).

## Agreed Approach

Alternative A. It gives the full guarantee and keeps module boundaries as they are, without a
migration or a copy to keep in sync.

## Key Decisions

Agreed with the user:

- Alternative A.
- The opposite direction is out of scope and tracked in ttdua/livespec#325: change Start and Shaping
  open read the project before their own write. Until #325 is done, a delete that commits between
  that read and that write still leaves new work on a removed project.

Proposed in the discussion and accepted with it:

- Deleting checks holders by default. Removing without the check is a separate, explicitly named
  operation, `discard`, used only by the clone-failure cleanup and the dev fixture reset.
- A project that does not exist answers `project-not-found`, even if work still refers to its id.
  Today such a delete is refused as held.
- When several refusals apply to a settings change, the order stays: missing project, version
  conflict, pack refusal, model refusal.
- What the delete form does with each outcome is decided in a plain function with its own tests,
  including the untested case where the project is gone after a refusal.
- Both races are tested against real SQLite, with a holder stored between the point where the check
  runs today and the write.

Unchanged: what counts as a holder, the messages and codes the user sees, the disabled controls on
the settings page, the database schema, and the files and other modules' data that a delete keeps.

No new journey is needed. The user-visible scenarios keep their behaviour and their recorded
journeys, and the race cannot be produced through the UI.

## Open Questions

None.
