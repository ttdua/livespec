## Design Summary

Source: issue ttdua/livespec#61 and `30-platform.md` §4 (What a pack defines, Core check catalog, Switching a project's workflow, Which pack a change uses, Tables). Scope, decisions and acceptance criteria are settled; the issue lists no open questions, so this brainstorm confirms the design and records how it fits the merged capabilities.

What the change gives the workbench:

- **Pack contract**: a manifest describing phases (each with one of the five phase kinds `specify`, `plan`, `build`, `review`, `ship`), gates (`human`, `self`, `escalating`), checks, loops and limits, skills per role and phase, subagent policy and prompt fragments.
- **Core check catalog**: the twelve check names and the phase kinds each may appear in. This change owns names and kinds only; the owning changes run the checks.
- **Loader and validator**: an invalid manifest is refused with every problem listed by field path; a check outside the catalog or in a disallowed phase kind is refused.
- **Immutable pack versions**: a stored version holds the parsed manifest and a skills snapshot and never changes after install.
- **Bundled `agent-skills` pack** (addyosmani/agent-skills at a pinned commit) is the default and must load and validate. pi-livespec `src/packs/agent-skills.yaml` is the starting point, reduced to what this contract defines (pi-livespec-only parts such as `decisions` and `init` are not part of the v1 contract).
- **Pin resolution**: the project's `workflowPack` setting resolves to the pack's current version, for the pin that `change-lifecycle` takes at Start and `shaping` takes at open.
- **Pack switch guard**: switching a project's pack is refused while any started, unclosed change or open Shaping holds it, naming the holders. Holders come from a holder-source port; an in-memory fake serves until `change-lifecycle` and `shaping` provide theirs.
- **UI reads**: one call returns packs with their versions and holders (`30-platform.md` §1b).

How it touches existing specs:

- `project-settings`: the settings change gains the switch guard. This alters the requirement "Changing project settings" (a `workflowPack` change can now be refused), so it is a MODIFIED requirement in a delta.
- `skill-library`: its `PackSkills` port (requirement "Pack skills port") gets its real adapter here; the composition root stops binding `emptyPackSkills`. The port itself does not change.
- `domain-contracts`: phase kinds and session roles are reused as they are; nothing there changes.
- `sqlite-store` and `composition-root`: used as they are (module migrations, transactions, binding in the root).

## Alternatives Considered

### Alternative A: Separate `@livespec/packs` package, guard injected into project settings
- **Approach**: a new package owns the manifest, catalog, loader, versions, resolution, holder-source port and reads; `@livespec/projects` defines a small guard port that its settings change calls, and the packs package implements it.
- **Pros**: matches the issue ownership split; keeps the dependency direction projects ← packs free of cycles; later packs and holder sources plug in without touching projects.
- **Cons**: one more package and one more port to wire.
- **Why not chosen**: chosen (see Agreed Approach).

### Alternative B: Put packs inside `@livespec/projects`
- **Approach**: add manifest, versions and guard directly to the projects package.
- **Pros**: no new port, guard is a plain function call.
- **Cons**: mixes a pack domain (parsing, catalog, skills snapshot) into the Project aggregate; `change-lifecycle`, `role-prompts` and `ui-settings-library` would depend on all of projects to read packs.
- **Why not chosen**: breaks the single-responsibility split and widens every downstream dependency.

### Alternative C: Guard as an event-driven check after the switch
- **Approach**: allow the settings change, then react to `project.settings-changed` and revert if a holder exists.
- **Pros**: no change to the projects service.
- **Cons**: the switch is briefly visible, reverting loses history integrity, and the acceptance criterion says the switch is refused.
- **Why not chosen**: cannot meet "refused while a holder exists, naming it".

## Agreed Approach

Alternative A. A new workspace package `@livespec/packs` implements the contract, catalog, loader and validator, immutable versions in SQLite through a module migration, the bundled `agent-skills` pack, pin resolution, the holder-source port with an in-memory fake, the list read, and the real `PackSkills` adapter. `@livespec/projects` gets a guard port consulted before a `workflowPack` change is stored. The composition root binds the real adapters.

## Key Decisions

- The issue's scope, out-of-scope list and acceptance criteria are confirmed unchanged.
- The pack switch is refused by the same settings change that would store it, so a refused switch stores nothing, appends no history and publishes no event, like other refused inputs.
- A switch to a pack id that is not installed is also refused by the same guard (the setting must name a real pack).
- Versions are immutable: reinstalling unchanged content creates nothing; changed content creates a new version, and the pack's "current version" is its newest.
- Holder naming covers both kinds (changes and Shapings), each from its own source, so a later source needs no change here.
- **Packs are updatable.** Updating a pack from its source (for the bundled pack, a newer pinned commit) installs a new immutable version; versions already pinned by changes and Shapings stay untouched.
- **Breaking-update rule.** An update is refused as breaking when the new skills snapshot lacks a skill that the manifest's phases, roles or subagent policy reference (the current core flow). Skills the manifest does not reference may disappear freely. A refused update names the missing skills and installs nothing. This is an addition to the issue's scope (the issue only lists immutable versions); it mirrors the update-from-source behaviour of `skill-library`.
- Only `agent-skills` ships; other packs use the same contract later.

## Open Questions

None. Implementation-level choices (manifest format, table layout, error codes, guard port shape) go to `design.md`.
