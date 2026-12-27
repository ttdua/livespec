# Verification Report

**Change**: `chat-paging`
**Verified at**: `2026-12-27 01:07` (+07:00)
**Iteration**: `1`
**Verifier**: `superspec.verifier` for the reading of code and tests (checks 1 to 6); the parent session ran every test command and spot-checked the cited lines

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate chat-paging --strict
Change 'chat-paging' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 19 of 19

| Open task | Reason | Blocks archive? |
|---|---|---|
| None | | |

The past events in 2.1, 2.3 and 5.1 (measurements, reproduction on the old code) are recorded in `apply.md` and cannot be repeated from the final code.

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- REMOVED / RENAMED: not applicable, the deltas have none

Paths start at `apps/web/src/lib/features/chat/` or `packages/orchestrator/src/`.

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Bounded conversation pages | ADDED | Pass | `domain/window.ts:4,31,35`; `hooks/use-page-loader.svelte.ts:87`; `hooks/use-page-ends.svelte.ts:21` |
| View while pages load | ADDED | Pass | `hooks/use-chat-scroll.svelte.ts:94`; `hooks/use-page-loader.svelte.ts:95,99` |
| Live changes read loaded pages only | ADDED | Pass | `hooks/use-chat.svelte.ts:114`; `hooks/use-chat-pages.svelte.ts:144,149` |
| Way back to the newest message | ADDED | Pass | `domain/scroll.ts:7`; `hooks/use-chat-scroll.svelte.ts:52,84`; `components/ChatMain.svelte:84-87` |
| Chat state is kept | MODIFIED | Pass | `hooks/use-chat-scroll.svelte.ts:62,70`; `hooks/use-reopening.svelte.ts:13,38` |
| Conversation | MODIFIED | Pass | `hooks/use-chat-scroll.svelte.ts:114,132`; `domain/scroll.ts:36` |
| Sending a message | MODIFIED | Pass | `hooks/use-composer.svelte.ts:193-214`; `hooks/use-chat-pages.svelte.ts:122` |
| Chat remote functions | MODIFIED | Pass | `remote/chat.remote.ts:41-129`; `schemas/chat.schema.ts:14-17` |
| Chat mutations declare their refreshes | MODIFIED | Pass | `remote/chat.remote.ts:102,113`; `hooks/use-chat.svelte.ts:164`; `hooks/use-chat-pages.svelte.ts:130,154` |
| Chat requests do not grow with content | MODIFIED | Pass | `hooks/use-loaded-pages.svelte.ts:54`; `hooks/use-newest-id.svelte.ts:45`; `hooks/reread-chips.ts:18` |
| Forge chips are not refreshed by livespec events | MODIFIED | Pass | `hooks/use-chat.svelte.ts:60,114`; `hooks/reread-chips.ts:18` |
| Thread page cost | ADDED | Pass | `store/migrations.ts:148-155` |
| Chat list read | MODIFIED | Pass | `server/list.ts:37,78,89,97,113`; `ports.ts:24-29` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 48 of 48, 6 of them in part
- [x] The project test commands were run fresh in this step

| Command | Commit | Exit | Result |
|---|---|---|---|
| `task check`, run 1 | `26ef2444` | 201 | 12600 unit tests pass, 1 fails: `Merged on the forge during a push (squash)`, 30 s timeout |
| `task check`, run 2 | `b2b07f67` | 0 | 12601 unit tests pass, 0 fail, 4 skipped; lint, Rust, Go and the web build pass |
| `task e2e` | `26ef2444` | 0 | technical checks 294 of 294, journeys 285 of 285, strict replay |
| `task test:os` | `26ef2444` | 0 | 35 pass, 2 skipped |
| `task check`, run 3 | `8709771a` | 0 | 12601 unit tests pass, 0 fail, 4 skipped |
| `task e2e` | `8709771a` | 0 | technical checks 295 of 295, journeys 285 of 285, strict replay |

- After `26ef2444` only documents of this change, one technical check and its recording changed; `task test:os` was not run again for them.
- The failed test is in `shipping-real-git.e2e.test.ts`, which this branch does not touch. Its file and two more passed 3 of 3 times afterwards (52 of 52, 9 to 11 s for that test). Issue #441 is about the number of git processes it starts.

| Scenario | Test |
|---|---|
| Chat of 1 000 messages end to end | `window.test.ts:69`; in part: the window rules on a real store, without the hooks |
| Dropped pages load again | chat-paging.journey.ts:75 |
| View stays while a page is dropped | chat-paging.check.ts:334 |
| Scroll away while a page loads | chat-paging.check.ts:356 |
| Page cannot be read | chat-paging.check.ts:397 |
| Routing change refreshes loaded pages only | chat-paging.check.ts:368 |
| New message while reading history | chat-paging.check.ts:385 |
| Message arrives while the newest page loads | chat-paging.check.ts:259 |
| Jump to latest after reading history | chat-paging.journey.ts:43 |
| Jump while the newest page is not loaded | chat-paging.journey.ts:64 |
| No control at the bottom | chat-paging.check.ts:587, chat-paging.journey.ts:43 |
| Draft survives closing | chat-open.journey.ts:61 |
| Scroll position survives closing | chat-open.journey.ts:192 |
| Message arrives while the chat is closed | chat-paging.check.ts:96 |
| Reopened without a new message | chat-paging.check.ts:116, chat-paging.journey.ts:101 |
| Older messages load on scroll | chat-read.journey.ts:22; in part: attached, not that they are above |
| New message arrives live | chat-live.check.ts:44 |
| New messages control | chat-live.check.ts:54 |
| Message arrives right after the user scrolls up | chat-live.check.ts:72 |
| View at the bottom follows | chat-live.check.ts:98 |
| First message of an empty chat follows | chat-live.check.ts:111 |
| Send a message | chat-compose.journey.ts:18; in part: the chat is empty, so "at the bottom" is not proven |
| Blank message is refused | chat-compose.journey.ts:29 |
| Too long message is refused | chat-compose.journey.ts:36 |
| Send while the newest page is not loaded | chat-paging.journey.ts:83; in part: in view, not that it is last |
| Unknown project is refused | chat-remote.check.ts:165 |
| Live stream yields versions only | chat-live.check.ts:297 |
| Live stream stops on disconnect | chat-live.check.ts:322; in part: seen through a counter of versions |
| Newer messages from a position | `chat.service.test.ts:151` |
| Unknown question is refused | chat-remote.check.ts:111, chat.service.test.ts:336 |
| Send refreshes in the same request | chat-remote.check.ts:31 |
| Redirect refreshes in the same request | chat-remote.check.ts:45 |
| Scroll up during a send | chat-paging.check.ts:412 |
| Pick refreshes in the same request | chat-remote.check.ts:80 |
| One and thirty messages | chat-request-count.check.ts:65; in part: compares the sum of the service calls |
| Items without copies cost one refresh | chat-request-count.check.ts:156 |
| Change event does not read the forge | chat-live.check.ts:351 |
| New forge chip is resolved once | chat-live.check.ts:374 |
| Thread page uses the index | chat-repository.test.ts:119 |
| Two pages | list.test.ts:89 |
| Routing in the list equals the routing log | list.test.ts:229 |
| Bad cursor and limit | list.test.ts:243 |
| Messages of one thread | list.test.ts:249 |
| Pages on both sides of a cursor meet | list.test.ts:109 |
| Newer pages reach the newest message | list.test.ts:121 |
| Newer page fills up | list.test.ts:146 |
| Newer messages of one thread | list.test.ts:157 |
| Question in the list | list.test.ts:51 |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D10 in design.md match the code
- [x] Contracts in plan.md, with the deviations in plan.md and apply.md, match the code

Compared: the types and options in `ports.ts`, `list.ts` and `orchestrator-service.ts`; the migration and index; `views.ts`, `chat.schema.ts`, `chat.service.ts` and `chat.remote.ts`; `window.ts` and `scroll.ts`; the chat memory and every hook interface.

**Drift warnings** (non-blocking): None open. The third parameter of `settleRouting` was missing in the recorded deviations; `b2b07f67` adds it.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean before this report

**Commit range**: `aa369937..8709771a`

- The merge base with `origin/main` is its head, `f36d7e3d`.
- No recording of `main` is changed or deleted. No new dependency, no new entry in `lint/exceptions.json`, no test under `src/`, no comment other than JSDoc added to production code.

---

## Issues

**CRITICAL**: none.

**WARNING**

1. `task check` failed once in two runs, on a test outside this change that is slow under load. The pre-push hook runs the same tests, so push while the machine is quiet. Follow #441.

Resolved during this verify: a send that does not fit the full newest page had no test. `8709771a` adds `Send past a full page`; with the bottom end no longer watched it fails, because the recorded step does not reach its end state.

**SUGGESTION**

1. Six scenarios are covered in part (see the table). Tighten the assertions when those tests are next changed; `Send while the newest page is not loaded` can also assert that the sent message comes after the earlier ones.
2. Four small clean-ups listed in `apply.md` are in no issue: the double test of `direction` in `list.ts`, the empty needle in `chat-repository.test.ts`, the parameter name `window`, and the listing `shown-chips.ts` shares with `related.ts`. Decide whether to drop or to track them.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: a test outside this change can time out under load, and six scenarios are covered in part
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`.
