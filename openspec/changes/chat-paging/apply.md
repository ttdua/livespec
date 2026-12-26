# Apply Receipt

**Change**: `chat-paging`
**Iteration**: `1`
**Applied at**: `2026-12-26T16:37:48Z`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task, final and merge reviews: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.chat-paging`
- **Worktree branch**: `chat-paging`
- **Feature branch**: `change/chat-paging` (created at the step 0 commit `aa369937`, because the session already ran in the worktree of branch `chat-paging`)
- **Base branch**: `main`

---

## Commits

- **Range**: `aa369937..8709771a`; documents, one text of a test guard (`26ef2444`) and the check `Send past a full page` (`8709771a`) came after the first receipt
- **Count**: `40` listed by `git rev-list --count`, including four commits of `main` (`f0716a9a`, `79dec8f4`, `86f25a80`, `f36d7e3d`), which was merged in two steps
- Nothing is pushed.

---

## Tasks

- **Completed**: `19 of 19` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Validation

`594278c3` changes only documents after `0fb2364f`.

| Command | Commit | Result |
|---|---|---|
| `task check` | `0fb2364f` | exit 0. An earlier run exited 101 in `test:rust` with no failing test in its log; `test:rust` alone and the full rerun passed |
| Technical checks, strict replay | `0fb2364f` code | 292 of 294 passed. `A saved mode stays in the form after a client-side navigation` (stale replay) and `Stale project models are refused` (120 s timeout) failed in `settings.check.ts`, at a load average of about 50 |
| `settings.check.ts` alone, strict replay, twice | `594278c3` | 23 of 23 passed both times. This branch changes no settings file |
| Journeys, strict replay | `594278c3` | 285 of 285 passed |
| `task test:os` | `594278c3` | 35 pass, 2 skip, 0 fail |

During verify, `task check` and all of `task e2e` (295 technical checks, 285 journeys) passed on `8709771a`; see `verify.md`.

---

## Thread page measurement (for the pull request)

Median of 50 calls of `sqliteChatStore(db).page(p, { thread, limit: 31 })` on a file store. The thread's 20 messages are the oldest of the project. Apple M1 Pro, macOS 15.7.3, Bun 1.5.0. Measured in Task 2, before the store read gained the question join of #261; not measured again since.

| Messages | Older, before | Older, after | Newer, before | Newer, after |
|---:|---:|---:|---:|---:|
| 1 000 | 0.251 ms | 0.090 ms | 0.118 ms | 0.061 ms |
| 10 000 | 1.852 ms | 0.069 ms | 0.629 ms | 0.055 ms |
| 100 000 | 29.888 ms | 0.063 ms | 13.701 ms | 0.051 ms |

- Before: `SEARCH … USING INDEX sqlite_autoindex_orchestrator_chat_messages_1 (project_id=?)`
- After: `SEARCH … USING INDEX orchestrator_chat_thread (project_id=? AND thread_kind=? AND thread_id=?)`
- `Thread page uses the index` proves the plan of the current query, with the join, in both directions.

---

## Reopening defects

- **Lost position**: reproduced through the UI on the old code. `Reopened without a new message` failed in 4 of 4 runs because the message from before was not in view. Cause: the list had left the page when its position was saved, so the position was dropped on every close.
- **`Message arrives while the chat is closed`** also failed in 4 of 4 runs on the old code: 2 on the position, 2 on the missing `New messages` control. Those runs closed the chat at the very top; the committed version closes it at `filler 20` and never ran on the old code.
- **Missing message**: proven in the page-merging function only, never through the UI.
- **Wrong label**: never reproduced.

---

## Contract deviations

All internal; the details are in `plan.md`, "Deviations made during apply".

- `ChatPages`: split over `useLoadedPages`, `usePageLoader` and `useReopening`; gains `isNewerUnread`. `WindowChange` lives with the loader.
- `ChatScroll`: stores the position while scrolling, not on detach.
- `settleRedirect` and `pagesHolding`: now `settleRouting` and `pagesAbout`, because #261 lets a routing change a question on another page. `settleRouting` takes a third parameter, `isPosted`, and then also reads a message that arrived during the mutation.
- `PAGES_LIMIT`: replaced by `WINDOW_PAGES`.
- `rememberSeen`: accepts `undefined`.
- `rereadChips` and `shownChips`: new, for design D10.
- Migration: `202701080001_orchestrator_chat_thread`, because #261 took `202701080000`.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `sequential` | `aa369937..81b91c61` | 2 findings ruled on, no code change | none |
| 2 | `chat-paging--task-2` | `4e1a50f3..fb5277f5` | approved | `276fa2ab` |
| 3 | `sequential` | `4e1a50f3..2e762f35` | approved, 3 minors fixed in Task 5 | none |
| 4 | `sequential` | `d77404a2..3f046a18` | approved | none |
| 5 | `sequential` | `d286ce1a..63d652a0` | approved after 1 fix round | none |
| 6 | `sequential` | `c45bb085..c45fa185` | approved | none |

- Final whole-branch review: fail on one finding (old chips on a page that loads again). Fixed with the other findings in `ff4ca5d6..0db2aa28`; the re-review passed.
- Review of the merge with #261 (`e412517e..0fb2364f`): pass, no Critical or Important finding. The reviewer did not find the diff files and compared the sources instead.

---

## Rulings

- `next` and `previous` repeat the cursor a read started from. Cost if wrong: a hand-made cursor gives one empty page.
- The old-database fixtures in `compose.test.ts` were changed, because this branch's migration broke them. Cost if wrong: three fixtures to redo.
- When no page can be read on reopening, a copy read earlier stays shown. Cost if wrong: one error text to add.
- Four minor findings of the Task 5 review were fixed at once. Cost if wrong: a larger fix diff.
- `main` was merged into the branch twice, locally. Cost if wrong: merge commits to redo.
- The migration was renumbered after the one of #261. Cost if wrong: a rename before release.
- A ruling to change `jump` was withdrawn: probes showed that it already reads the newest page.

---

## Open points

The owner approved the wider use of `scrollChatTo` in `tests/repo/native-actions.json`; its reason was updated in `26ef2444`.

Tracked in issues, each blocked by #262:

- #445 `chat-stale-reads`: a routing that lands during a send, and cached chips of a new message or of the related panel, can show an older state.
- #446 `chat-read-failure-states`: the loading text after a failed page, a chat opened again whose reads all fail, and the focus and announcement of the control.
- #447 `chat-query-proxy-growth`: cached pages keep 2 more query proxies after each reopening.

Left as they are, to change when the file is next touched: the double test of `direction` in `list.ts`, the empty needle in `chat-repository.test.ts`, the parameter name `window` in `domain/window.ts`, and the reference listing that `shown-chips.ts` shares in part with `related.ts`.

---

## Next step

Verified. The finalize step waits for the code review of the owner.
