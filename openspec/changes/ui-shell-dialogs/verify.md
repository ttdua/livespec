# Verification Report

**Change**: `ui-shell-dialogs`
**Verified at**: `2026-12-08 11:25Z`
**Iteration**: `1`
**Verifier**: parent session (checks 1, 2, 6 and the full `bun run check`) + `superspec.verifier` (checks 3–5, fresh `bun run test:e2e`); parent re-checked the cited files and re-ran the binary e2e.

---

## 1. Structural Validation (`openspec validate ui-shell-dialogs`)

- [x] The command passes for this change

**Result**:

```text
Change 'ui-shell-dialogs' is valid   (exit 0, cwd = worktree)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

44 of 44 ticked (`grep -c "^- \[x\]"` = 44, `"^- \[ \]"` = 0; `openspec instructions apply` progress `{"total":44,"complete":44,"remaining":0}`).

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
| Dialog kinds are registered | ADDED | Pass | `lib/features/dialogs/kinds.ts:6-18`; `dialog-kind.ts`; `DialogFrame.svelte:28-46`; `routes/dialog-kinds.ts:10` |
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
| Composition root (composition-root) | MODIFIED | Pass | `composition/compose.ts` (`dialogsMigrations`, `deps.ui`); `wire.ts:253-257`; `tokens.ts`; `hooks.server.ts:21` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command** (cwd `/Users/naicoi/Projects/oss/livespec.ui-shell-dialogs`):
- `bun run check` → exit 0; typecheck, lint, format, `bun test` (1897 pass, 0 fail, 230 files), build OK
- `bun run test:e2e` → exit 0; 46 passed (45 dev, 1 binary), 0 failed
- `bunx playwright test --project binary` (re-run on the build produced by the `check` above, newer than HEAD) → exit 0; 1 passed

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
| Development fixture kind | `dialogs.e2e.ts:13` + `tests/e2e/binary.e2e.ts:21` |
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
| Opening adds a history entry | `deep-links.e2e.ts:38` |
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

- [ ] Decisions in design.md match the code (two text drifts, below)
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code (unrecorded internal additions, below)

Contracts entries: `DialogRef`, `DialogStack`/`chunkRefs`, Stack URL format, `RelatedRow`, `ItemView`, `DialogItemSource(s)`, `planClose`, `isStale`, `appScope`, `DialogKind`/`MainPanelProps`, Kind registration point, `registerDialogKinds`, `DialogDrafts`, `dialog_drafts` table, draft schemas, `AttentionSource`, `signalStream`, `watchEvents`, `liveValue`, Remote functions, Shortcut registry, Dialog stack context, Composition tokens, `AppDatabase`, Scripts / CI, `components.json`, Dev fixture commands: matched against the files in section 3 (with the recorded deviations). `scripts/check-web-structure.ts` (Task 1 interface, not a Contracts row): not verified — a local pre-commit tool depending on a skill outside the repo.

**Drift warnings** (non-blocking):

- design.md D1 / Risks says the fixture is not in the production bundle; the kind is not, but `fixture.remote.ts` is emitted into the binary and every command answers 404 outside dev (`apps/web/src/hooks.server.ts:28`, `fixture.remote.ts:25-27`). Recorded in apply.md, design text not updated.
- design.md:34 (D3) still names `noScroll`/`keepFocus`/`replaceState` and a pushed count; code uses kit 3 `replace`/`reset: false` and `dialogsPushed` in `page.state` (`use-dialog-stack.svelte.ts:36,48-69`). Both recorded in apply.md, design text not updated.
- Internal additions not listed in apply.md "Contract deviations": `DialogItem.ready`, hooks `use-dialog-title` and `use-hydration-marker`, component `DialogLayer`, domain export `DraftBuffer`, `registerDialogKinds` idempotent for the same kind object, static import of `draft.remote.ts` in `hooks.server.ts:12`.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` empty before writing this receipt)

**Commit range**: `8bb2d65..6489e9e` (implementation `8bb2d65..f1af561`, plus the apply receipt)

---

## Issues

### CRITICAL

None.

### WARNING

1. design.md D1 and D3 text drift (see section 5). Recommendation: at finalize, edit design.md D1/Risks to "fixture kind not bundled; fixture remote commands present and 404 outside dev" and D3 to kit 3 `goto` options and `page.state` `dialogsPushed`.
2. Unrecorded internal additions (see section 5). Recommendation: append them to apply.md "Contract deviations" in the next apply iteration or at finalize; none is public.

### SUGGESTION

1. `tests/repo/web.test.ts:23-31` only matches `from "$lib…"`; broaden to `import("$lib` and bare `import "$lib`.
2. `schemas/draft.schema.ts:6` caps draft keys at 256 characters, beyond the spec's "non-empty id"; add the cap to the "Draft input validation" requirement before archive, or keep it as a documented extension.
3. `tests/e2e/live.e2e.ts:49` "stream released after the page closes" asserts `<= baseline` with a 5 s poll; assert the closed page's own watcher count instead if it flakes.
4. Follow-ups already tracked: #109 (§1b alignment, request-count test) and #103 (binary `idleTimeout`/heartbeat for streams idle over 10 s).

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: design.md text drift in D1/D3 and unrecorded internal additions (both non-blocking); all six checks pass, fresh tests green.
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` with the worktree as working directory to create the finalize artifact, then `/opsx-archive`.
