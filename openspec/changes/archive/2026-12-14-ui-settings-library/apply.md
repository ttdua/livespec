# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `ui-settings-library`
**Iteration**: `1`
**Applied at**: `2026-12-14 21:29`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task reviewer: `superspec.task-reviewer`; final whole-branch review by `superspec.task-reviewer` with the code-reviewer brief, then one fix wave and one scoped re-review: approved)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-settings-library`
- **Worktree branch**: `ui-settings-library`
- **Feature branch**: `change/ui-settings-library`
- **Base branch**: `main`

---

## Commits

- **Range**: `31e8c6c8..21ea5f4f` (this receipt's commit follows)
- **Count**: `27`

---

## Tasks

- **Completed**: `24 of 24` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `SourceFetcherOpts` / skill span: `listAllVersions` is traced as `skills.listAllVersions` (the living spec's `skills.<command>` rule), not `skill_library.listAllVersions` as plan.md first said; plan.md corrected.
- `isInsideRoots`: a missing path is resolved through its nearest existing ancestor (macOS `/var` → `/private/var`).
- `SecretOrigin`: defined in `packages/mcp-library/src/domain/values.ts` and re-exported from `ports.ts` (the domain may not import ports); public export unchanged.
- Row forms (`updateSkillSource`, `saveMcpServer`, `removeMcpServer`, `checkMcpServer`, `setProjectSkill`, `setMcpOptIn`, `setRuntimeDenial`): plain `form`s; `.for(id)` is applied at the call site with the row key as a hidden field. Edit form key `edit:<name>`, add `new`; unmatched denial key `agentId:kind:name:role`.
- `ConfigSettingsToken`: bound from `AppAdapters.configSettings`, built in `compose.ts` by `lazyConfigSettings(input, dataDir)` (still lazy), instead of inside `wire` from `input`.
- `projectIdSchema`: own copy in `features/settings/schemas/`; `initSpecs` returns `{ started }`; `checkMcpServer`/`removeMcpServer` share `serverNameFormSchema` (`{ name }`).
- MCP server update refuses a changed `name` ("Renaming a server is not supported; remove it and add a new one.").
- UI: extra files `domain/{copy,format,issues,tab}.ts`, `settings.types.ts`, per-store hooks and row components; MCP form shows only the selected transport's fields; settings sections are `nav` links with `aria-current="page"` (no `role="tab"`).
- Dev fixture: `outside` folder is `/etc/livespec-fixture-outside` (a data-dir sibling would sit under home); `InMemorySpecInit.start` returns `spec-init-fixture`; `resetFixture` removes only seeded rows plus the `notes` server, resets the five config-page fields and restores app settings to version 1 values.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `ui-settings-library--task-1` | `31e8c6c8..56a37028` | approved after 1 fix round | `38fe2016` |
| Task 2 | `ui-settings-library--task-2` | `31e8c6c8..7d5089a0` (+ `e8286df5` guard fix on the worktree branch) | approved | `358af65f` |
| Task 3 | `sequential` | `2437e78d..943ac50f` | approved after 1 fix round | — |
| Task 4 | `ui-settings-library--task-4` | `0a072e5c..7eb898b4` | approved | `55f9e2b8` |
| Task 5 | `ui-settings-library--task-5` | `0a072e5c..525aa51f` | approved after 2 fix rounds | `5f4843e8` |
| Task 6 | `sequential` | `69a54582..95147efe` | approved after 1 fix round | — |
| Task 7 | `sequential` | `50a82a0a..08906344` | approved after 1 fix round | — |
| Task 8 | `sequential` | gate only (`bun run check`, `test:e2e` 64/64, `test:journeys:replay` 65/65) | — | — |
| Final review fixes | `sequential` | `3acf0341..21ea5f4f` | scoped re-review approved | — |

---

## Next step

Run `/opsx-verify`.
