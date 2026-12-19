# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `orchestrator-providers`
**Iteration**: `2`
**Applied at**: `2026-12-19 09:40`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.orchestrator-providers`
- **Worktree branch**: `orchestrator-providers`
- **Feature branch**: `orchestrator-providers` (the session's worktree was already on the change-name branch; no separate feature branch)
- **Base branch**: `main` (`6108910c`)

---

## Commits

- **Range**: `aa23135c..69c82701` (artifacts commit `aa23135c` on top of `main` `6108910c`; iteration 2: `0ab1fda5..69c82701`)
- **Count**: `30` after the artifacts commit, lane merges and receipt included

---

## Tasks

- **Completed**: `31 of 31` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `pool_orchestrator_providers` migration name (internal): `202612190000_…` → `202612300000_pools_orchestrator_providers`, because the migrations of every module run in one global alphabetical order and a new one must sort after the latest (`202612290000_reviews_create_tables`).
- `createOrchestratorModelSource` (internal): also exports `OrchestratorModelSourceDeps`, `OrchestratorModelSourceShape`, `ReadyOrchestratorModel` from `@livespec/model-pools/server`. Custom provider static headers are set on each pi model as well as on the provider, because pi-ai 1.8.0 sends only model headers.
- `AppAdapters.orchestratorModelGuard` (internal): also threaded through the `composeApp` deps, the dev fixture adapters and `hooks.server.ts`. `@livespec/model-pools/server` re-exports pi-ai's `CredentialStore` type. The model usage adapter names a project by its repository `owner/name`.
- Remote functions (internal): `providerIssues(error, keyField?)` maps `provider-not-found` to `providerId` on the key form and on discovery. `discoverOrchestratorModels` reports a refusal with `error(400, message)`, as `chat.remote.ts` does.
- Dev fixture (internal): `seedProjectsOn` takes the orchestrator model ref as a third argument; `seedOrchestratorModel` refuses a model id that is not `provider/id`.
- Iteration 2 (internal): `providerNeedsKey`, `decideSetProviderKey`, `decideKindUnchanged`, `isPoolModelRef` are domain functions exported from the package root; `createOrchestratorModelSource` depends on the `OrchestratorPoolReader` port; `AppAdapters` credentials are the override or the file at `orchestratorCredentialsPath`, and wiring throws when neither is set (no fake in production wiring).
- Provider remote file (internal): side-imported from `hooks.server.ts` (same pattern as `telemetry.remote.ts`) so SvelteKit serves it without a screen. Remove the import when `ui-settings-pools` (#58) adds a screen that imports the file.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `orchestrator-providers--task-1` | `aa23135c..62e61aca` | Approved | `a08fa5c8` |
| 2 | `orchestrator-providers--task-2` | `aa23135c..eb913c66` | Approved after fix round 1 | `56b735da` |
| 3 | `sequential` | `31d6a4e0..47e93732` | Approved | — |
| 4 | `sequential` | `db29844d..08160f2a` | Approved | — |
| 5 | `sequential` | `79fb25ee..c64bb52a` | Approved | — |
| 6 | `orchestrator-providers--task-6` | `aa23135c..346a9bc0` | Approved | `bdfb1326` |
| 7 | `sequential` | `471664bd..19a8c6e8` | Approved | — |
| 8 | `orchestrator-providers--task-8` | `20fb64a7..40d18055` | Approved | `2666b93a` |
| 9 | `orchestrator-providers--task-9` | `20fb64a7..7b591c83` | Approved | `a0145251` |
| 10 | `sequential` | `51ca8341..e5ab046b` | gate (`bun run check` passes) | — |
| final review | `sequential` | `6b19cbd8..a1054b90` | With fixes → fix wave re-review Clean | — |
| iteration 2 (review follow-ups) | `sequential` | `0ab1fda5..69c82701` | Clean | — |

Validation at HEAD `69c82701`: `bun run check` passes (typecheck, lint, format, test, build). `bun run test:journeys:replay` passed in the task 9 lane (171 tests, none stale).

---

## Review follow-ups

- **Done in iteration 2:** domain key/kind rules, shared pool-membership predicate, no fakes in production wiring, adapter port instead of a server import, dev fixture refuses ids without `provider/id`, test hygiene (corrupt provider row, built-in id unknown to pi-ai, static imports, named exports).
- **Handed to `ui-settings-pools` (#58)** ([comment](https://github.com/ttdua/livespec/issues/58#issuecomment-7859280029)): remove the `hooks.server.ts` side-import of the provider remote file once a screen imports it; confirm or clear the key when a provider's base URL host changes.
- **Accepted as is:**
  - Migration key order in the migrations object: the migrator sorts by name; the migration test passes.
  - A timeout while reading the discovery body reports `invalid-response`: within the spec's reason set.
  - The per-path write queue map never evicts: there is one key file.
  - Dev fixture find-then-register and `ensureFixtureModel` on each `ensureProject`: dev only, seeds run one at a time.
  - Discovery command joins form-level messages; whitespace-lenient base URL parsing; a custom provider with no declared models; small repetition in model field validation: spec-conformant, negligible effect.

---

## Next step

Run `/opsx-verify`.
