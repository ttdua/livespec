# Apply Receipt

**Change**: `orchestrator-context`
**Iteration**: `1`
**Applied at**: `2026-12-26 07:49`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.orchestrator-context`
- **Worktree branch**: `orchestrator-context`
- **Feature branch**: `change/orchestrator-context` (created at the scaffold commit `b5bf6945`, because the session already stood in a worktree on `orchestrator-context`)
- **Base branch**: `main` (`f0716a9a`)

---

## Commits

- **Range**: `f0716a9a..6d7ca653`, followed by the commit of this receipt, the verify receipts, and the corrections after the first verify (`707fc8ff..0383969e`, tests and artifacts only)
- **Count**: `50`

---

## Tasks

- **Completed**: `31 of 31` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

## Gates

All at the code of `cc5ad41d`; later commits touch only `openspec/`.

- `task check`: exit 0, 12 508 pass, 4 skip, 0 fail
- Strict browser replay: technical 261 of 261, journeys 274 of 274
- `task test:os`: 35 pass, 2 skip, 0 fail
- The first journeys replay at this code failed with 236 of 274 tests. The Vite dev server reloaded hundreds of unchanged files at 06:55, lost its module transport and answered 500 from then on. What triggered the reload was not found. The second run, on the same commit, passed.

---

## Contract deviations

No contract marked `public` changed. Internal ones, each recorded in plan.md:

- `chatInputKey`: also names the change. After a pick whose change closed, the next change was taken for a replay and got no message.
- Key of a redirect to a new Shaping: also holds a hash of the title, for the same reason.
- `ChatStore.claimedQuestions`: new, returns ids only, so one unreadable row does not stop the start.
- `ChatStore.unsettledQuestions`: takes the project, and leaves out questions behind the `routed_attempt` of their message.
- `recentConversation`: keeps orchestrator messages before the oldest kept user message when they fit, as the spec says.
- `withPick` (chat): takes the entry of the question instead of its id.
- `server/{apply-redirect,settled-message,store-routing,named-issues}.ts`, `store/{question-repository,message-queries}.ts`: extra files that keep imports one way.

## Rulings and limits

Behaviour that stays as it is, for the owner to confirm:

- A run ends after 20 tool rounds (specified before this change). In a test with a backlog of 20 messages and two rounds per message, the model reached 10; the others got the fallback `reply`.
- A compaction can drop the relay that started a run; no part of the summary carries it (design, Risks).
- When the records cannot be read at a wake, the messages wait for the next wake or start, without a message to the user (design D1).
- An input that joins a run which ends in the same moment starts its run in the old context (design D1).
- An interrupted typed answer is completed without its tags and named issues (design D8).
- An Input stored by the previous version, whose routing was lost in a crash right before the upgrade, is sent once more after it.

Tracked: #435 (round limit with a backlog), #436 (relay in a summary), #437 (relay after its notice), #262 (chat entries that left the first page).

Deferred:

- Chat entries that left the first page get no optimistic update or refresh; now also question buttons: #262.
- A relay written as a notice while the model was unavailable cannot be delivered again as an input: pi-durable refuses it. Older than this change; no production path found: #437.
- No end-to-end test for a pick refused with `change-not-found` or `shaping-not-found`.
- Double type imports in `ports.ts`, `apply-redirect.ts` and `complete-claim.ts`.

For finalize: the Purpose of `openspec/specs/orchestrator/spec.md` lists the tools and needs `ask_clarification` by hand, because a delta cannot change it.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `orchestrator-context--task-1` | `b5bf6945..9215eb52` | approved | `8ac03112` |
| 2 | `orchestrator-context--task-2` | `b5bf6945..2bc674a4` | approved after 1 fix round | `4bec5ff5` |
| 3 | `orchestrator-context--task-3` | `b5bf6945..ca36ce6f` | approved after 1 fix round | `e1f4e498` |
| 4 | sequential | `57417416..e581f0f6` | approved after 1 fix round | none |
| 5 | `orchestrator-context--task-5` | `47e7bcad..1e78e271` | approved after 1 fix round | `4f154dba` |
| 6 | `orchestrator-context--task-6` | `47e7bcad..63edb9b0` | re-review asked for more; ruled by the parent after a probe | `5d46c721` |
| 7 | `orchestrator-context--task-7` | `7a9d11e5..c75ed22b` | approved | `0ca55a35` |
| 8 | `orchestrator-context--task-8` | `d7841613..360561f4` | approved | `58195b3c` |
| 9 | `orchestrator-context--task-9` | `7a9d11e5..58aba002` | approved | `0753f6f0` |
| 10 | sequential | `e8bb5a41..cc5ad41d` (fix wave) | whole branch approved, fix wave approved | none |

---

## Next step

Run `/opsx-verify`
