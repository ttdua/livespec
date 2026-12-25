# Apply Receipt

**Change**: `ui-settings-pools`
**Iteration**: `1`
**Applied at**: `2026-12-25 10:47`
**Executor**: `subagent-driven-development`

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-settings-pools`
- **Worktree branch**: `ui-settings-pools`
- **Feature branch**: `change/ui-settings-pools`
- **Base branch**: `main`

---

## Commits

- **Range**: `7f27f3f9..4318937d`, followed by the commit of this receipt
- **Count**: `53`
- `origin/main` has moved by 4 commits (`82a4279d`). A trial merge has no conflict; the merged result was not tested.

---

## Tasks

- **Completed**: `28 of 28` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`
- Gates on the merged branch at `4b3b68a4`: `task check` 10397 pass, 4 skip, 0 fail; `task e2e` in strict replay 236 technical checks and 258 journeys pass. Only documents changed since.

---

## Contract deviations

No contract marked `public` changed.

Behaviour, recorded in the specs or the design:

- Refusal of an entry that no longer exists: returned as the form result `{ gone }` and not through `invalid()`, because SvelteKit 3.6.0 drops the refreshed query of a form answer that has issues. New `refuseUnlessGone` and `FormIssue.gone`. It changes the living requirement *Orchestrator provider remote functions*, so the change has a delta for `orchestrator-providers`.
- `saveProvider`: clears the key before an edit that moves a provider with stored authentication `none` to another origin, because no row shows that key and no question can name it. It also refuses a header name given twice.
- Selects of `Log level`, `Send logs` and the MCP transport: keep the saved value after a save. The defect was on `main`.
- Forms of the project settings page: one instance per project and a remount per project. The pack switch and the skill, MCP and denial rows on `main` could show and store one project's input in another.

Internal:

- `runtimeIssues`: takes `added?: { field, id }`, because the domain error names neither.
- `sameCommandLine`: new export of `model-pools`, shared by the edit and the check write.
- `schemas/fields.ts`: shared field schemas.
- `originChanged`: `false` for a typed URL that is not `http` or `https`.
- `resetStoredFixture(scope, handles)`: the one entry for both reset steps; also deletes `runtime_tool_reports` and publishes one `pools.changed` per scope.
- `orchestratorProvidersView(pools, stamps)`: takes the stamps. `poolsVersions(stamps, bus, abort)`: new, so the live read is testable.
- `coveredForm(form, { before, saved, gone })` and `submitAndReset`: the shared outcome of the settings forms.
- `providerFormSchema`: `headers` and `models` accept `undefined` where a row was removed; the service maps issues back to the row.
- `useAppSettingsFollow` and `changeReviewerIndependence`: new, shared by the `App` form and the reviewer switch.
- `WorkerPoolView.choices`: no `added`; nothing read it.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `aff7c0c9..0a355c92` | clean after 1 fix round | — |
| 2 | `ui-settings-pools--task-2` | `6dbab9c9..1dd9113e` | clean, no fix round | `90f09f0a` |
| 3 | `ui-settings-pools--task-3` | `6dbab9c9..9dbac350` | clean after 3 fix rounds | `04f29bc4` |
| 4 | `ui-settings-pools--task-4` | `fb0784e3..6a9e6ed8` | clean, 2 minors fixed | `7ff90e6a` |
| 5 | `ui-settings-pools--task-5` | `9856d109..6519e9e4` | clean after 1 fix round | `e8a672e6` |
| 6 | `ui-settings-pools--task-6` | `df0a9483..e3ceddda` | clean after 1 fix round; one approved follow-up read by the parent | `2c999bb9` |
| 7 | `ui-settings-pools--task-7` | `9856d109..42e3e980` | clean after 1 fix round | `f2051a05` |
| 8 | `ui-settings-pools--task-8` | `965c788e..0c273efa` | approved; 4 minors fixed, read by the parent | `dc725d85` |
| 9 | `ui-settings-pools--task-9` | `d38e6192..17b9a0e3` | 2 Important fixed in 1 round, read by the parent | `65b839ba` |

The whole-branch review of `7f27f3f9..47857de4` found 1 Critical (project model settings shown and stored in another project) and 1 Important (a living spec without a delta). The delta is `27b0a59f`. The code fixes are the lane `ui-settings-pools--final`, `47857de4..7db7ad5e`, merged as `4b3b68a4`. Its review confirmed all fixes and asked for one change in the tests; that last commit was read by the parent and not reviewed again.

---

## Left open

- For the owner: two native actions in `tests/repo/native-actions.json`, "Moving a decider up" and "Unsaved rows of one project stay out of another".
- A key set in another tab just before the live update arrives is not asked about when the origin changes (D11).
- `removeProvider` in `model-pools` only logs a failed credential delete, so the same id registered again would use the old key.
- Sources, skills and MCP server forms still show a stale list after a refusal for a removed entry.
- `moveDecider` and `editRuntime` read before they write, outside one serial step.
- The project `Models` form, the decider strategy and a decider move show no saved message.
- Forms outside the project settings page were not checked for input kept across projects.
- Recording browser tests can hang on a stalled model request; replay calls no model.

None of these has an issue yet.

---

## Next step

Run `/opsx-verify`.
