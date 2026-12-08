# Verification Report

**Change**: `ui-shell-dialogs`
**Verified at**: `2026-12-08 13:37Z`
**Iteration**: `4`
**Verifier**: parent session (checks 1, 2, 6, `bun run check`, spec delta repair) + `superspec.verifier` (checks 3–5 on the merged code, fresh `bun run build`, `bun run test:e2e`, `deep-links.e2e.ts --repeat-each=10`, fixture grep). Run on the feature branch `change/ui-shell-dialogs` in `/Users/naicoi/Projects/oss/livespec.change-ui-shell-dialogs` after the merge of `origin/main` (finalize had already merged the worktree branch).

---

## 1. Structural Validation (`openspec validate ui-shell-dialogs`)

- [x] The command passes for this change

**Result**:

```text
Change 'ui-shell-dialogs' is valid   (openspec validate ui-shell-dialogs --strict, exit 0; the first run in this iteration failed: the MODIFIED composition-root block dropped five scenarios main added — fixed in cc03d96)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

47 of 47 ticked (`openspec instructions apply` progress `{"total":47,"complete":47,"remaining":0}`; group 10 added in iteration 2).

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable (none)
- [x] RENAMED: not applicable (none)

Paths under `apps/web/src/` unless stated.

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| Design system | ADDED | Pass | `app.css:4-72`; `apps/web/components.json`; `lib/shared/components/ui/`; `tests/repo/web.test.ts:23` |
| Project navigation | ADDED | Pass | `lib/features/shell/components/ProjectNav.svelte:7-23`; `routes/projects/[project]/+layout.svelte:7-15`; `routes/+error.svelte:6-7`; `lib/features/shell/remote/project.remote.ts:9-10` |
| Waiting-for-you badge | ADDED | Pass | `WaitingBadge.svelte:10-12`; `attention.remote.ts:9-21`; `attention.service.ts:7-18`; `lib/server/composition/wire.ts:256` |
| Two-panel dialog layout | ADDED | Pass | `DialogFrame.svelte:24-47`; `RelatedPanel.svelte:15-28`; `RelatedRow.svelte:13-15` |
| Dialog kinds are registered | ADDED | Pass | `lib/features/dialogs/kinds.ts:6-18`; `dialog-kind.ts`; `DialogFrame.svelte:28-46`; `routes/dialog-kinds.ts` (`devExtensions.dialogKinds`); `apps/web/vite.config.ts:9-26` resolver; `apps/web/package.json:7-10` |
| Dialog stack | ADDED | Pass | `domain/stack.ts:9-13`; `DialogLayer.svelte:28-35` (`inert`, dim, offset, `interactOutsideBehavior="ignore"`) |
| Breadcrumb | ADDED | Pass | `DialogBreadcrumb.svelte:12-35`; `hooks/use-dialog-title.svelte.ts` |
| Escape and Back close the top dialog | ADDED | Pass | `DialogLayer.svelte:24-26`; `hooks/use-dialog-stack.svelte.ts:57-69`; `domain/close-plan.ts:7-11` |
| Dialog state is kept | ADDED | Pass | `DialogHost.svelte:11-13` (all layers mounted) |
| Draft answers persist | ADDED | Pass | `hooks/use-dialog-draft.svelte.ts:17-58`; `remote/draft.remote.ts:8-18`; `server/drafts.repository.ts:15-39` |
| Draft input validation | ADDED | Pass | `schemas/draft.schema.ts:24-33` |
| Deep links | ADDED | Pass | `domain/stack-url.ts:7-20`; `use-dialog-stack.svelte.ts:48-55` |
| Live data over SSE | ADDED | Pass | `lib/server/live/signal-stream.ts:7-64`; `live-value.ts:7-26`; `remote/item.remote.ts:17-22`; `dev-fixture/remote/fixture.remote.ts:79` |
| Content changed banner | ADDED | Pass | `hooks/use-dialog-item.svelte.ts:34-36`; `ContentChangedBanner.svelte`; `DialogFrame.svelte:29-35` |
| Keyboard shortcuts | ADDED | Pass | `lib/shared/utils/shortcuts.ts:85-113`; `lib/shared/hooks/use-shortcuts.svelte.ts:13-35` |
| Composition root (composition-root) | MODIFIED | Pass (rebased on main's requirement: mcp and usage parts kept; `dialogs` migration last in `compose.ts:85-96`, named `202612120000_dialogs_create_drafts` to sort after mcp) | `composition/compose.ts` (`dialogsMigrations`, `deps.ui`); `wire.ts:253-257`; `tokens.ts`; `hooks.server.ts` (`ui: devAdapters.adapters()`); production adapters empty (`src/dev/adapters-none.server.ts`) |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command** (cwd `/Users/naicoi/Projects/oss/livespec.change-ui-shell-dialogs`, branch `change/ui-shell-dialogs`, after merging `origin/main`):
- `bun run check` → exit 0; typecheck, lint, format, `bun test` (2272 pass, 0 fail), build OK (parent)
- `bun run build` then `bun run test:e2e` → exit 0, 46 passed (45 dev, 1 binary) (verifier); 3 further consecutive full runs green (parent, before the receipt)
- `bunx playwright test --project=dev tests/e2e/deep-links.e2e.ts --repeat-each=10` → exit 0, 60 passed (verifier)
- `apps/web/build/server`: `bumpFixture`, `createFixtureSource`, `dev-fixture`, `r pressed` → 0 each

**Result**: all green.

| Scenario | Test |
|---|---|
| Tokens drive the theme | `tests/e2e/theme.e2e.ts` "dark tokens", "light tokens" |
| No `$lib` imports | `tests/repo/web.test.ts:23` |
| Default view is Changes | `tests/e2e/shell.e2e.ts:16` |
| Switching views | `shell.e2e.ts:25` |
| Unknown project | `shell.e2e.ts:4` |
| Malformed project id | `shell.e2e.ts:10` |
| Badge shows the count | `shell.e2e.ts:33` |
| Badge hidden at zero | `shell.e2e.ts:40` |
| Badge updates live | `tests/e2e/live.e2e.ts:21` |
| Other projects' events are ignored | `tests/web/shell/attention.service.test.ts:17` |
| Related groups in fixed order | `tests/e2e/dialogs.e2e.ts:19` |
| Related row content | `dialogs.e2e.ts:28` |
| Unknown kind | `dialogs.e2e.ts:36` |
| Missing item | `dialogs.e2e.ts:43` |
| Development fixture kind | `dialogs.e2e.ts:13` + `tests/e2e/binary.e2e.ts:21` + `tests/web/executable.test.ts:463` (no fixture code in the binary) |
| Related item stacks on top | `dialogs.e2e.ts:52` |
| Lower dialogs are inert | `dialogs.e2e.ts:62` |
| Crumbs list the stack | `dialogs.e2e.ts:74` |
| Crumb returns to a dialog | `dialogs.e2e.ts:81` |
| Escape closes only the top | `dialogs.e2e.ts:88` |
| Back closes the top | `dialogs.e2e.ts:96` |
| Closing a deep-linked stack | `tests/e2e/deep-links.e2e.ts:52` |
| Escape inside a menu | `dialogs.e2e.ts:107` |
| Closing the top restores the one below | `dialogs.e2e.ts:116` |
| Draft survives closing | `tests/e2e/drafts.e2e.ts:18` |
| Draft survives a reload | `drafts.e2e.ts:29` |
| Draft in another tab | `drafts.e2e.ts:36` |
| Submit clears the draft | `drafts.e2e.ts:44` |
| Oversized draft is rejected | `tests/web/dialogs/draft.schema.test.ts:20` + `drafts.e2e.ts:55` |
| Malformed draft key is rejected | `draft.schema.test.ts:11` + `drafts.e2e.ts:62` |
| Reloading a deep link reopens the stack | `deep-links.e2e.ts:12` |
| Shared link in another tab | `deep-links.e2e.ts:23` |
| Malformed entries are ignored | `tests/web/dialogs/stack-url.test.ts:13` + `deep-links.e2e.ts:32` |
| Opening adds a history entry | `deep-links.e2e.ts:38` (plus `deep-links.e2e.ts:67` "back after leaving the page keeps closing in the app", added by the final-review fix) |
| Update arrives without polling | `live.e2e.ts:30` |
| Mutation reconnects live queries | `live.e2e.ts:42` |
| Disconnect releases the subscription | `tests/web/live/signal-stream.test.ts:43` + `live.e2e.ts:49` |
| Banner on change | `live.e2e.ts:72` |
| Item removed while open | `live.e2e.ts:82` |
| Reload clears the banner | `live.e2e.ts:92` |
| Top dialog scope only | `tests/web/shared/shortcuts.test.ts:72` + `live.e2e.ts:104` |
| Typing does not trigger shortcuts | `shortcuts.test.ts:84` + `live.e2e.ts:112` |
| Duplicate binding | `shortcuts.test.ts:59` |
| Container from AppConfig | `tests/web/composition/compose.test.ts:78` |
| Data directory from before the dialogs migrations | `compose.test.ts:357` |
| Data directory from before the mcp migrations, Shared read tools are registered, Unwired status reader answers unavailable, Unwired project forge answers unavailable, Usage from fakes, Retention sweep stops on dispose (main's scenarios kept in the MODIFIED block) | main's tests in `tests/web/composition/{compose,wire}.test.ts`, green in `bun run check` |
| Default attention source reports nothing | `compose.test.ts:120` |
| App settings default from the home directory | `compose.test.ts:201` |
| Settings reach the adapters | `compose.test.ts:223` |
| Store is closed last | `tests/web/composition/wire.test.ts:234` |
| Container from fakes | `wire.test.ts:68` |
| Wired item sources feed the index | `wire.test.ts:161` |
| Input queue from fakes | `wire.test.ts:135` |
| Tea config path reaches the forge services | `compose.test.ts:290` |
| No DSN binds the no-op tracer | `compose.test.ts:345` |
| DSN binds the Sentry adapters | `compose.test.ts:369` |
| Durable docs service uses the app store | `compose.test.ts:127` |
| Model pools service uses the app store and limits | `compose.test.ts:159` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

Matched: D2, D4–D11; Contracts rows `DialogRef`, `DialogStack`/`chunkRefs`, Stack URL format, `RelatedRow`, `ItemView`, `DialogItemSource(s)`, `planClose`, `isStale`, `appScope`, `DialogKind`/`MainPanelProps`, Kind registration point, `#dev-extensions` (with the `#dev-adapters` split recorded in apply.md), `registerDialogKinds`, `DialogDrafts`, `dialog_drafts` table, draft schemas, `AttentionSource`, `signalStream`, `watchEvents`, `liveValue`, Remote functions (`watchItems`, chunks of 32), Shortcut registry, Dialog stack context, Composition tokens, `AppDatabase`, Scripts / CI, `components.json`. `scripts/check-web-structure.ts`: not verified (local tool depending on a skill outside the repo).

**Drift warnings** (non-blocking):

- None. The iteration 2 drift was fixed in `c91c05e` (finalize code review gate notes): design.md D1 now describes build-time selection, D3 the kit 3 `goto` options and `page.state.dialogsPushed`; plan.md Task 7 step 2 and Task 9 file list / step 2 are marked superseded and the Dev fixture commands row no longer says `error(404)` unless `dev`. Re-check: no `noScroll`/`keepFocus`/`replaceState` in design.md; remaining `devOnly` mentions in plan.md/tasks.md describe its removal (Task 10).

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` empty before writing this receipt)

**Commit range**: `8bb2d65..93582d6` (includes the merge of `origin/main` `c4ae82c`)

---

## Issues

### CRITICAL

None.

### WARNING

None. Iteration 3's WARNING (intermittent `deep-links.e2e.ts:67`) is resolved: root cause found (synchronous `page.url()` reads raced the URL commit; ~50% failure on both pre- and post-merge code) and fixed by polling (`e0c0d16`, `ea99205`); 60/60 repeats and 4 full runs green.

### SUGGESTION

1. Run builds and e2e of sibling worktrees sequentially (shared machine): concurrent builds removed `apps/web/build` mid-run once.
2. Main's `tests/repo/web.test.ts` `$lib` check only matches `from "$lib…"`; broaden to `import("$lib` and bare `import "$lib`.
3. `apps/web/src/lib/features/dialogs/schemas/draft.schema.ts` caps draft keys at 256 characters, beyond the spec's "non-empty id"; add the cap to "Draft input validation" before archive, or keep it as a documented extension.
4. `verify.md` check 5 matches `dialog_drafts` to `drafts.store.ts:11` (`202612120000_dialogs_create_drafts`).
5. Follow-ups already tracked: #109 (§1b alignment, request-count test) and #103 (binary `idleTimeout`/heartbeat).

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting suggestions only (no CRITICAL, no WARNING); all six checks pass, fresh tests green after merging `origin/main`; finalize resumes with the push and CI on PR #119, then `/opsx-archive`.
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Push `change/ui-shell-dialogs`, wait for CI on PR #119; when CI passes, run `/opsx-archive` on this branch.
