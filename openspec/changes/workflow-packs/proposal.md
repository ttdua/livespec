## Why

The workbench needs a method layer on top of the core: phases, gates, checks, loops and skills must come from a replaceable workflow pack, not from code. Changes and Shapings pin an immutable pack version, so later pack updates never alter a running change. Without this, `change-lifecycle`, `role-prompts` and the settings UI have nothing to read, and a project can switch packs under running work.

## What Changes

- New package `@livespec/packs`: manifest contract, core check catalog, loader and validator that report field paths, immutable pack versions with a skills snapshot, update from source with a breaking-update rule, pin resolution of the project's `workflowPack`, a holder-source port with an in-memory fake, a list read for the UI, and the real `PackSkills` adapter.
- Bundled `agent-skills` pack (addyosmani/agent-skills at a pinned commit), installed as the default.

**Pack switch guard**
- From: a `workflowPack` change in project settings is stored whenever the input is valid.
- To: it is refused while any holder (a started, unclosed change or an open Shaping) exists, naming the holders, and when the pack id is not installed.
- Reason: a started change never switches pack.
- Impact: non-breaking for other settings; a refused switch stores nothing, adds no history and publishes no event.

**Composition root**
- From: the skill library gets the empty pack skills adapter.
- To: it gets the real pack skills adapter, and the `packs` migrations run with the others.
- Reason: the issue note from `skill-library` (#62).
- Impact: non-breaking.

## Capabilities

### New Capabilities
- `workflow-packs`: the pack manifest, check catalog, loader and validator, immutable versions, update from source, bundled `agent-skills`, pin resolution, switch guard, holder-source port, list read and pack skills adapter.

### Modified Capabilities
- `project-settings`: "Changing project settings" refuses a `workflowPack` change while a holder exists or when the pack is not installed.
- `composition-root`: "Composition root" runs the `packs` migrations, installs the bundled pack, binds the packs service and the real pack skills adapter, and binds an empty holder source until `change-lifecycle` and `shaping` provide theirs.

## Impact

- New `packages/packs` (domain, store, server, fakes, testing, bundled pack data).
- `packages/projects`: a guard port on the settings change; new dependency direction projects → none (the port is defined in projects, implemented in packs).
- `apps/web/src/lib/server/composition/wire.ts`: wiring and migrations.
- Downstream: `change-lifecycle` (#21), `role-prompts` (#41) and `ui-settings-library` (#64) read pack versions and holders.
- No new third-party dependency: YAML is parsed with `Bun.YAML` through the `SkillCodec`-style port, as `@livespec/skills` does.
