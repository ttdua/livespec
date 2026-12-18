# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `ui-chat`
**Iteration**: `2`
**Applied at**: `2026-12-18 11:56` (UTC)
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, final whole-branch review `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-chat`
- **Worktree branch**: `ui-chat`
- **Feature branch**: `change/ui-chat`
- **Base branch**: `main`

---

## Commits

- **Range**: `3c989846..8fe62af6` (this receipt is committed on top of it)
- **Count**: `49`
- **Iteration 2 range**: `8e1a1c8f..8fe62af6` (post-review polish, task group 11)

---

## Tasks

- **Completed**: `53 of 53` checkboxes in tasks.md flipped to `- [x]` (44 planned, 10.8 and group 11 added during apply with the owner's approval)
- **Remaining**: none

---

## Contract deviations

- `mergeItemHits` / `ITEM_SEARCH_LIMIT` (internal, Task 1): new helper in `ports/forge/port.ts`. GitHub search and the fake share one rule: deduplicate by number, interleave both kinds, cap at 50. It was added after review found PRs cut off when issue hits filled the cap.
- `forgeChipView` (internal, Task 5): the signature is `(label, view, number, kind)` instead of `(label, view)`, because an unresolved chip still needs `#n` and its kind.
- `@livespec/references` root entry in client code (internal, Task 5, design D6): client code may import the pure reference and chip modules. `@livespec/references/server` stays forbidden.
- `AppAdapters`/`UiAdapters.decorateChatVersions` (internal, dev seam, Task 8): lets `chatCalls().versions` count stream reads.
- `UiAdapters.referenceSources` pass-through in `composeApp` (internal, dev seam, Task 9): lets the dev fixture index items with real paths.
- `watchItems` remote argument (internal, Task 10.8): changed to `{ slot, gen, refs }`, where an empty `refs` releases the slot. A newer claim aborts the stream it replaces. Reason: SvelteKit 3.5.0 has no client API to close a `query.live` stream.
- `DialogAction` registration (internal, final review): re-registering an action with the same id replaces it (HMR) instead of throwing.

- `ForgeSearchResult.reason` (internal, Task 11): gains `"unavailable"`, so a forge read error is reported apart from a missing connection.
- Status-line helpers (internal, Task 11): moved from `features/board/domain` to `lib/shared/domain`, used by both board and chat.

Owner decisions taken during apply (not contract changes):
- GitHub contract cassette re-recorded against the sandbox `ttdua/livespec-forge-sandbox`.
- Non-clickable chips are disclosure buttons instead of a lint exception.
- The journey "Too long message is refused" sets the text with a setup paste.
- `browser.addInitScript` pins the platform in the shortcut journeys.
- The pre-existing dialog stream starvation is fixed in this change (task 10.8).
- Post-review polish a–g is done in this change (task group 11), not as follow-up issues. The forge list's 10-page cap is noted on #231.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 Forge port combined reads | sequential | `3c989846..decc149b` | approved after 1 fix round | n/a (sequential) |
| 2 Change item source | sequential | `5e8843e2..db4d546c`, regression fix `5f45e716` | approved | n/a |
| 3 User redirect | sequential | `88704687..e8172656` | approved | n/a |
| 4 Dialog shell additions | sequential | `1035518b..041a659c` | approved after 1 fix round | n/a |
| 5 Shared reference chips | sequential | `2a343df1..27b223b7` | approved after 1 fix round | n/a |
| 6 Chat domain and server | sequential | `48b99942..1e46ceea` | approved after 1 fix round | n/a |
| 7 Chat remote functions and UI | sequential | `4b0d6066..9f9030ea` | approved after 1 fix round | n/a |
| 8 Dev fixture and seeds | sequential | `2d719a4c..45bfa507` | approved after 1 fix round | n/a |
| 9 Playwright technical checks | sequential | `f576e7ed..0e397425` | approved after 1 fix round | n/a |
| 10 User journeys (+10.8) | sequential | `bae9c232..f2625b31` | approved after 2 fix rounds | n/a |
| Final whole-branch review | sequential | `6f3d0c35..a9bcba18` | with fixes, then all 8 findings addressed | n/a |
| 11 Post-review polish (iteration 2) | sequential | `3b1bb68c..8fe62af6` | approved | n/a |

---

## Scenario ↔ journey matrix

Each `WHEN the user …` scenario added by this change has one e2e Army journey titled `<Requirement> / <Scenario>`. The recorded cache is in `.e2e/cache/`.

| Journey file | Requirement / Scenario |
|---|---|
| `tests/journeys/chat-open.journey.ts` | Chat dialog / Chat opens from the board; Chat dialog / Chat of an unknown project; Opening the chat / Chat opens over a dialog; Opening the chat / Opening the chat returns to it; Opening the chat / Shortcut in the composer; Composer prefilled from the dialog below / Prefilled chip; … / Draft is kept; … / Untouched prefill is replaced; Chat state is kept / Draft survives closing; Chat state is kept / Scroll position survives closing; Dialog actions / Chat action in a dialog header; Chat from the board / Board offers Chat |
| `tests/journeys/chat-compose.journey.ts` | Sending a message / Send a message; … / Blank message is refused; … / Too long message is refused; Threads / Reply goes to the thread; Livespec references in the composer / Choose a request; … / Kind prefix; … / Escape closes the picker only; … / Chip removed as a whole; Forge references in the composer / Issues and pull requests together; … / Choose a pull request; … / Typed number stays text; … / No forge connection; Forge picker failures / Forge read fails |
| `tests/journeys/chat-read.journey.ts` | Conversation / Older messages load on scroll; Widgets / Widget shows the current state; Widgets / Widget of an abandoned change; Widget cards / Change card content; Routing line / Attached message; … / Command routing; … / Redirected routing; … / Not routed yet; Related panel / Waiting request is listed; … / Running now; … / Empty groups; … / Referenced items are listed once |
| `tests/journeys/chat-redirect.journey.ts` | Redirect a message / Redirect to a change; … / Redirect to a new Shaping; … / Redirect to an open Shaping; … / Just answer; … / Current routing is disabled |
| `tests/journeys/reference-chips.journey.ts` | Interactive references / Chip in a text; … / Chip opens the item; … / Forge chip opens the forge; Item dialog content / Requirement text shows chips; Forge chip without a link / Unresolved forge chip label on focus |

Scenarios whose actor is not the user are covered by `bun test` (packages, `tests/web/`, `tests/repo/`) and Playwright (`tests/e2e/chat-*.e2e.ts`, `reference-chips.e2e.ts`, `live.e2e.ts`), as `plan.md` "Scenario → test" lists.

Last gate results, run on `8fe62af6`:
- `bun test`: 7250 pass, 0 fail (4 skip are the opt-in ACP smokes).
- `bun run test:e2e`: 168 pass.
- `bun run test:journeys:replay`: 171 pass.
- `bun run check`: exit 0.

---

## Next step

Run `/opsx-verify`.
