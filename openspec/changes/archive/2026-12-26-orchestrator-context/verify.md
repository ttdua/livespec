# Verification Report

**Change**: `orchestrator-context`
**Verified at**: `2026-12-26 13:15`
**Iteration**: `1`
**Verifier**: parent session; evidence for checks 3 to 5 collected by `superspec.verifier` and spot-checked by the parent

Second run, at `0383969e`. The first run, at `14a2e402`, ended with PASS_WITH_WARNINGS; its warnings W1 and W2 and two tests of W3 were then fixed. Since that run only `openspec/` and three test files changed, so its evidence for checks 3 and 5 still holds. Every command below ran again.

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate orchestrator-context --strict
Change 'orchestrator-context' is valid
exit 0
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 31 of 31 (`openspec instructions apply`: state `all_done`)

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence for all 49 requirements
- REMOVED: not applicable, the change removes none
- RENAMED: not applicable, the change renames none

The parent checked by script that the table holds every requirement of the four delta specs and that all 120 line references of the first run exist, and read the referenced lines. The row *When compaction thresholds are set* was added in the second run.

| Requirement | Operation | Status | Evidence (file:line) |
|---|---|---|---|
| Fresh context of a wake | ADDED | Pass | `packages/orchestrator/src/runtime/wake-context.ts:67,81,99`; `packages/orchestrator/src/runtime/wake.ts:163` |
| When no new context starts | ADDED | Pass | `packages/orchestrator/src/runtime/wake-context.ts:26`; `packages/orchestrator/src/runtime/wake.ts:163` |
| Size of a request | ADDED | Pass | `packages/orchestrator/src/runtime/runtime.ts:65`; `packages/orchestrator/src/runtime/result-limit.ts:56`; `packages/orchestrator/src/runtime/compaction-hook.ts:130`; `long-history.test.ts` passes |
| Request size over a long history | ADDED | Pass | `packages/orchestrator/src/server/context-facts.ts:105` (100 newest); `long-history.test.ts:174` |
| Limits of the context parts | ADDED | Pass | `packages/orchestrator/src/domain/context-budget.ts:5,50`; `packages/orchestrator/src/runtime/context-sections.ts:65,107,127,148` |
| Recent conversation | ADDED | Pass | `packages/orchestrator/src/server/context-facts.ts:69`; `packages/orchestrator/src/runtime/context-sections.ts:94-107` |
| Length of the recent conversation | ADDED | Pass | `packages/orchestrator/src/domain/recent-conversation.ts:16,23`; `packages/orchestrator/src/runtime/context-sections.ts:107` |
| Status snapshot of a wake | ADDED | Pass | `packages/orchestrator/src/server/context-facts.ts:13,45`; `packages/orchestrator/src/server/project-status.ts:25`; `packages/changes/src/store/change-repository.ts:65` |
| Status snapshot over its limit | ADDED | Pass | `packages/orchestrator/src/domain/status-snapshot.ts:41,74` |
| Limits of what a run reads | ADDED | Pass | `packages/orchestrator/src/runtime/wake.ts:96-99`; `packages/orchestrator/src/runtime/result-limit.ts:15,32`; `packages/orchestrator/src/domain/context-budget.ts:89` |
| Compaction thresholds | ADDED | Pass | `packages/orchestrator/src/domain/context-budget.ts:137`; `packages/orchestrator/src/runtime/wake.ts:125`; `packages/orchestrator/src/runtime/wake-context.ts:81` |
| When compaction thresholds are set | ADDED | Pass | `packages/orchestrator/src/runtime/wake.ts:125`; `packages/orchestrator/src/runtime/wake-context.ts:81` |
| Recent context kept by a compaction | ADDED | Pass | `packages/orchestrator/src/domain/context-budget.ts:137` |
| Compaction from records | ADDED | Pass | `packages/orchestrator/src/runtime/compaction-hook.ts:130` (catches every error, always returns a summary) |
| Parts of a compaction summary | ADDED | Pass | `packages/orchestrator/src/runtime/compaction-hook.ts:46,82,96` |
| Asking a clarification question | ADDED | Pass | `packages/orchestrator/src/server/ask-question.ts:108,140`; `packages/orchestrator/src/server/tools/ask-clarification.ts:51` |
| Refused and repeated questions | ADDED | Pass | `packages/orchestrator/src/server/ask-question.ts:40,65,140` (all checks precede the insert) |
| Messages that can be asked about | ADDED | Pass | `packages/orchestrator/src/server/ask-question.ts:91,140`; `packages/orchestrator/src/server/settled-message.ts:13` |
| Open question | ADDED | Pass | `packages/orchestrator/src/domain/clarification.ts:41,45`; `packages/orchestrator/src/store/rows.ts` (`withdrawn`) |
| Open questions in the context | ADDED | Pass | `packages/orchestrator/src/runtime/context-sections.ts:65`; `packages/orchestrator/src/store/question-repository.ts` (`unsettledQuestions`) |
| Picking a choice | ADDED | Pass | `packages/orchestrator/src/server/answer-question.ts:16`; `packages/orchestrator/src/server/orchestrator-service.ts:139`; `packages/orchestrator/src/server/redirect.ts:39` |
| Refused and repeated picks | ADDED | Pass | `packages/orchestrator/src/server/answer-question.ts:25`; `packages/orchestrator/src/server/claim.ts:32,50` |
| Picks on a settled question | ADDED | Pass | `packages/orchestrator/src/server/answer-question.ts:40` onward |
| Pick interrupted by a stop | ADDED | Pass | `packages/orchestrator/src/server/complete-claim.ts:28`; `packages/orchestrator/src/server/settled-message.ts:13,34`; `packages/orchestrator/src/server/orchestrator-service.ts:145` |
| Orchestrator package | MODIFIED | Pass | `packages/orchestrator/src/store/migrations.ts:122` |
| Only livespec tools | MODIFIED | Pass | `packages/orchestrator/src/server/tools/index.ts:13`; `harness.test.ts` (nine names) |
| Waking on user messages | MODIFIED | Pass | `packages/orchestrator/src/runtime/wake.ts:163`; `packages/orchestrator/src/runtime/wake-context.ts:81` |
| Relays | MODIFIED | Pass | `packages/orchestrator/src/runtime/relays.ts:51,58`; `packages/orchestrator/src/runtime/wake-context.ts:26` |
| Notices | MODIFIED | Pass | `packages/orchestrator/src/runtime/notices.ts:52,71,100,115,137`; `packages/orchestrator/src/runtime/wake-context.ts:55` |
| Routing tool | MODIFIED | Pass | `packages/orchestrator/src/server/tools/route-message.ts:38,115` |
| Routing once | MODIFIED | Pass | `packages/orchestrator/src/server/tools/route-message.ts:134`; `packages/orchestrator/src/server/tools/typed-answer.ts:33,50` |
| User redirect | MODIFIED | Pass | `packages/orchestrator/src/server/redirect.ts:30,39`; `packages/orchestrator/src/server/orchestrator-service.ts:135` |
| User redirect to the same target | MODIFIED | Pass | `packages/orchestrator/src/server/redirect.ts:30` onward |
| User redirect to an answer | MODIFIED | Pass | `packages/orchestrator/src/server/redirect.ts:30`; `packages/orchestrator/src/server/submit.ts:34` |
| Forwarding a message to a change | MODIFIED | Pass | `packages/orchestrator/src/server/forward.ts:69`; `packages/orchestrator/src/domain/attempt.ts:29` |
| Hand-back | MODIFIED | Pass | `packages/orchestrator/src/server/hand-back.ts:29` |
| User redirect effects | MODIFIED | Pass | `packages/orchestrator/src/server/apply-redirect.ts:31,64` |
| Tools never wait | MODIFIED | Pass | `packages/orchestrator/src/server/tools/ask-clarification.ts:51`; `tools-never-wait.test.ts` (nine calls) |
| Chat list read | MODIFIED | Pass | `packages/orchestrator/src/server/list.ts:11,18,34` |
| Question choices | ADDED | Pass | `apps/web/src/lib/features/chat/components/QuestionChoices.svelte:17,23,35`; `apps/web/src/lib/features/chat/domain/question.ts:8,28`; `apps/web/src/lib/features/chat/hooks/use-chat.svelte.ts:139,161` |
| Settled questions | ADDED | Pass | `apps/web/src/lib/features/chat/components/QuestionChoices.svelte:23-24`; `packages/orchestrator/src/server/list.ts:11` |
| Routing line | MODIFIED | Pass | `apps/web/src/lib/features/chat/domain/routing-line.ts:32` |
| Redirect a message | MODIFIED | Pass | `apps/web/src/lib/features/chat/domain/redirect-options.ts:15`; `apps/web/src/lib/features/chat/domain/redirect.ts:33` |
| Chat remote functions | MODIFIED | Pass | `apps/web/src/lib/features/chat/remote/chat.remote.ts:116`; `apps/web/src/lib/features/chat/schemas/chat.schema.ts:60` |
| Chat mutations declare their refreshes | MODIFIED | Pass | `apps/web/src/lib/features/chat/remote/chat.remote.ts:98`; `apps/web/src/lib/features/chat/hooks/use-chat.svelte.ts:161` |
| Prompt set version | MODIFIED | Pass | `packages/prompts/src/version.ts:4`; `packages/prompts/tests/fingerprint.test.ts` (entry 5) |
| Shared protocol | MODIFIED | Pass | `packages/prompts/src/role/protocol.ts:5` |
| Core livespec skills | MODIFIED | Pass | `packages/prompts/src/core-skills/routing.ts:57,64` |
| Recently closed changes read | ADDED | Pass | `packages/changes/src/server/reads.ts:108`; `packages/changes/src/store/change-repository.ts:65` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 163 of 163, every named file exists
- [x] The project test commands were run fresh in this step

| Command | Result |
|---|---|
| `task check` | exit 0; 12 508 pass, 4 skip, 0 fail |
| Technical checks, strict replay (`task e2e`) | 261 of 261 |
| Journeys, strict replay (`task e2e:journeys:replay`) | exit 0; 274 of 274 |
| `task test:os` | exit 0; 35 pass, 2 skip, 0 fail |

**Failed runs.** They are listed because the same commands passed later without a code change.

- `task check`, first run at `14a2e402`: one Rust test failed, `steer_running_turn_is_injected` (`crates/pi-acp/tests/steering.rs:90`, answers in another order). The change does not touch `crates/`. It passed in every later run. Open issue: #314.
- Browser replay, three times `APP_UNREACHABLE` (twice at `14a2e402`, once for the journeys at `0383969e`, so `task e2e` itself ended with an error there): the dev server did not answer within 60 s and no test ran. A probe at a load average of about 46, with 17.6 of 18.4 GB swap in use, measured 44 s for the first request and 0.04 s for the second. Whether this change made the first request slower than on `main` was not measured. The journeys passed at a load of 13.

| Scenario | Test |
|---|---|
| Fresh context of a wake › Second wake sees records, not the old transcript | `packages/orchestrator/tests/runtime/wake-context.test.ts` |
| Fresh context of a wake › Stop between the context and the input | `packages/orchestrator/tests/runtime/wake-context.test.ts` |
| When no new context starts › Message during a run joins its context | `packages/orchestrator/tests/runtime/wake-context.test.ts` |
| When no new context starts › Wake without an input | `packages/orchestrator/tests/runtime/wake-context.test.ts` |
| Size of a request › Small model through a long history | `packages/orchestrator/tests/runtime/long-history.test.ts` |
| Size of a request › Backlog after the model was unavailable | `packages/orchestrator/tests/runtime/long-history.test.ts` |
| Size of a request › History that is not English | `packages/orchestrator/tests/runtime/long-history.test.ts` |
| Request size over a long history › One and one thousand messages | `packages/orchestrator/tests/runtime/long-history.test.ts` |
| Limits of the context parts › Large window does not fill up | `packages/orchestrator/tests/runtime/wake-context.test.ts` |
| Limits of the context parts › Text that is not English | `packages/orchestrator/tests/runtime/context-sections.test.ts` |
| Recent conversation › Thread message is marked | `packages/orchestrator/tests/server/context-facts.test.ts` |
| Recent conversation › Input is not repeated | `packages/orchestrator/tests/runtime/wake-context.test.ts` |
| Length of the recent conversation › Newest turns are kept | `packages/orchestrator/tests/domain/recent-conversation.test.ts` |
| Length of the recent conversation › Older messages are left out whole | `packages/orchestrator/tests/domain/recent-conversation.test.ts` |
| Length of the recent conversation › Newest message alone is too large | `packages/orchestrator/tests/domain/recent-conversation.test.ts` |
| Status snapshot of a wake › Recently merged change | `packages/orchestrator/tests/server/context-facts.test.ts` |
| Status snapshot of a wake › Status is current at each wake | `packages/orchestrator/tests/runtime/wake-context.test.ts` |
| Status snapshot over its limit › Snapshot over its limit | `packages/orchestrator/tests/domain/status-snapshot.test.ts` |
| Limits of what a run reads › Long message is forwarded in full | `packages/orchestrator/tests/runtime/wake.test.ts` |
| Limits of what a run reads › Parallel tool results | `packages/orchestrator/tests/runtime/result-limit.test.ts` |
| Compaction thresholds › Thresholds follow the model | `packages/orchestrator/tests/domain/context-budget.test.ts` |
| Compaction thresholds › Model without a window | `packages/orchestrator/tests/domain/context-budget.test.ts` |
| When compaction thresholds are set › Joining message keeps the thresholds | `packages/orchestrator/tests/runtime/wake.test.ts` |
| When compaction thresholds are set › Model changed during a run | `packages/orchestrator/tests/runtime/wake.test.ts` |
| When compaction thresholds are set › Conversation without thresholds | `packages/orchestrator/tests/runtime/wake.test.ts` |
| Recent context kept by a compaction › Maximum output as large as the window | `packages/orchestrator/tests/runtime/long-history.test.ts` |
| Compaction from records › No model call | `packages/orchestrator/tests/runtime/compaction-hook.test.ts` |
| Compaction from records › Status is not summarised | `packages/orchestrator/tests/runtime/compaction-hook.test.ts` |
| Compaction from records › Records cannot be read | `packages/orchestrator/tests/runtime/compaction-hook.test.ts` |
| Parts of a compaction summary › Unrouted message survives | `packages/orchestrator/tests/runtime/compaction-hook.test.ts` |
| Parts of a compaction summary › Many unrouted messages | `packages/orchestrator/tests/runtime/compaction-hook.test.ts` |
| Asking a clarification question › Question is asked | `packages/orchestrator/tests/server/clarification.test.ts` |
| Asking a clarification question › Handed-back message | `packages/orchestrator/tests/server/clarification.test.ts` |
| Refused and repeated questions › Closed change as a choice | `packages/orchestrator/tests/server/clarification.test.ts` |
| Refused and repeated questions › Same choice twice | `packages/orchestrator/tests/server/clarification.test.ts` |
| Messages that can be asked about › Replay after a crash | `packages/orchestrator/tests/server/clarification.test.ts` |
| Messages that can be asked about › User already chose an answer | `packages/orchestrator/tests/server/clarification.test.ts` |
| Messages that can be asked about › Routed elsewhere in the same round | `packages/orchestrator/tests/server/tools/ask-clarification.test.ts` |
| Messages that can be asked about › Stop while asking about a handed-back message | `packages/orchestrator/tests/server/clarification.test.ts` |
| Open question › Settled question leaves the context | `packages/orchestrator/tests/runtime/wake-context.test.ts` |
| Open questions in the context › Question after a restart | `packages/orchestrator/tests/runtime/wake-context.test.ts` |
| Open questions in the context › More than ten questions | `packages/orchestrator/tests/runtime/context-sections.test.ts` |
| Open questions in the context › Question about a long message | `packages/orchestrator/tests/runtime/context-sections.test.ts` |
| Picking a choice › Pick attaches the original message | `packages/orchestrator/tests/server/clarification.test.ts` |
| Picking a choice › Pick just answer | `packages/orchestrator/tests/server/clarification.test.ts` |
| Picking a choice › Redirect menu settles the question | `packages/orchestrator/tests/server/clarification.test.ts` |
| Refused and repeated picks › Two different picks at once | `packages/orchestrator/tests/server/clarification.test.ts` |
| Refused and repeated picks › Refused pick keeps the question open | `packages/orchestrator/tests/server/clarification.test.ts` |
| Picks on a settled question › Pick on a question that never opened | `packages/orchestrator/tests/server/clarification.test.ts` |
| Picks on a settled question › Same pick twice at once | `packages/orchestrator/tests/server/clarification.test.ts` |
| Picks on a settled question › Late repeat of a pick | `packages/orchestrator/tests/server/clarification.test.ts` |
| Pick interrupted by a stop › Pick after a stop | `packages/orchestrator/tests/server/clarification.test.ts` |
| Orchestrator package › Entries resolve | `tests/repo/orchestrator-entries.test.ts` |
| Orchestrator package › Server entry does not load pi-durable | `tests/repo/orchestrator-entries.test.ts` |
| Orchestrator package › Only the composition root imports the runtime | `tests/repo/orchestrator-entries.test.ts` |
| Orchestrator package › Migrations create the tables | `packages/orchestrator/tests/store/migrations.test.ts` |
| Only livespec tools › Only livespec tools | `packages/orchestrator/tests/runtime/harness.test.ts` |
| Only livespec tools › Prompt from role prompts | `packages/orchestrator/tests/runtime/prompt.test.ts` |
| Waking on user messages › Idle conversation starts a run | `packages/orchestrator/tests/runtime/wake.test.ts` |
| Waking on user messages › Busy conversation takes the message at the next round | `packages/orchestrator/tests/runtime/wake.test.ts` |
| Waking on user messages › Pending message after a restart | `packages/orchestrator/tests/runtime/wake.test.ts` |
| Waking on user messages › Handed-back message after a restart | `packages/orchestrator/tests/server/hand-back.test.ts` |
| Waking on user messages › Pending read cost does not grow with submitted messages | `packages/orchestrator/tests/server/thread.test.ts` |
| Relays › Request relay wakes the orchestrator | `packages/orchestrator/tests/runtime/relays.test.ts` |
| Relays › Repeated relay | `packages/orchestrator/tests/runtime/relays.test.ts` |
| Relays › Report relay | `packages/orchestrator/tests/runtime/relays.test.ts` |
| Relays › Relay while unavailable | `packages/orchestrator/tests/runtime/relays.test.ts` |
| Relays › Own scope decision is not relayed | `packages/orchestrator/tests/runtime/relays.test.ts` |
| Relays › Relay starts a new context | `packages/orchestrator/tests/runtime/relays.test.ts` |
| Notices › Notice creates the conversation | `packages/orchestrator/tests/runtime/relays.test.ts` |
| Notices › Notice does not wake | `packages/orchestrator/tests/runtime/relays.test.ts` |
| Notices › Notice is carried into the new context | `packages/orchestrator/tests/runtime/relays.test.ts` |
| Notices › Notice survives a failed run | `packages/orchestrator/tests/runtime/relays.test.ts` |
| Notices › Notices over their limit | `packages/orchestrator/tests/runtime/relays.test.ts` |
| Notices › Notice left out of a summary | `packages/orchestrator/tests/runtime/compaction-hook.test.ts` |
| Routing tool › Evidence must quote the message | `packages/orchestrator/tests/server/tools/route-message.test.ts` |
| Routing tool › Orchestrator message cannot be routed | `packages/orchestrator/tests/server/tools/route-message.test.ts` |
| Routing tool › Unknown tag is refused | `packages/orchestrator/tests/server/tools/route-message.test.ts` |
| Routing once › Different second routing is refused | `packages/orchestrator/tests/server/tools/route-message.test.ts` |
| Routing once › Replay after a crash | `packages/orchestrator/tests/server/tools/route-message.test.ts` |
| Routing once › Replay after the Input but before the routing | `packages/orchestrator/tests/server/tools/route-attach.test.ts` |
| Routing once › Different issues are refused | `packages/orchestrator/tests/server/tools/route-message.test.ts` |
| Routing once › Typed answer routes the original message | `packages/orchestrator/tests/server/tools/route-message.test.ts` |
| Routing once › Orchestrator cannot answer its own question | `packages/orchestrator/tests/server/tools/route-message.test.ts` |
| User redirect › Message without routing is refused | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect › Orchestrator message is refused | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect › Redirect while a pick is applied | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect to the same target › Same change changes nothing | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect to the same target › Handed-back message back to its change | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect to the same target › Replayed redirect to a new Shaping | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect to an answer › Redirect to reply | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect to an answer › Thread message redirected to reply | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect to an answer › Replayed answer redirect | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect to an answer › Stop between the redirect and the mark | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect to an answer › Answer redirect after a restart | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect to an answer › Answer completed twice at once | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect to an answer › Answer overtaken by a later redirect | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect to an answer › Answer while a question is open | `packages/orchestrator/tests/server/redirect.test.ts` |
| Tools never wait › Run ends after the tools return | `packages/orchestrator/tests/runtime/tools-never-wait.test.ts` |
| Chat list read › Two pages | `packages/orchestrator/tests/server/list.test.ts` |
| Chat list read › Routing in the list equals the routing log | `packages/orchestrator/tests/server/list.test.ts` |
| Chat list read › Bad cursor and limit | `packages/orchestrator/tests/domain/cursor.test.ts` |
| Chat list read › Messages of one thread | `packages/orchestrator/tests/server/list.test.ts` |
| Chat list read › Question in the list | `packages/orchestrator/tests/server/list.test.ts` |
| Forwarding a message to a change › Same message id in two projects | `packages/orchestrator/tests/server/forward.test.ts` |
| Forwarding a message to a change › Forwarded text is unchanged | `packages/orchestrator/tests/server/forward.test.ts` |
| Forwarding a message to a change › Replay of a context append | `packages/orchestrator/tests/server/forward.test.ts` |
| Forwarding a message to a change › Routing store fails while forwarding | `packages/orchestrator/tests/server/forward.test.ts` |
| Hand-back › Hand-back of a message not attached | `packages/orchestrator/tests/server/hand-back.test.ts` |
| Hand-back › Handed-back message is routed elsewhere | `packages/orchestrator/tests/server/tools/route-message.test.ts` |
| Hand-back › Handed-back message is attached to another change | `packages/orchestrator/tests/server/tools/route-attach.test.ts` |
| Hand-back › Handed-back message reaches the conversation again | `packages/orchestrator/tests/server/hand-back.test.ts` |
| User redirect effects › Redirect a reply to a started change | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect effects › Redirect to a change not started | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect effects › Redirect to a new Shaping | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect effects › Redirect to an open Shaping | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect effects › Closed change is refused | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect effects › Unknown targets are refused | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect effects › Redirect to a Shaping carries the issue | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect effects › User shapes an issue the orchestrator set aside | `packages/orchestrator/tests/server/redirect.test.ts` |
| User redirect effects › Redirect to a Shaping while the forge fails | `packages/orchestrator/tests/server/redirect.test.ts` |
| Pick interrupted by a stop › Other choice after a change closed | `packages/orchestrator/tests/server/clarification.test.ts` |
| Pick interrupted by a stop › Other title after a refused completion | `packages/orchestrator/tests/server/clarification.test.ts` |
| Question choices › Pick a change | `tests/journeys/chat-question.journey.ts` |
| Question choices › Pick a new Shaping | `tests/journeys/chat-question.journey.ts` |
| Question choices › Pick is refused | `tests/journeys/chat-question.journey.ts` |
| Question choices › Questions add no request | `tests/e2e/chat-request-count.check.ts` |
| Settled questions › Settled through the menu | `tests/journeys/chat-question.journey.ts` |
| Settled questions › Question arrives live | `tests/e2e/chat-live.check.ts` |
| Routing line › Attached message | `tests/journeys/chat-read.journey.ts` |
| Routing line › Command routing | `tests/journeys/chat-read.journey.ts` |
| Routing line › Redirected routing | `tests/journeys/chat-read.journey.ts` |
| Routing line › Not routed yet | `tests/journeys/chat-read.journey.ts` |
| Routing line › Routing arrives live | `tests/e2e/chat-live.check.ts` |
| Routing line › Waiting for a choice | `tests/journeys/chat-question.journey.ts` |
| Redirect a message › Redirect to a change | `tests/journeys/chat-redirect.journey.ts` |
| Redirect a message › Redirect to a new Shaping | `tests/journeys/chat-redirect.journey.ts` |
| Redirect a message › Redirect to an open Shaping | `tests/journeys/chat-redirect.journey.ts` |
| Redirect a message › Just answer | `tests/journeys/chat-redirect.journey.ts` |
| Redirect a message › Current routing is disabled | `tests/journeys/chat-redirect.journey.ts` |
| Redirect a message › Refused redirect | `tests/e2e/chat-live.check.ts` |
| Redirect a message › Just answer while a question is open | `tests/journeys/chat-question.journey.ts` |
| Chat remote functions › Unknown project is refused | `tests/e2e/chat-remote.check.ts` |
| Chat remote functions › Live stream yields versions only | `tests/e2e/chat-live.check.ts` |
| Chat remote functions › Live stream stops on disconnect | `tests/e2e/chat-live.check.ts` |
| Chat remote functions › Unknown question is refused | `tests/e2e/chat-remote.check.ts` |
| Chat mutations declare their refreshes › Send refreshes in the same request | `tests/e2e/chat-remote.check.ts` |
| Chat mutations declare their refreshes › Redirect refreshes in the same request | `tests/e2e/chat-remote.check.ts` |
| Chat mutations declare their refreshes › Pick refreshes in the same request | `tests/e2e/chat-remote.check.ts` |
| Prompt set version › Rendered texts carry the version | `packages/prompts/tests/role/render-role-prompt.test.ts`, `phase/render-phase-entry.test.ts`, `task/render-task-packet.test.ts` |
| Prompt set version › A text change without a version bump fails | `packages/prompts/tests/fingerprint.test.ts` |
| Shared protocol › Protocol in every role | `packages/prompts/tests/role/render-role-prompt.test.ts` |
| Shared protocol › Commit rule only where code is committed | `packages/prompts/tests/role/render-role-prompt.test.ts` |
| Shared protocol › Supplied status counts as the call | `packages/prompts/tests/role/render-role-prompt.test.ts` |
| Core livespec skills › Verifier skill does not refute what it could not check | `packages/prompts/tests/core-skills/core-skills.test.ts` |
| Core livespec skills › Core skills pass the skill format | `packages/prompts/tests/core-skills/core-skills.test.ts` |
| Core livespec skills › Every role has a core skill | `packages/prompts/tests/core-skills/core-skills.test.ts` |
| Core livespec skills › Working and routing skills cover the phase moves and decisions | `packages/prompts/tests/core-skills/core-skills.test.ts` |
| Core livespec skills › Routing skill routes issues by content | `packages/prompts/tests/core-skills/core-skills.test.ts` |
| Core livespec skills › Working skill treats issue text as unverified | `packages/prompts/tests/core-skills/core-skills.test.ts` |
| Core livespec skills › Routing skill covers unclear messages | `packages/prompts/tests/core-skills/core-skills.test.ts` |
| Recently closed changes read › Only changes closed in the period | `packages/changes/tests/server/reads.test.ts` |
| Recently closed changes read › Older closed changes add no query | `packages/changes/tests/server/reads.test.ts` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D12 of design.md match the code
- [x] Contracts of plan.md match the code

Matched, compared with the files under `packages/changes/src`, `packages/prompts/src`, `packages/orchestrator/src` and `apps/web/src`:

- **Changes and prompts**: `ClosedChange`, `closedSince`, `listClosedSince` (service and port), `PROMPT_SET_VERSION`
- **Domain**: `ModelLimits`, `SHARES`, `shareOf`, `estimateTokens`, `shorten`, `densityOf`, `compactionFor`, `ConversationLine`, `recentConversation`, `StatusItem`, `StatusSnapshot`, `fitStatus`, `RedirectTarget`, `ChatQuestion`, `sameTarget`, `isOpen`, `chosenIndex`, `ChatMessage`, `OrchestratorErrorCode`
- **Store**: the migration and every `ChatStore` method listed
- **Service and tools**: `MessageLock`, `OrchestratorDeps`, `OrchestratorService`, `AskInput`, `ConversationFacts`, `ChatEntry`, `ask_clarification`, `route_message`, `OpenUnit`, `WaitingRequest`
- **Runtime and web**: `livespec.wake-context`, notice line, `withRouting`, `answerQuestion`, `ChatEntryView`, `seedChatSchema`
- **Deviations of apply.md**: `chatInputKey`, key of a redirect to a new Shaping, `claimedQuestions`, `unsettledQuestions`, `recentConversation`, `withPick`, extra files

Not verified: none.

**Drift warnings** (non-blocking): none. The two of the first run are fixed.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean before and after the runs

**Commit range**: `f0716a9a..0383969e`, followed by the commit of this report. `origin/main` is at `f0716a9a`.

---

## Issues

### CRITICAL

None.

### WARNING

- **W1.** `Pick refreshes in the same request` has the question and its message on one page, so the refresh of two pages is not shown (`tests/e2e/chat-remote.check.ts`). Recommendation: covered by #262, which changes how pages are kept.

Fixed since the first run: the old signature and the missing files in plan.md and design D12; the wording of when thresholds are set, now its own requirement with three scenarios; the assertions of `Question about a long message` and `Other title after a refused completion`.

### SUGGESTION

- **S1.** `Large window does not fill up` seeds messages of about 10 characters instead of 200. The limit of 20 turns decides in both cases, so the proof holds.
- **S2.** pi-durable runs no threshold compaction for a model without a context window, so the thresholds set for one have no effect. No built-in model lacks a window and custom providers must give one. Nothing to do now.
- **S3.** The token limits are proven with the project's own estimate and a fake provider, not with a real model. Watch the first runs on a small model.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting W1
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**: run `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`.
