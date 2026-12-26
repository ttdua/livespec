# Shapings as a Reference Kind Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Users name a Shaping in the chat as easily as a change, and a prefilled chip says `changed` only when its item changed.

**Architecture:** `shapings.get` returns the version the reference index uses; the change and Shaping dialog items hand their version to the composer. The redirect menu searches the existing reference index through two pure rules. The orchestrator narrows the shared reference parser.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, Svelte 5 / SvelteKit 3, `bun:test`, e2e Army.

## Global Constraints

- No new dependency, migration or remote function.
- No type assertion, lint suppression or comment other than JSDoc in production code.
- No logic in `.svelte` files: rules go to `domain/`, reactive state to the hook.
- Tests live in `packages/<name>/tests/`, `tests/web/` and `tests/journeys/`, never under `src/`.
- TDD: see each new test fail for the stated reason before implementing.
- Journeys: user actions through `agent.act`, checks through `expect`, pages through `openPage`, seeds only through `tests/journeys/support/seed.ts`. Read the skills `e2e-army-testing` and `e2e-army-browser` first.
- Recording needs `E2E_MODEL_BASE_URL`, `E2E_MODEL_ID` and `E2E_MODEL_API_KEY` in the shell. After recording, run `bun fmt --no-script .e2e/cache`.
- One recording or replay of a browser test group at a time in a worktree: each run deletes `.e2e/run/<group>/`. Tasks 2 and 3 run in parallel only in separate worktrees.
- A fresh worktree needs `bun install --frozen-lockfile` first.

## Review Focus

- A finding is recorded while the Shaping dialog loads → the version belongs to the data shown (Task 2, Step 4).
- A search box holding only spaces → every open Shaping, and no search is sent (Task 3).
- A closed Shaping matches the text → it is not offered (Task 3).
- The related read has not arrived → nothing is listed and nothing throws (Task 3).
- The Shaping was renamed or closed after the search answered → title and open flag come from the live related read (Task 3).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `parseTarget` | modified | same signature `(text: string) => Target \| undefined`; also `undefined` for a version above `Number.MAX_SAFE_INTEGER` | no |
| `ShapingDetail` | modified | `+ referenceVersion: number`; JSDoc: "The version a reference to the Shaping carries; `version` counts every write instead." | yes (`@livespec/shapings`) |
| `referenceOf` | modified | same signature `(ref: DialogRef, version?: number) => Reference \| undefined`; `version` (default 1) applies to every kind | no |
| `ItemView.itemVersion` | unchanged type | now set for `change` (`change.version`) and `shaping` (`detail.referenceVersion`) | no |
| `redirectSearchText` | new | `(step: RedirectOptionId \| undefined, text: string) => string \| undefined` in `features/chat/domain/redirect.ts` | no |
| `shapingChoices` | new | `(text: string, hits: readonly RedirectHit[], related: RelatedView \| undefined) => readonly OpenShaping[]`, same file | no |
| `OpenShaping` | new | `{ readonly id: string; readonly title: string; readonly status: string }`, the element type `openShapings` returns today, now named | no |
| `RedirectHit` | renamed | today's private `ChangeHit`: `{ readonly kind: string; readonly id: string; readonly title: string }` | no |
| `RedirectSearchState` | new | `"running" \| "failed" \| "settled"`, same file | no |
| `redirectEmptyText` | new | `(step: "change" \| "add-shaping", state: RedirectSearchState) => string`, same file | no |
| `RedirectMenu` | modified | `+ readonly searchState: RedirectSearchState`; JSDoc: "The search of the open step; `settled` when nothing is searched." | no |
| `MAX_REDIRECT_SEARCH` | new | `MAX_SEARCH_TEXT - "chg:".length` (196) in `features/chat/schemas/chat.schema.ts` | no |

---

## Task 1: Routing targets use the shared parser — implements 1

**Covers:** 1.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/orchestrator/src/domain/target.ts`, `packages/orchestrator/tests/domain/target.test.ts`

- [ ] **Step 1:** Add to "anything else is refused": `ref:change/c1@9007199254740993`, `ref:change/c1@0` and `ref:requirement/r1@1`. Run `bun test packages/orchestrator/tests/domain/target.test.ts` → FAIL, the first one gives a target.
- [ ] **Step 2:** Implement `parseTarget` with `parseReference` from `@livespec/references`, returning `{ kind, id }` for the two target kinds. Delete the pattern and the decoding. → PASS.
- [ ] **Step 3:** Run `bun test packages/orchestrator tests/repo` and `task lint:types` → PASS. Commit `refactor(orchestrator): parse routing targets with the shared reference parser (#232)`.

---

## Task 2: Prefilled chips carry the shown version — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `tests/journeys/chat-prefill.journey.ts`
- Modify: `packages/shapings/src/server/reads.ts`, `packages/shapings/tests/server/reads.test.ts`, `apps/web/src/lib/features/references/domain/reference-of.ts`, `apps/web/src/lib/features/timelines/server/timeline.service.ts`, `tests/web/references/reference-of.test.ts`, `tests/web/timelines/timeline.service.test.ts`, `tests/web/timelines/support.ts`, `tests/web/composition/shaping-session-request.test.ts`, `.e2e/cache/**` (recordings only)

- [ ] **Step 1:** Write two journeys, titled `Composer prefilled from the dialog below / <Scenario>`. The page needs a project in its path, because the `Chat` action is hidden without one.
  - `Prefilled Shaping chip is current`: `seedTimeline(screen, "shaping")`, open `/projects/<projectId>/shapings?d=shaping:<ids["Rate limits"]>`.
  - `Prefilled change chip is current`: `seedTimeline(screen, "idle")`, open `/projects/<projectId>?d=change:<ids["per-ip-cap"]>`.
  - Both: click the `Chat` action in the header of the top dialog, expect the composer of the last dialog to contain the title, press Enter in the Message box. In the last `listitem` with the text `routing…`, the button named after the item contains the state (`active`; `phase define`) and not `changed`. Check the state first: the seeded Shaping chat already holds a message with a Shaping label of the same title, and that label has no such state.
- [ ] **Step 2:** `task e2e:journeys:record -- --workers 1 tests/journeys/chat-prefill.journey.ts` → both FAIL because the chip says `changed`. This reproduces the bug. If they pass, stop and report: the premise of this task is wrong. Commit no recording yet.
- [ ] **Step 3:** `reads.test.ts`, "get returns the reference version": after `open` it is 1; after `recordFindings` 2; after `recordProgress` still 2, while `version` rose. → FAIL, `undefined`. In `getShaping`, await `repo.timeline(id)` before the existing `Promise.all`, so the version is never newer than the data, and return `referenceVersion(steps)`. Add `referenceVersion: 1` to the `ShapingDetail` builders in `tests/web/timelines/support.ts` and `tests/web/composition/shaping-session-request.test.ts`. → PASS.
- [ ] **Step 4:** `timeline.service.test.ts`:
  - "the item of a change and of a Shaping has the version of its reference": a started change gives `itemVersion` equal to `(await ch.service.get(id)).version`, above 1; a Shaping with one finding gives 2.
  - "a Shaping that moves while it is read gives the version of the data shown": like "a change that moves before its stamp is read is read again", with a `shapings.get` that records a finding after its first read; the item lists the finding and has `itemVersion` 2.
  → FAIL, `undefined`. Set `itemVersion` in `changeItem` and `shapingItem`. The read counts of the existing tests stay as they are. → PASS.
- [ ] **Step 5:** `reference-of.test.ts`: replace "a kind without a dialog version stays at version 1" by "a change or Shaping dialog references the version it shows" (`change` and `shaping` with 3 → 3), and keep the tests without a version, which expect 1. → FAIL. Pass `version` through for the direct kinds and correct the JSDoc of `FIRST_VERSION` ("The version of a dialog that shows none.") and of `referenceOf`. → PASS.
- [ ] **Step 6:** Record the journeys again as in Step 2 → PASS. Format the cache.
- [ ] **Step 7:** Run `bun test packages/shapings tests/web` and `task lint` → PASS. Commit `fix(web): prefill change and Shaping chips at the version shown (#232)`.

---

## Task 3: Search in `Add to Shaping…` — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `apps/web/src/lib/features/chat/domain/redirect.ts`, `apps/web/src/lib/features/chat/hooks/use-redirect-menu.svelte.ts`, `apps/web/src/lib/features/chat/components/RedirectMenu.svelte`, `apps/web/src/lib/features/chat/schemas/chat.schema.ts`, `tests/web/chat/chat-view.test.ts`, `tests/journeys/chat-redirect.journey.ts`, `tests/e2e/chat-remote.check.ts`, `.e2e/cache/**` (recordings only)

- [ ] **Step 1:** In "redirect helpers" of `chat-view.test.ts`:
  - `redirectSearchText`: `("change", "")` → `"chg:"`; `("change", "cap")` → `"chg:cap"`; `("add-shaping", " rate ")` → `"sh:rate"`; `("add-shaping", "")`, `("add-shaping", "  ")`, `("new-shaping", "x")` and `(undefined, "x")` → `undefined`.
  - `shapingChoices`, with a second open Shaping `s3` titled `Other` in a `related` of its own: a blank text gives `s1` and `s3` whatever the hits; the text `o` with hits `s3`, `s2` (closed), `s1`, `zz` (unknown) and a change hit with id `s1` gives `s3`, `s1`, with the titles and statuses of the related read; `related` `undefined` gives `[]` for both a blank text and `o`.
  → FAIL, no such export. Implement. `openShapings` stays the rule for a blank text. → PASS.
- [ ] **Step 2:** `redirectEmptyText`, same file: `("change", "running")` and `("add-shaping", "running")` → `Searching…`; `failed` → `Search unavailable` for both; `("change", "settled")` → `No open change`; `("add-shaping", "settled")` → `No open Shaping`. → FAIL. Implement. → PASS.
- [ ] **Step 3:** Three journeys in `chat-redirect.journey.ts`, in one `describe`: `seedBoard(screen, "shapings")` gives open `Rate limits` and `Login review` and declined `Old idea`; `seedChat({ repo: "board-shapings", messages })` then puts one user message `what about bursts?`, routed `reply`, in the same project. Each opens `Redirect` and chooses `Add to Shaping…`. Scope every check to the message's `listitem`, because `Running now` shows the same titles.
  - `Redirect a message / Blank search lists every open Shaping`: the buttons `Rate limits` and `Login review` are visible; `Old idea` has count 0. It passes before the change; it protects the list.
  - `Redirect a message / Search the open Shapings`: type `rate limts` in the Search Shapings box; first the button `Rate limits` is visible, then `Login review` has count 0 (the other order also holds while searching); choose `Rate limits`; the line contains `→ Shaping` and `redirected`.
  - `Redirect a message / Closed Shaping is not found`: type `idea`; the line contains `No open Shaping`, and none of the three buttons is there.
- [ ] **Step 4:** Two technical checks in `tests/e2e/chat-remote.check.ts`, on `seedChat` with Shaping `Rate limits` and a message routed `reply`:
  - `Redirect search is running`: hold every `searchRefs` request with `gateRequests` of `support/timelines-dialog.ts` (typing may send one search per key, and `holdRoute` holds only the first), choose `Add to Shaping…`, type `rate` (tell the agent that the list may keep searching, as `timelines-render.check.ts` does, so it does not wait or retype); the line contains `Searching…` and not `No open Shaping`; after the release the button `Rate limits` is visible.
  - `Redirect search fails`: abort every `searchRefs` request with `failAll` of `support/timelines-dialog.ts`, choose `Send to change…`; the line contains `Search unavailable` and not `No open change`.
- [ ] **Step 5:** Record both files (commands in Step 8) → the last two journeys and both checks FAIL: there is no search box, and the change step reads `No open change`. Commit no recording yet.
- [ ] **Step 6:** Hook: `#search` is `searchRefs` of `redirectSearchText(this.step, this.text)`, or `undefined` when that is; `changes` is empty outside the change step; `shapings` is `shapingChoices` in the `add-shaping` step, else empty; `searchState` is `failed` when the query has an `error`, `running` when it is set and not `ready`, else `settled`. The JSDoc of `text` says "a search or a Shaping title". Keep holding the query in a field, as its JSDoc explains.
- [ ] **Step 7:** `RedirectMenu.svelte`: in the `add-shaping` step, an input above the list like the one of the change step, with `aria-label` and `placeholder` `Search Shapings`. Both search inputs get `maxlength={MAX_REDIRECT_SEARCH}`. The empty text of both lists is `redirectEmptyText(menu.step, menu.searchState)`. Check the file with the autofixer of the skill `svelte-code-writer`.
- [ ] **Step 8:** `task e2e:journeys:record -- --workers 1 tests/journeys/chat-redirect.journey.ts` and `task e2e:technical:record -- --workers 1 tests/e2e/chat-remote.check.ts` → all pass, format the cache. An existing recording changes only when its replay fails because of the new box.
- [ ] **Step 9:** Run `bun test tests/web` and `task lint` → PASS. Commit `feat(web): search the open Shapings when redirecting a message (#232)`.

---

## Task 4: Shapings in the `@` picker and the full check — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2, Task 3

**Files:**
- Modify: `tests/journeys/chat-compose.journey.ts`, `.e2e/cache/**` (recordings only)

- [ ] **Step 1:** Journey `Livespec references in the composer / Choose a Shaping` on `seedChat` with Shaping `Rate limits` and no messages: type `@sh:rate`; the `References` listbox has one option, containing `shaping` and `Rate limits`; choose it; the listbox is gone, and the composer contains `Rate limits` and not `@sh:`. It passes without a code change, because #195 made it work.
- [ ] **Step 2:** `task e2e:journeys:record -- --workers 1 tests/journeys/chat-compose.journey.ts` → PASS, format the cache.
- [ ] **Step 3:** `task check`, then `task e2e` → PASS. A recording that fails only because a prefilled chip or the search box looks different now is recorded again for that file; any other failure is a defect to fix.
- [ ] **Step 4:** Commit `test(journeys): choose a Shaping in the composer (#232)`.

---

## Scenario → test

Existing scenarios of the three modified requirements keep their tests. New ones:

- Prefilled Shaping chip is current → `chat-prefill.journey.ts`; `timeline.service.test.ts`, `reads.test.ts`, `reference-of.test.ts`
- Prefilled change chip is current → `chat-prefill.journey.ts`; `timeline.service.test.ts`, `reference-of.test.ts`
- Choose a Shaping → `chat-compose.journey.ts`
- Blank search lists every open Shaping → `chat-redirect.journey.ts`; `chat-view.test.ts` (`shapingChoices`)
- Search the open Shapings → `chat-redirect.journey.ts`; `chat-view.test.ts` (`shapingChoices`, closed Shapings included)
- Closed Shaping is not found → `chat-redirect.journey.ts`; `chat-view.test.ts` (`shapingChoices`)
- Redirect search is running → `chat-remote.check.ts`; `chat-view.test.ts` (`redirectEmptyText`)
- Redirect search fails → `chat-remote.check.ts`; `chat-view.test.ts` (`redirectEmptyText`)
