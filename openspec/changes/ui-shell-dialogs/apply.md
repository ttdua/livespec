# Apply Receipt

**Change**: `ui-shell-dialogs`
**Iteration**: `3`
**Applied at**: `2026-12-08T13:05Z`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task reviewer and final whole-branch reviewer: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-shell-dialogs`
- **Worktree branch**: `ui-shell-dialogs`
- **Feature branch**: `change/ui-shell-dialogs`
- **Base branch**: `main`

---

## Commits

- **Range**: `8bb2d65..c91c05e` (excluding this receipt commit)
- **Count**: `44`

---

## Tasks

- **Completed**: `47 of 47` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

Fresh validation in the worktree before this receipt (iteration 2): `bun run check` exit 0 (1898 pass, 0 fail); `bun run test:e2e` exit 0 (46 passed); `apps/web/build/server` contains `bumpFixture`, `createFixtureSource`, `dev-fixture`, `r pressed` 0 times each.

---

## Contract deviations

- `Shortcut registry` (internal, Task 3): `matches(spec: KeySpec, e: KeyboardEventLike)` and `new ShortcutTable(isMac)`; structural subset of `KeyboardEvent` so the pure part is testable without a DOM.
- `playwright.config.ts` (internal, Task 1): webServer command `bun run --cwd apps/web dev ...` (Bun 1.4.5 rejects `bun --cwd ... run`); readiness URL `/` because the dev server has no daemon guard or health route.
- `draft.schema.ts` (internal, Task 5): extra `isSaveDraft(input): boolean` so tests (which cannot import valibot) can check the schema.
- `Kit 3 goto options` (internal, Task 7): `replace` and `reset: false` instead of `noScroll`/`keepFocus`/`replaceState`, which do not exist in kit 3.
- `ProjectView` (internal, Task 8): adds `loaded(): Promise<{ id: string; name: string }>`; hooks cannot top-level `await`, so the project layout awaits it.
- `Dev fixture` (internal, Task 9): `fixtureHandles()` shared by `devFixtureAdapters()` and the remotes; `fixture.remote.ts` and its server modules are emitted into the binary, every command answers 404 outside dev (design D1 "not in the production bundle" met for the kind, not for the remote file).
- `Remote functions` (internal, final review): `watchItem(ref)` → `watchItems(refs)`, one `query.live` stream per chunk of 32 dialogs (`chunkRefs`), `stackVersions` replaces `itemVersions`, `useDialogItem` takes `latest`; per-dialog streams exhausted HTTP/1.1 connections. Chunking (instead of a 32 cap) by user decision, to keep "without limit".
- `Dialog stack history` (internal, final review): `dialogsPushed` kept in `page.state` per pushed entry instead of a counter with popstate deltas.
- `draftKeySchema` (internal, final review): key capped at 256 characters.

- `#dev-extensions` / `#dev-adapters` (internal, iteration 2, task 10): development extensions selected at build time by a `vite.config.ts` resolver (D11); split in two because kit's server-only import guard rejects a layout-imported module that reaches `server/` code. Supersedes the `Dev fixture` entry above: `devOnly()` is gone and the binary has no fixture code.
- Unrecorded at iteration 1, recorded now (internal): `DialogItem.ready`; hooks `use-dialog-title` and `use-hydration-marker`; component `DialogLayer`; domain export `DraftBuffer`; `registerDialogKinds` idempotent for the same kind object; the `draft.remote.ts` import in `hooks.server.ts` (removed in iteration 2: the remote reaches the graph through `useDialogDraft`).

No public contract changed shape.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `ui-shell-dialogs--task-1` | `8bb2d65..37e0311` | spec ✅, quality approved (1 minor parked) | `43a727c` |
| 2 | `ui-shell-dialogs--task-2` | `8bb2d65..45b5994` | spec ✅, quality approved | `1caaf79` |
| 3 | `ui-shell-dialogs--task-3` | `8bb2d65..29977d0` | spec ✅, quality approved | `80cd4d5` |
| 4 | `ui-shell-dialogs--task-4` | `b244104..b45ecb7` | spec ✅, quality approved (3 minors parked) | `5081323` |
| 5 | sequential | `31e6924..ae7c66a` | approved after 1 fix round | — |
| 6 | sequential | `a5e5210..d62352a` | spec ✅, quality approved | — |
| 7 | sequential | `a178ba5..39b28ce` | approved after 1 fix round | — |
| 8 | sequential | `ed3a93a..d8df25e` | spec ✅, quality approved | — |
| 9 | sequential | `7f9053c..527e032` | approved after 1 fix round | — |
| 10 (iteration 2) | sequential | `535c7e3..64617f3` | spec ✅, quality approved | — |
| Final review | sequential | `527e032..f1af561` | ready with fixes → fix wave (I1, I2, M1–M3, T7) + chunking fix; scoped re-reviews PASS | — |

---

## Follow-ups (out of scope, tracked elsewhere)

- #109 `ui-shell-dialogs-remote-ready`: aligns these remotes with `30-platform.md` §1b after merge (request-count test, remote-file repository test).
- #103 `web-remote-platform`: binary `idleTimeout` / heartbeat for live streams idle over 10 s, `remote:<file>/<name>` spans.

---

## Iteration 2

Trigger: user decision after verify (iteration 1, PASS_WITH_WARNINGS): remove test-only `if (dev)` branches and dynamic fixture imports from production code and keep fixture code out of the binary. Artifacts updated first (design D11, tasks group 10, plan Task 10 and Contracts), then task 10 implemented and reviewed. Verify warnings 1–2 of iteration 1 (design D1/D3 text, unrecorded additions) are addressed: D1 rewritten via D5/D11, additions recorded above; D3 text drift on kit 3 `goto` options remained as recorded deviation (fixed in iteration 3).

## Iteration 3

Trigger: finalize step 2b code review gate, outcome `approved with notes` (user, in chat): fix the design/plan text drift from verify iteration 2 (warnings 1–3) before the feature branch is touched. Docs-only commit `c91c05e`: design.md D1 and D3 rewritten to the code (build-time dev extensions; kit 3 `goto` with `reset: false` / `replace: true` and `page.state.dialogsPushed`); plan.md Task 7 step 2 and Task 9 file list / step 2 marked superseded, Dev fixture commands row no longer says `error(404)` unless `dev`. No code changed. Notes were wording only, so the gate does not reopen: after `/opsx-verify`, finalize resumes at step 3 (checkout of `change/ui-shell-dialogs`).

## Next step

Run `/opsx-verify`, then resume finalize at step 3.
