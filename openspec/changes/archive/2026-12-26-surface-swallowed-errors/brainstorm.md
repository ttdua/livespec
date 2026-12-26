## Design Summary

`surface-swallowed-errors` (issue #281, part of #275) gives every place that swallows an error one recorded outcome, so no production error disappears silently.

**Why.** Livespec runs in the background and decides for the user. When a step fails silently, it continues with a worse result and nobody learns why. The clearest case is the build mode advisor: when the deciders fail, the rules answer and no log says so.

**Goals.**

- Every site of a fresh scan has one outcome: handle or return the error, log ids and a code, tolerate only the expected code, or stay silent with the owner's approval.
- A failing decider still answers with the rules, and a warning says so.
- Every changed behaviour has a test that makes the call fail.
- No `catch` block needs a comment to pass `no-empty`.

**Non-goals.** The helpers of #282, other comments (#286), a lint rule (#416) and ignored `Result` values (#417).

**Anti-goals.** Secrets or message text in a log. A failing logger or telemetry call that breaks a request. A log line for a normal situation, such as a missing optional file. An exception approved by an agent.

**What the scan at 4e23d4d4 found.** 27 `catch` blocks that are empty or hold only a comment, and 63 rejection handlers that do nothing or return a constant.

| Group | Sites |
|---|---|
| Changed here: handled, logged or narrowed to the expected code | 37 |
| Silent, approved by the owner | 30 |
| Left to #282: queue tails, atomic file write, process group kill, agent process | 20 |
| Scripts, not production code | 3 |
| **Total** | **90** |

The 29 `catch` blocks that return a constant are outside the issue's count but are reviewed too. Most are correct, such as a failed URL parse. At least one hides a failure: `effort-ask.ts:28` turns a failed Input read into an empty text.

**Existing requirements involved.**

| Capability | Requirement | Effect |
|---|---|---|
| `orchestrator` | User redirect to an answer | Altered: only the call that sets the mark submits the message |
| `units-and-evidence` | Unit classification | Kept: the source is still `rules`. The warning is new behaviour of the composition |
| `composition-root` | Composition failure cleanup; Request scope per HTTP request | Altered: a failed cleanup is reported and the original error still wins |
| `observability` | Daemon log forwarding | Altered: a forwarding failure is noted in the local log file and still never reaches the caller |
| `session-sandbox` | The requirements on host, build and scratch folders | Checked in the specs step: a failed read of git's configuration is logged, and only a missing path counts as missing |

The specs step names any other capability whose behaviour changes.

## Alternatives Considered

### Alternative A: Outcome per site now, lint rule later
- **Approach**: classify and fix every site here. A separate issue adds the lint rule after #280 and #282.
- **Pros**: each site gets the outcome its meaning needs. The owner approves only silence that is really correct.
- **Cons**: until the rule exists, only review stops a new no-op handler.
- **Why not chosen**: n/a (chosen).

### Alternative B: Outcome per site and the lint rule together
- **Approach**: the same fixes, plus a rule against no-op rejection handlers in this change.
- **Pros**: new sites are stopped at once.
- **Cons**: the rule cannot tell a lost error from one the caller already receives, so 11 queue tails would need exceptions that #282 mostly removes. Exceptions would be approved twice, and until #280 a comment can switch the rule off.
- **Why not chosen**: it asks the owner to approve code that is about to go.

### Alternative C: Log at every site, no classification
- **Approach**: replace every silent handler with a warning.
- **Pros**: simple and uniform.
- **Cons**: normal situations fill the log and hide real failures. Errors the caller already handles are reported twice.
- **Why not chosen**: it trades silence for noise.

## Agreed Approach

Alternative A. The same syntax has three meanings here: a lost failure, an expected failure, and an error that someone already receives. Only reading each site tells them apart. The recorded outcomes then become the input of the lint rule in #416.

## Key Decisions

Decided by the owner:

- **Redirect to an answer (first open question).** A `false` mark is not a lost hand-back: the message is already marked at this attempt or a later one, or it is gone. The call then submits nothing and returns the stored record, like a replay. This stops a late redirect from asking the orchestrator an old attempt. The call that set the mark submits, and the start of the runtime submits again if that call was cut off.
- **Lint rule (second open question).** Yes, but in #416, after #280 and #282.
- **Ignored `Result` values** go to #417.
- **These sites stay silent:**

| Group | Sites | Why silence is correct |
|---|---|---|
| A. The reporting channel itself failed | `file-logger.ts:55`, `request.ts:152` and `:182`, `telemetry/client.ts:81` and `:91`, `telemetry/daemon.ts:92`, `commit-listeners.ts:42` | No reliable channel is left, and the request must not fail |
| B. The error already reaches someone | `tuning-queue.ts:18`, `verify/start.ts:173`, `sdk-probe.ts:110`, `session-chain.ts:21`, `daemon.ts:71`, `wire-notifications.ts:84`, `first-load.ts:34`, `use-activity-detail.svelte.ts:27`, `remove-tree.ts:11` and `:22`, `removal.ts:24` | The caller, the query or the next step reports it |
| C. Stopping work that already has a result | `system-one-client.ts:46` and `:47`, `output-pump.ts:38`, `sdk-probe.ts:36` | The result does not change |
| D. Background work in the browser | `use-board.svelte.ts:58`, `use-specs.svelte.ts:15`, `use-chat.svelte.ts:36`, `coalesced.ts:11`, `forge-refresher.ts:163`, `use-composer.svelte.ts:246`, `use-browser-notifications.svelte.ts:23`, `use-notification-permission.svelte.ts:29`, `NotificationsToggle.svelte:8` | The next update or action tries again, or the browser lacks the feature |
| E. Vendored fork | `adapter-bun/src/index.js:33` | Stays equal to upstream; a socket file left behind makes the listen step fail |

The table holds 32 sites: 30 of the scan's 90, plus `telemetry/client.ts:81` and `session-chain.ts:21`, which the scan lists in other groups.

- **Known limit of group D.** When the browser loses the daemon, no log records the failed call.

Proposed by the agent:

- **All three ways the advisor falls back get a warning**: a thrown error, a refused decision, and deciders that all failed so the decider list answered with its own rules. A fix of the `catch` alone would miss the last two.
- **`request.ts:182` is partly fixed.** Today a failing telemetry call also loses the log line. The two become independent.
- **Lint exceptions.** Five synchronous `catch` blocks of group A (`file-logger.ts:55`, `request.ts:152` and `:182`, `telemetry/client.ts:91`, `commit-listeners.ts:42`) need an entry in `lint/exceptions.json`. `design.md` proposes the exact entries for the final review. The other empty blocks of the table outside the fork are rewritten so that they need neither a comment nor an exception.
- **A failure other than "missing" now surfaces.** Checks for a file or folder that treat every error as "missing" will accept only the codes that mean missing. A permission problem that was hidden before can therefore make an operation fail visibly, for example the launch of a sandboxed session.
- **The outcome of every site** is recorded in one table in `design.md`.

## Open Questions

None.
