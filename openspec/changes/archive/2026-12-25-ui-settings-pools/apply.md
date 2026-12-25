# Apply Receipt

**Change**: `ui-settings-pools`
**Iteration**: `2`
**Applied at**: `2026-12-25 13:15`
**Executor**: `subagent-driven-development`

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-settings-pools`
- **Worktree branch**: `ui-settings-pools`
- **Feature branch**: `change/ui-settings-pools`
- **Base branch**: `main`

---

## Commits

- **Range**: `4e23d4d4..5157844f`, followed by the commit of the receipts
- **Count**: `65`
- The change started at `7f27f3f9`. `main` was merged twice in iteration 2, last at `4e23d4d4`; the branch is level with it.

---

## Tasks

- **Completed**: `28 of 28` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`
- Gates at `5157844f`, `main` included: `task check` 11050 pass, 4 skip, 0 fail; `task e2e` in strict replay 254 technical checks and 268 journeys pass; `task test:os` 35 pass, 2 skip, 0 fail at `6f9da887` and again at `3fff6caa`.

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
- `listedIssues` and `ListedIssue`: now `detailIssues` and `SettingsIssue`, the names `main` gave the same function.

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

## Iteration 2

Closed the warnings of `verify.md` (iteration 1), on `ui-settings-pools` itself:

- W1, W2, S1, S2, W4: new tests in `0e50edae` and `a257d109`, each proved by a mutation. Reviewed, approved.
- W3, S3, S4: documents, `e1983757`.
- W5: `main` merged in `cff6946b` and `054bf46a`. The second merge had conflicts with `writable folders` (#310); both sides are kept, and the delta of *Settings areas* names the new section.
- Three minors of that review: `8d8b33fe`, written by the parent. This commit and the second merge were reviewed and approved.
- The minors of that second review and the suggestions of the verifier: `6f9da887`, tests and one shared schema, written by the parent, each check proved by a mutation. Reviewed and approved; its two minors are fixed in `5157844f`.

---

## Left open

- #408: a key set in another tab just before the live update arrives is not asked about (D11); a failed credential delete can leave a key for the same id.
- #409: older settings forms show a stale list after a refusal for a removed entry; forms outside the project settings page were not checked for input kept across entities.
- #410: no saved message for the project `Models` form, the strategy and a decider move.
- #411: `moveDecider` and `editRuntime` read before they write.
- #412: recordings can hang on a stalled model request.

The owner approved these issues and the two native actions on 2026-12-25.

---

## Next step

Run `/opsx-verify`.
