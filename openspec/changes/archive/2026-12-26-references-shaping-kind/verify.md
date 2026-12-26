# Verification Report

**Change**: `references-shaping-kind`
**Verified at**: `2026-12-26 09:23` (+07:00)
**Iteration**: `1`
**Verifier**: parent session (test runs, receipt) with `superspec.verifier` (independent evidence for checks 1 to 6)

Verified on `1e094b32`, which merges `origin/main` `f0716a9a` (#428) into the applied branch. The merge had no conflict. #428 leaves `searchRefs`, the prefill and the living `ui-chat` spec unchanged.

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
openspec validate references-shaping-kind --strict
Change 'references-shaping-kind' is valid   (exit 0)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

12 of 12 ticked, and each is present in the code or the tests.

| Open task | Reason | Blocks archive? |
|---|---|---|
| none | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable, the delta removes none
- [x] RENAMED: not applicable, the delta renames none

Paths are under `apps/web/src/lib/features/` unless they start with `packages/`.

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| Composer prefilled from the dialog below | MODIFIED | Pass | `references/domain/reference-of.ts:16`, `timelines/server/timeline.service.ts:76` and `:90`, `packages/shapings/src/server/reads.ts:57` and `:73`, `chat/hooks/use-composer.svelte.ts:134` |
| Livespec references in the composer | MODIFIED | Pass | Rule unchanged, one scenario added; prefix `sh` at `packages/references/src/domain/kinds.ts:26` |
| Redirect a message | MODIFIED | Pass | `chat/domain/redirect.ts:69` and `:82`, `chat/components/RedirectMenu.svelte:66`; the first 20 results at `chat/server/chat.service.ts:23` |
| Redirect search states | ADDED | Pass, see W2 | `chat/domain/redirect.ts:97`, `chat/hooks/use-redirect-menu.svelte.ts:56`, `chat/components/RedirectMenu.svelte:61` and `:84` |

The three MODIFIED headers match the living spec exactly, and no scenario of it is lost.

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `task check`, `task e2e`, `task test:os`, all on `1e094b32`
**Result**:

| Command | Exit | Result |
|---|---|---|
| `task check` | 0 | unit tests 12289 pass, 4 skipped (opt-in smoke tests), 0 fail; lint, Rust, Go and the web build pass |
| `task e2e` | 0 | technical 257/257, journeys 274/274, replayed without a model |
| `task test:os` | 0 | 35 pass, 2 skipped (Linux only), 0 fail |

These are the final runs. Earlier runs on the same commit failed and are not counted as passing:

- `task check`, load 64 to 97: one Rust test, `steer_refused_by_pi` in `crates/pi-acp`, ran into its 30 s limit waiting for a frame. Neither this change nor #428 touches `crates/`. It passed 5 of 5 times by name and in the final full run. #314 tracks this symptom; the cause is not established.
- `task e2e`, load 97 to 140: `APP_UNREACHABLE`, no test ran. The final run started at load 47. #272 tracks it.

| Scenario | Test |
|---|---|
| Prefilled chip | `chat-open.journey.ts:100`; partly: neither the chip nor the cursor is asserted (S1) |
| Draft is kept | `chat-open.journey.ts:109` |
| Untouched prefill is replaced | `chat-open.journey.ts:124` |
| Prefilled spec chip is current | `chat-spec-items.journey.ts:61` |
| Prefilled Shaping chip is current | `chat-prefill.journey.ts:11`; `reads.test.ts`, `timeline.service.test.ts`, `reference-of.test.ts` |
| Prefilled change chip is current | `chat-prefill.journey.ts:27`; `timeline.service.test.ts`, `reference-of.test.ts` |
| Choose a request | `chat-compose.journey.ts:133`; partly: the chip is not asserted (W1) |
| Kind prefix | `chat-compose.journey.ts:143` |
| Escape closes the picker only | `chat-compose.journey.ts:95` |
| Chip removed as a whole | `chat-compose.journey.ts:107` |
| Issue found with its prefix | `chat-compose.journey.ts:245` |
| Choose a Shaping | `chat-compose.journey.ts:161`; partly: the chip is not asserted (W1) |
| Redirect to a change | `chat-redirect.journey.ts:20`; partly: the arrow is not asserted (S1) |
| Redirect to a new Shaping | `chat-redirect.journey.ts:48` |
| Redirect to an open Shaping | `chat-redirect.journey.ts:93` |
| Just answer | `chat-redirect.journey.ts:76` |
| Current routing is disabled | `chat-redirect.journey.ts:111` |
| Refused redirect | `tests/e2e/chat-live.check.ts:199` |
| Blank search lists every open Shaping | `chat-redirect.journey.ts:129`; `chat-view.test.ts:319` |
| Search the open Shapings | `chat-redirect.journey.ts:137`; `chat-view.test.ts:323` |
| Closed Shaping is not found | `chat-redirect.journey.ts:148`; `chat-view.test.ts:323` |
| Redirect search is running | `tests/e2e/chat-remote.check.ts:76`; `chat-view.test.ts` |
| Redirect search fails | `tests/e2e/chat-remote.check.ts:92`; `chat-view.test.ts` |

23 scenarios: 19 covered, 4 partly covered, none without a test. Journeys are in `tests/journeys/`.

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

D1 to D5 match. "Contract deviations: none" in apply.md is confirmed.

| Contract | Result |
|---|---|
| `parseTarget` | matched, `packages/orchestrator/src/domain/target.ts:7` |
| `ShapingDetail` (public) | matched with its JSDoc, `packages/shapings/src/server/reads.ts:23` |
| `referenceOf` | matched, `references/domain/reference-of.ts:16` |
| `ItemView.itemVersion` | matched, `timelines/server/timeline.service.ts:76` and `:90` |
| `redirectSearchText`, `shapingChoices` | matched, `chat/domain/redirect.ts:69` and `:82` |
| `OpenShaping`, `RedirectHit` | matched, `chat/domain/redirect.ts:52` and `:38` |
| `RedirectSearchState`, `redirectEmptyText` | matched, `chat/domain/redirect.ts:97` and `:100` |
| `RedirectMenu.searchState` | matched with its JSDoc, `chat/hooks/use-redirect-menu.svelte.ts:22` |
| `MAX_REDIRECT_SEARCH` | matched, `chat/schemas/chat.schema.ts:8` |

**Drift warnings** (non-blocking):

- None

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (before this receipt was written)

**Commit range**: `3895a981..1e094b32`; the change itself is `3895a981..25c7dc57`, followed by the receipt `821ef09e` and the merge of `origin/main`. All its files are in the plan's lists, apart from the ticks in `tasks.md`; the 15 recordings are new and no existing one changed.

---

## Issues

**CRITICAL**: none.

**WARNING**

- **W1.** The journeys "Choose a Shaping" (new here) and "Choose a request" would pass if the picker inserted plain text (`tests/journeys/chat-compose.journey.ts:161` and `:133`). Assert the `[data-raw]` element. Deferred with the user's approval to #322: inserting a chip does not depend on the kind.
- **W2.** While the related read is pending or has failed, the redirect menu can read `No open change` or `No open Shaping`, which strains "Redirect search states" (`chat/domain/redirect.ts:46` and `:82`). Read in the code, not reproduced; the cause is older than this change. Deferred with the user's approval to #432, which names both cases.

**SUGGESTION**

- **S1.** "Prefilled chip" asserts neither the chip nor the cursor (`tests/journeys/chat-open.journey.ts:100`), and "Redirect to a change" does not assert the arrow (`tests/journeys/chat-redirect.journey.ts:20`). Both are older than this change. No issue holds them yet; add them to #322.
- **S2.** #314 does not name `steer_refused_by_pi` yet. Add this sighting there.
- A failed search may stay cached: #434.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W1 and W2 are tracked in #322 and #432; no critical issue
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`.
