# Apply Receipt

**Change**: `move-tests-out-of-src`
**Iteration**: `1`
**Applied at**: `2026-12-22 23:30`
**Executor**: `subagent-driven-development` (`superspec.implementer` per task, `superspec.task-reviewer` per task and for the whole branch)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.move-tests-out-of-src`
- **Worktree branch**: `move-tests-out-of-src`
- **Feature branch**: `change/move-tests-out-of-src` (worktree `/Users/naicoi/Projects/oss/livespec.change-move-tests-out-of-src`)
- **Base branch**: `main` (`52d5f6ce`)

---

## Commits

- **Range**: `f20b2911..5a5d1b9d`
- **Count**: `12` (before this receipt)
- The feature branch also holds `c579e63e`, which archives `upgrade-bun-1-5` and syncs its specs, and `f20b2911` (planning artifacts).

---

## Tasks

- **Completed**: `17 of 17`
- **Remaining**: `none`

---

## Contract deviations

- `livespec/no-test-code-in-src` (internal): test-like names are judged on the path after `src/`, not on the whole path. Otherwise a package named `test` or `fakes` would be reported for every file.
- `livespec/no-test-code-in-src` (internal): file names may carry `.svelte` or `.d` before the last extension, so `x.test.svelte.ts` is refused too. Found in the whole-branch review.
- `repoFiles` (internal): files under `node_modules/` do not count as a match, and callers list folders as separate patterns instead of `{src,tests}`. Otherwise a dead folder hides behind a live one.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `f20b2911..772d0474` | Approved | none |
| Task 2 | sequential | `772d0474..74d60329` | Approved | none |
| Task 3 | sequential | `3666dfae..774858e6` | Approved after 1 fix round | none |
| Task 4 | sequential | `a5134d9a..688d418c` | Approved after 2 fix rounds | none |
| Task 5 | sequential | `16eabf04..40659b79` | Approved | none |
| Whole branch | sequential | `52d5f6ce..40659b79` | Ready after fixes | none |
| Final fix wave | sequential | `40659b79..5a5d1b9d` | Ready | none |

---

## Evidence

- **Same tests before and after the move**: 8071 tests before, 8077 after, compared by file, class and name. The difference is the six tests the move commit adds.
- **`task check`** on `5a5d1b9d`: exit 0; 8078 pass, 0 fail, 4 skip (the opt-in real-agent smoke tests); Rust passes.
- **Stopped commit**: `packages/sample/src/planted.test.ts` was staged and committed twice, by the implementer and by the controller. The hook refused it both times with `Test code in a production folder; move it to packages/sample/tests/.`, and `HEAD` did not move.
- **Type error in a moved test**: a planted error in `packages/sample/tests/` and in `packages/adapter-bun/test/` each failed `task lint:types` and named the file.
- **No production exception**: `lint/exceptions.json` and `packages/orchestrator/src/runtime/harness.ts` are unchanged.

### Planted violations

Each file was planted, the guard failed and named it, and the file was removed.

| Guard | Planted file | Failing test |
|---|---|---|
| domain purity changes | `packages/changes/src/domain/planted.ts` | changes guard > invariant holds on the repository |
| domain purity decider-system-one | `packages/decider-system-one/src/domain/planted.ts` | decider-system-one purity guard > invariant holds on the repository |
| domain purity inputs | `packages/inputs/src/domain/planted.ts` | inputs guard > invariant holds on the repository |
| domain purity mcp | `packages/mcp/src/domain/planted.ts` | mcp guard > invariant holds on the repository |
| domain purity mcp-library | `packages/mcp-library/src/domain/planted.ts` | mcp-library guard > Domain stays free of infrastructure |
| domain purity model-pools | `packages/model-pools/src/domain/planted.ts` | model-pools guard > invariant holds on the repository |
| domain purity orchestrator | `packages/orchestrator/src/domain/planted.ts` | orchestrator guard > invariant holds on the repository |
| domain purity projects | `packages/projects/src/domain/planted.ts` | projects guard > invariant holds on the repository |
| domain purity references | `packages/references/src/domain/planted.ts` | references guard > invariant holds on the repository |
| domain purity requests | `packages/requests/src/domain/planted.ts` | requests guard: domain purity > invariant holds on the repository |
| domain purity reviews | `packages/reviews/src/domain/planted.ts` | reviews guard > invariant holds on the repository |
| domain purity scouts | `packages/scouts/src/domain/planted.ts` | scouts guard > Domain stays pure |
| domain purity session-pool | `packages/session-pool/src/domain/planted.ts` | session-pool guard > Domain stays free of infrastructure |
| domain purity shapings | `packages/shapings/src/domain/planted.ts` | shapings guard > invariant holds on the repository |
| domain purity skills | `packages/skills/src/domain/planted.ts` | skills guard > invariant holds on the repository |
| domain purity units | `packages/units/src/domain/planted.ts` | units guard > invariant holds on the repository |
| domain purity usage | `packages/usage/src/domain/planted.ts` | usage guard > invariant holds on the repository |
| decider | `packages/decider/src/planted.ts` | decider purity guard > invariant holds on the repository |
| prompts | `packages/prompts/src/planted.ts` | prompts guard > invariant holds on the repository |
| R1 | `packages/units/tests/server/planted.ts` | repository rules > R1: fakes, seeds and fixtures carry no meaning-carrying timer |
| R2 | `packages/units/tests/planted.test.ts` | repository rules > R2: no call to a just-freed port |
| R3 | `packages/units/tests/planted.test.ts` | repository rules > R3: no write-then-exec in tests |
| R4 | `packages/units/tests/planted.test.ts` | repository rules > R4: timeout overrides carry a reason or sit in the baseline |
| R6 | `packages/units/tests/planted.test.ts` | repository rules > R6: timeout tests inject their deadline or are listed |
| R8 | `packages/units/tests/planted.ts` | repository rules > R8: git spawns in tests drop hook variables |
| journeys: unknown scenario | `tests/journeys/planted.journey.ts` | journeys name living scenarios once, use no agent.assert, and seed only via fixtures |
| manifest: license | `packages/planted-manifest/package.json` (`"license":"MIT"`) | every manifest points to the license (license.test.ts) |
| manifest: version range | `packages/planted-manifest/package.json` (`"valibot":"^1.0.0"`) | every declared dependency is an exact version (versions.test.ts) |
| contracts | `packages/contracts/tests/ports/planted.ts` | repository check in the guard's own test file |
| di | `packages/store/tests/planted.ts` | repository check in the guard's own test file |
| requests | `packages/mcp/tests/planted.ts` | repository check in the guard's own test file |
| reviews (package ban) | `packages/reviews/tests/planted.ts` | repository check in the guard's own test file |
| units (package ban) | `packages/units/tests/planted.ts` | repository check in the guard's own test file |
| orchestrator (pi imports) | `packages/orchestrator/src/server/planted.ts` | repository check in the guard's own test file |
| orchestrator-entries | `packages/store/src/planted.ts` | repository check in the guard's own test file |
| changes-entries | `packages/changes/src/planted.ts` | repository check in the guard's own test file |
| shapings-entries | `packages/shapings/src/planted.ts` | repository check in the guard's own test file |
| client-store-import | `apps/web/src/lib/features/settings/domain/planted.ts` | repository check in the guard's own test file |
| config-env | `packages/store/src/planted.ts` | repository check in the guard's own test file |
| loopback-servers | `packages/store/tests/planted.ts` | repository check in the guard's own test file |
| web | `apps/web/src/planted.ts` | repository check in the guard's own test file |
| e2e-port | `tests/e2e/planted.ts` | repository check in the guard's own test file |
| remote-files | `apps/web/src/lib/planted.remote.ts` | repository check in the guard's own test file |
| R5 | `tests/e2e/planted.ts` | repository rules > R5: no bare wait or timer in e2e and journey specs |
| R7 | `tests/web/planted.ts` | repository rules > R7: tests use the prepared web build |
| client-store-import, components folder | `apps/web/src/lib/features/settings/components/planted.ts` | repository check in the guard's own test file |

---

## Rulings

1. Tasks 1 and 2 ran one after the other, not in parallel lanes.
2. Eight more test support files moved than the script found: `packages/contracts/src/ports/{git,forge}/parts/` (six files), `packages/store/src/test-store.ts` and `packages/prompts/src/texts.ts`. Only tests reach them.
3. `packages/decider-system-one/src/domain/tuning/index.ts` stays. Nobody imports it, but it is dead production code, not test code.
4. The manifest helper and the journeys check also fail on an empty match, although the plan did not list them.
5. `apps/web/src/lib/server/composition/wire.ts` still imports `InMemorySecretSource` from `@livespec/mcp-library/fakes`. #283 has this in its scope.
6. No `shortcut:` comment for the folder filter in `client-store-import-guard.test.ts`.

## Deferred minors

- `client-store-import-guard.test.ts` filters four feature folders with a regex, so one of them going empty is not reported. Not fixed: `components/` has no `.ts` file today, so a pattern per folder would fail at once.
- The positive name test in `lint-rules.test.ts` compares the number of findings and each path, not the exact set of lines. Not fixed: both together already fix the set.
- The lint line in `AGENTS.md` is long. #280 rewrites that rule and can split it.

---

## Next step

Run `/opsx-verify`.
