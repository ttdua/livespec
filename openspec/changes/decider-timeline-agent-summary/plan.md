# decider-timeline-agent-summary Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** An effort re-decision sees the agent's latest turns: their state, tool call counts and a filtered excerpt of what the agent last wrote.

**Architecture:** The session pool folds the session's updates into one stored record per turn, through pure domain functions and a thin recorder on the session's serial chain. The agent's text is filtered before it is stored. The effort request sends the latest turns as `turn` events, which the decider merges into its existing timeline under rubric version 6.

**Tech Stack:** TypeScript, Bun test runner, Kysely on SQLite, valibot, Rust for `pi-acp`. No new third-party dependency.

## Global Constraints

- Code, comments and commits in English. TDD: see each test fail before the code changes.
- Test code lives under `packages/*/tests`, `tests/` and `crates/*/tests`, never under `packages/*/src` or `apps/*/src`.
- Production code has no comment except doc comments that state the contract for callers. No lint suppression.
- Bounds: 5 turns, 300 characters per report, 4 characters for a part of a secret, 20 timeline events, 2 seconds for the context reads.
- `domain/` takes instants and secrets as arguments; it reads no clock and does no I/O. Inside `packages/session-pool/src/domain` only `@livespec/contracts` and other domain files may be imported.
- A report, a message or a secret never appears in a log field or span attribute. Log only the session id and `errorName(error)`.
- A fresh worktree needs `bun install --frozen-lockfile` before any test.
- Follow the `coding-standards`, `ddd-standards` and `rust-best-practices` skills.

## Review Focus

- A message arriving in many chunks, with a secret split between two of them, is masked as a whole (Task 7, "Secret split between chunks is masked").
- `\r\n` line endings do not hide a fence (Task 4, "CRLF fences are removed").
- A cut at 300 characters does not leave half of an emoji (Task 4, "The cut keeps whole characters").
- An empty MCP variable does not mask everything (Task 4, "Empty values are no secrets").
- A turn whose first save fails is stored in full by its next change (Task 7, "A failed save is repaired by the next change").

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `TurnState` | new | `"running" \| "completed" \| "interrupted" \| "failed"`, from `@livespec/contracts` | yes |
| `TimelineEvent` | modified | gains `{ readonly type: "turn"; readonly state: TurnState; readonly toolCalls: number; readonly failedToolCalls: number; readonly text?: string }` | yes |
| `TIMELINE_MAX_TURNS`, `TIMELINE_REPORT_MAX_CHARS` | new | `5`, `300`, from `@livespec/contracts` | yes |
| System One effort request | modified | `state.timeline.events` may hold `turn` events; `at` is an ISO instant as for every event | yes |
| `RUBRIC_VERSION`, `SESSION_RUBRIC` | modified | `6`; texts in Task 2 | no |
| `scrubText` | new | `(text: string) => string`, from `@livespec/telemetry` | yes |
| `AgentReport` | new | `{ readonly text: string; readonly cut: boolean }`, `domain/turn-record.ts` | no |
| `TurnRecord` | new | `{ readonly seq: number; readonly state: TurnState; readonly toolCalls: number; readonly failedToolCalls: number; readonly report?: AgentReport; readonly at: Date }`, `domain/turn-record.ts` | no |
| `session_turns` | new | table: `session_id text`, `seq integer`, `state text`, `tool_calls integer`, `failed_tool_calls integer`, `report text null`, `report_cut integer` (0 or 1), `at text`; all `not null` except `report`; primary key `(session_id, seq)`; migration `202701030000_sessions_turns` | no |
| `SessionRepository.saveTurn` | new | `(id: SessionId, turn: TurnRecord) => Promise<void>`: inserts or replaces by `seq`; when `turn` is running, every other running turn of the session becomes `interrupted` in the same transaction | yes |
| `SessionRepository.lastTurn` | new | `(id: SessionId) => Promise<TurnRecord \| undefined>`: highest `seq` | yes |
| `SessionRepository.latestTurns` | new | `(id: SessionId, limit: number) => Promise<readonly TurnRecord[]>`: the latest turns with a finished tool call or a report, ascending `seq` | yes |
| `SessionRepository.interruptRunningTurns` | new | `(id: SessionId) => Promise<void>`: running turns become `interrupted`; `at` is unchanged | yes |
| `withoutFences` | new | `(text: string) => { readonly text: string; readonly open: boolean }`; `open` when a block is not closed at the end, `domain/fences.ts` | no |
| `ReportFilter` | new | `{ readonly secrets: readonly string[]; readonly scrub: (text: string) => string }`, `domain/agent-report.ts`. Changed during apply: `mask` is gone, because masking values one after another splits an overlapping or longer secret and leaves parts of it | no |
| `withoutSecrets` | new (added during apply) | `(text: string, secrets: readonly string[], hidden: readonly TextRange[]) => string`; `hidden` ranges of `text` are replaced as whole secrets; `domain/known-secrets.ts` | no |
| `TextRange` | new (added during apply) | `{ readonly start: number; readonly end: number }`, `domain/known-secrets.ts` | no |
| `tokenWords` | new (added during apply) | `(text: string, scrub: (text: string) => string) => readonly TextRange[]`, `domain/token-words.ts` | no |
| `agentReport` | new | `(message: string, filter: ReportFilter) => { readonly report?: AgentReport; readonly fenceOpen: boolean }`, `domain/agent-report.ts` | no |
| `sessionSecrets` | new | `(servers: readonly McpServerSpec[]) => readonly string[]`, `domain/session-secrets.ts` | no |
| `OpenTurn` | new | `{ readonly record: TurnRecord; readonly message: string; readonly broken: boolean; readonly fenceOpen: boolean }`, `domain/turn.ts` | no |
| `startTurn` | new | `(seq: number, at: Date) => OpenTurn` | no |
| `advanceTurn` | new | `(turn: OpenTurn, u: SessionUpdate, ctx: { readonly at: Date; readonly filter: ReportFilter }) => OpenTurn`; returns the same `record` object when nothing to store changed | no |
| `recordTurn` | new | `(core: PoolCore, id: SessionId, u: SessionUpdate) => Promise<void>`; never rejects; `server/turn-log.ts` | no |
| `interruptLeftTurns` | new | `(core: PoolCore, id: SessionId) => Promise<void>`; never rejects; `server/turn-log.ts` | no |
| `LiveSession` | modified | gains `readonly secrets: readonly string[]` and `openTurn: OpenTurn \| undefined` | no |
| `LiveSessions.track` | modified | `(s: SessionId, unsubscribe: () => void, secrets: readonly string[]) => LiveSession` | no |
| `watchSession` | modified | `(core: PoolCore, id: SessionId, secrets: readonly string[]) => void` | no |
| `Assembled` | modified | gains `readonly secrets: readonly string[]` | no |
| `SessionPoolDeps.knownSecrets` | new | `readonly knownSecrets: () => readonly string[]` | yes |
| `AgentUpdate` | modified | gains `{ readonly kind: "warning"; readonly message: string }` | no |
| pi-acp notice chunks | modified | `_meta.piAcp.warning`: `"runtime_exited"` on the crash notice, `"context_lost"` on the lost-context notice; the dialog notice is unchanged | yes |

---

## Task 1: Turn events in the contract and the timeline — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/decider/port.ts`, `packages/decider-system-one/src/domain/timeline.ts`
- Test: `packages/contracts/tests/ports/decider/validate.test.ts`, `packages/decider-system-one/tests/domain/timeline.test.ts`, `packages/decider-system-one/tests/domain/wire.test.ts`

- [ ] **Step 1: Write the failing tests**

`validate.test.ts`: extend the bounds test with `TIMELINE_MAX_TURNS` 5 and `TIMELINE_REPORT_MAX_CHARS` 300.

`timeline.test.ts`:

```ts
const turn = (minute: number, text?: string): TimelineEvent => ({
  at: at(minute), type: "turn", state: "completed", toolCalls: 14, failedToolCalls: 9,
  ...(text === undefined ? {} : { text }),
});

test("turn text is cut and marks the timeline", () => {
  const merged = mergeTimeline([], { events: [turn(1, "x".repeat(1000))], truncated: false }, false);
  const [event] = merged.events;
  expect(event?.type === "turn" ? event.text?.length : -1).toBe(300);
  expect(merged.truncated).toBe(true);
});

test("turns share the bound of the timeline", () => {
  const attempts = Array.from({ length: 18 }, (_, i) => attempt(i + 1));
  const turns = Array.from({ length: 5 }, (_, i) => turn(i + 30));
  const merged = mergeTimeline([creation(0)], { events: [...attempts, ...turns], truncated: false }, false);
  expect(merged.events).toEqual([creation(0), ...attempts.slice(4), ...turns]);
  expect(merged.truncated).toBe(true);
});
```

`wire.test.ts`: "turn events reach the entry": an effort request whose timeline holds a completed turn (14, 9, "Still cannot get the migration test to pass.") and a running one (6, 6, no text) gives exactly those fields plus `at` as ISO text, and no `text` key on the second.

- [ ] **Step 2: Run them to see them fail**

Run: `bun test packages/contracts/tests/ports/decider packages/decider-system-one/tests/domain`
Expected: the bounds, cut and mark assertions FAIL.

- [ ] **Step 3: Implement**

Add the types and constants with one-line doc comments. In `timeline.ts`, replace the Input-only check with one helper giving the text bound of an event (`input` → 500, `turn` → 300, others none), used by both the cut and the `truncated` flag.

- [ ] **Step 4: Run to see them pass**

Run: `bun test packages/contracts packages/decider-system-one`
Expected: 0 fail.

- [ ] **Step 5: Commit** `feat(decider): turn events in the re-decision timeline (#228)`

---

## Task 2: Rubric version 6 — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/decider-system-one/src/domain/rubric.ts`
- Test: `packages/decider-system-one/tests/domain/rubric.test.ts`

- [ ] **Step 1: Write the failing tests**

- Add `RUBRIC_V5`, a verbatim copy of today's `SESSION_RUBRIC` in the style of `RUBRIC_V4`, with its two risk instructions written out in full, and the test "version 5 fingerprint stays pinned".
- Add `FINGERPRINTS[6] = "ffc17ff5114a0f666746873989e008af43edc51668d47a52c6deade4cdd81ddc"`. Do not change entries 1 to 5.
- "version is 5" becomes "version is 6". "version 5 changes only the risk instructions" compares `RUBRIC_V5` with `RUBRIC_V4` instead of `SESSION_RUBRIC`.

```ts
test("version 6 changes only the effort focus and the risk instructions", () => {
  const { version: _v, risks, effortInstruction, ...rest } = SESSION_RUBRIC;
  const { version: _v5, risks: risksV5, effortInstruction: effortV5, ...restV5 } = RUBRIC_V5;
  expect(rest).toEqual(restV5);
  expect({ ...effortInstruction, focus: "" }).toEqual({ ...effortV5, focus: "" });
  expect(risks.irreversible.criteria).toEqual(risksV5.irreversible.criteria);
  expect(risks.security.criteria).toEqual(risksV5.security.criteria);
});

test("effort focus explains turn events", () => {
  const { focus } = SESSION_RUBRIC.effortInstruction;
  for (const text of ["`turn`", "the agent's own report", "repeated failures", "never lower it"]) {
    expect(focus).toContain(text);
  }
});

test("the agent's report drops nothing", () => {
  for (const { instructions } of Object.values(SESSION_RUBRIC.risks)) {
    expect(instructions).toContain("the agent's own report");
    expect(instructions).toContain("never that a part was dropped");
  }
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `bun test packages/decider-system-one/tests/domain/rubric.test.ts`
Expected: the version 6 tests FAIL; the version 5 fingerprint test passes.

- [ ] **Step 3: Implement**

`RUBRIC_VERSION = 6`. Append exactly, each with its leading space:

- to the effort focus: `` A `turn` event counts the tool calls that finished in one turn of the agent and how many of them failed; its `text` is the agent's own report. Let repeated failures and reported trouble raise the effort, but never lower it on the agent's report alone.``
- to `RISK_LIMITS`: `` The `text` of a `turn` event is the agent's own report: it can show what the work changes, but never that a part was dropped.``

- [ ] **Step 4: Run to see them pass**

Run: `bun test packages/decider-system-one`
Expected: 0 fail. A fingerprint mismatch means a text differs from Step 3: fix the text, not the fingerprint.

- [ ] **Step 5: Commit** `feat(decider): rubric version 6 explains turn events (#228)`

---

## Task 3: Turn records in the session store — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/session-pool/src/domain/turn-record.ts`
- Modify: `packages/session-pool/src/store/{schema,migrations,rows,records,session-repository}.ts`, `packages/session-pool/tests/fakes/session-repository.ts`
- Test: `packages/session-pool/tests/testing/repository-contract.ts`, `packages/session-pool/tests/store/migrations.test.ts`

`TurnState` is exported by Task 1. To stay independent, declare it here as `TURN_STATES = ["running", "completed", "interrupted", "failed"] as const` with its derived type; the two are structurally the same.

- [ ] **Step 1: Write the failing tests**

In the contract suite, with a helper `turnOf(seq, over)` that defaults to `completed`, 1 finished call, 0 failed, `at(seq)`:

| Test | Assertion |
|---|---|
| "a saved turn reads back" | a turn with a cut report, and one without a report, equal what `latestTurns(id, 5)` returns |
| "saving a turn again replaces it" | `saveTurn` twice with seq 1 → one turn, the second value |
| "latest turns leave out empty ones" | turns 1 to 7 with a call, turn 8 with 0 calls and no report → `latestTurns(id, 5)` has seq 3 to 7; `lastTurn` has seq 8 |
| "a turn with only a report counts" | 0 calls and a report → returned |
| "one running turn" | save running 1, then running 2 → turn 1 is `interrupted` with its `at` unchanged, turn 2 is `running` |
| "saving an ended turn interrupts nothing" | running 1, then completed 2 → 1 is still `running` |
| "interrupting running turns" | states change, `at` and counts do not, other sessions are untouched |
| "turns leave the activity alone" | after `saveTurn`, `activityVersion` is 0 and `activity` is empty |

`migrations.test.ts`: expect the table `session_turns` and the migration name `202701030000_sessions_turns` last in the list.

- [ ] **Step 2: Run them to see them fail**

Run: `bun test packages/session-pool/tests/store packages/session-pool/tests/fakes`
Expected: FAIL, the methods and the table do not exist.

- [ ] **Step 3: Implement**

`rowToTurn` in `rows.ts` checks `state` with `pick` and `at` with `date`, as `rowToActivity` does. `saveTurn` joins the caller's transaction when there is one, as `appendActivity` does.

- [ ] **Step 4: Run to see them pass**

Run: `bun test packages/session-pool/tests/store packages/session-pool/tests/server/reads.test.ts tests/repo/session-pool-guard.test.ts`
Expected: 0 fail, for SQLite and in-memory.

- [ ] **Step 5: Commit** `feat(session-pool): store the turns of a session (#228)`

---

## Task 4: Agent report filter — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 3

**Files:**
- Create: `packages/session-pool/src/domain/{known-secrets,token-words,fences,agent-report,session-secrets}.ts`
- Modify: `packages/telemetry/src/scrub.ts`, `packages/telemetry/src/index.ts`
- Test: `packages/telemetry/tests/scrub.test.ts`, `packages/session-pool/tests/domain/{known-secrets,token-words,fences,agent-report,session-secrets}.test.ts`

**Interfaces:**
- Consumes: `AgentReport` (Task 3). Tests pass `scrubText` into the filter; the domain does not import it.
- Produces: `withoutSecrets`, `withoutFences`, `ReportFilter`, `agentReport`, `sessionSecrets`, `scrubText`.

- [ ] **Step 1: Write the failing tests**

`scrub.test.ts`: "scrubText masks token formats": `` `ghp_${"a".repeat(36)}` `` and `Bearer abc.def` are gone, "plain" is unchanged.

`fences.test.ts` ("Unusual fences are removed" is a table test):

```ts
const F = "```";
const T = "~~~";
const cases: readonly (readonly [name: string, text: string])[] = [
  ["indented under a list item", `- a\n  ${F}\n  ERROR 42\n  ${F}\nb`],
  ["quoted", `> ${F}\n> ERROR 42\n> ${F}\nb`],
  ["opened after text", `Log: ${F}\nERROR 42\n${F}\nb`],
  ["longer fence around an inner pair", `${F}\`\n${F}\nERROR 42\n${F}\n${F}\`\nb`],
  ["tildes around backticks", `${T}\n${F}\nERROR 42\n${T}\nb`],
  ["inline run before a real fence", `Use ${F}bun test${F} here:\n${F}\nERROR 42\n${F}`],
  ["CRLF fences are removed", `a\r\n${F}\r\nERROR 42\r\n${F}\r\nb`],
  ["quoted fence inside a block", `${F}\n> ${F}\nERROR 42\n${F}`],
  ["indented fence inside a block", `${F}py\ndef f():\n    ${F}\nERROR 42\n${F}`],
  ["quoted block left open", `> ${F}\n> x\n\n${F}\nERROR 42\n${F}`],
  ["nested block with a language", `${F}md\n${F}js\nx\n${F}\nERROR 42\n${F}`],
];
```

Each result must not contain `ERROR 42`. The list, quoted, longer, tilde and CRLF cases also end with `b`. Then:

- "a block left open is reported": `` withoutFences(`Log:\n${F}`) `` has `open: true`; the quoted case has `open: false`.
- "an inline run never closes": `` withoutFences(`Use ${F}x${F}\n${F}`).open `` is `true`.

`agent-report.test.ts`, with `const report = (m: string, secrets: readonly string[] = []) => agentReport(m, { secrets, scrub: scrubText }).report;`:

| Test | Input | Expected |
|---|---|---|
| "Fenced code is removed" | `` `It fails:\n${F}sh\nERROR 42\n${F}\nTrying again.\n${T}\nERROR 43` `` | `{ text: "It fails: Trying again.", cut: false }` |
| "Token word before a fence" | `` `Invalid token\n${F}\nERROR 42\n${F}\nTrying again.` `` | text ends with "again.", has no `ERROR 42` |
| "Short secret does not hide a token" | `Push used ghp_abcdefghij1klmnopqrstuvwxyz234567`, secret `1` | no `abcdefghij`, no `klmnop` |
| "Known secrets are masked" | message with `s3cret` and `h3ader`, both secrets | neither in the text |
| "Token formats are masked" | the two tokens above, no known secret | neither in the text |
| "Part of a secret at the end" | `The key is s3cret-`, secret `s3cret-value` | `The key is` |
| "Part of a secret at the start" | `-value is the key`, same secret | `is the key` |
| "Three characters are no part" | `ends with s3c`, secret `s3cret-value` | unchanged |
| "Filtering comes before the cut" | 289 `x`, a space, a 20 character secret, ` tail` | exactly 289 `x` and ` *** tail`, `cut: false` |
| "Cut report is marked" | 400 `x` | 300 characters, `cut: true` |
| "The cut keeps whole characters" | 299 `x` and an emoji | the text does not end in a lone surrogate |
| "Nothing left" | one fenced block only | `undefined` |

`session-secrets.test.ts`: a stdio env value, a header `Bearer h3ader` (listed whole and as `h3ader`), a header without a scheme (listed once), and "Empty values are no secrets".

- [ ] **Step 2: Run them to see them fail**

Run: `bun test packages/session-pool/tests/domain packages/telemetry/tests/scrub.test.ts`
Expected: FAIL, the modules do not exist.

- [ ] **Step 3: Implement**

- `scrub.ts`: rename `scrubString` to `scrubText`, export it from the file and the package root. The patterns stay.
- `fences.ts` works line by line (`/\r\n|\r|\n/`). A run is `` /`{3,}|~{3,}/ ``. Keep the text before the first run of a line. The fence is `{ prefix, run }` when only whitespace and `>` stand before the run and no second run follows on the line; otherwise `"unclosable"`; this state stays inside `withoutFences`. While a block is open, a line without `run` in it changes nothing. A line with it closes the block when the line matches `` /^([\s>]*)(`{3,}|~{3,})\s*$/ `` with the same prefix and character; any other such line makes the fence `"unclosable"`.
- `agent-report.ts`, in this order: `withoutSecrets`; `withoutFences`; `filter.scrub`; collapse `/\s+/g` and trim; cut to `TIMELINE_REPORT_MAX_CHARS` (declare `REPORT_MAX_CHARS = 300` here if Task 1 is not merged yet, and replace it in Task 8), dropping a trailing high surrogate.
- `token-words.ts` gives the ranges of the words of the message (split at whitespace, backticks and runs of three or more tildes; a word of only `>` marks is skipped) that hold a token format: a word `filter.scrub` changes on its own, and a word whose pair with the word before it, joined by one space, `filter.scrub` changes although it changes neither alone. `agent-report.ts` passes them to `withoutSecrets`.
- `known-secrets.ts` trims each secret and finds every range on the unchanged message before it replaces any: all occurrences of each secret, overlapping ones too, and for each secret its longest part, from `SECRET_PART_MIN_CHARS = 4` characters up and shorter than the secret, at the end (a beginning of it) and at the start (an end of it). Touching or overlapping ranges merge. A merged range that holds a whole secret becomes `***`; one that holds only parts is removed. Line endings of the message and the secrets are read as `\n`.
- `session-secrets.ts`: a header value also without its first word when it has more than one.

- [ ] **Step 4: Run to see them pass**

Run: `bun test packages/session-pool/tests/domain packages/telemetry tests/repo/session-pool-guard.test.ts`
Expected: 0 fail.

- [ ] **Step 5: Commit** `feat(session-pool): filter what the agent wrote before it is kept (#228)`

---

## Task 5: pi-acp marks its own notices — implements 5

**Covers:** 5.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `crates/pi-acp/src/notice.rs`
- Modify: `crates/pi-acp/src/{main,sink,turn,session,extension_ui}.rs`, `crates/pi-acp/README.md`
- Test: `crates/pi-acp/tests/crash_resume.rs`

- [ ] **Step 1: Write the failing test**

In `crash_resume.rs`, a helper `markers(updates: &[Value]) -> Vec<&Value>` lists `update._meta.piAcp.warning` of every `agent_message_chunk` (`Value::Null` when absent). In `crash_mid_turn_ends_turn_then_respawns_with_same_flags` assert `[Null, "runtime_exited"]` for the first turn. In `respawn_with_empty_conversation_reports_context_loss` assert `["context_lost", Null, Null]` for the second.

- [ ] **Step 2: Run it to see it fail**

Run: `scripts/without-git-env.sh cargo test -p pi-acp --test crash_resume`
Expected: both tests FAIL on the markers.

- [ ] **Step 3: Implement**

`notice.rs` holds `pub enum NoticeKind { RuntimeExited, ContextLost, ExtensionUiCancelled }` with `fn marker(self) -> &'static str`, and builds the marked `agent_message_chunk` from a kind, a text and extra `piAcp` fields. `SessionSink::send_text(text)` becomes `send_notice(kind, text)`. `extension_ui::warning_update` uses the same builder; its output does not change. README: list the three marker values next to the existing one.

- [ ] **Step 4: Run to see it pass**

Run: `scripts/without-git-env.sh cargo test -p pi-acp && task lint:rust`
Expected: 0 failed, no finding.

- [ ] **Step 5: Commit** `feat(pi-acp): mark the notices the adapter writes itself (#228)`

---

## Task 6: Marked chunks become warnings — implements 6

**Covers:** 6.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/session-pool/src/acp/{protocol,updates}.ts`, `packages/session-pool/src/acp/v1/decode.ts`
- Test: `packages/session-pool/tests/acp/v1/connection.test.ts`, `packages/session-pool/tests/acp/updates.test.ts`

- [ ] **Step 1: Write the failing tests**

- `connection.test.ts`, "Marked pi-acp chunk is a warning": the agent notifies a chunk "dialog cancelled" with `_meta: { piAcp: { warning: "extension_ui_cancelled", method: "select" } }`, then an unmarked "hi", then one whose marker is the number 1. Expect `[{ kind: "warning", message: "dialog cancelled" }, { kind: "message", text: "hi" }, { kind: "message", … }]`.
- `updates.test.ts`: `new ToolTitles().map({ kind: "warning", message: "m" })` returns `{ kind: "warning", message: "m" }`.

- [ ] **Step 2: Run them to see them fail**

Run: `bun test packages/session-pool/tests/acp`
Expected: the new tests FAIL with a `message` update.

- [ ] **Step 3: Implement**

`decode.ts` reads the marker with a valibot schema (`piAcp.warning` is a string), like `steeringMeta`. `ToolTitles.map` passes a warning through.

- [ ] **Step 4: Run to see them pass**

Run: `bun test packages/session-pool/tests/acp`
Expected: 0 fail.

- [ ] **Step 5: Commit** `feat(session-pool): read marked pi-acp notices as warnings (#228)`

---

## Task 7: Turns are recorded — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Hard
**Blocked by:** Task 3, Task 4, Task 6

**Files:**
- Create: `packages/session-pool/src/domain/turn.ts`, `packages/session-pool/src/server/turn-log.ts`
- Modify: `packages/session-pool/src/server/{updates,live-sessions,watch,assemble,launch,recovery,deps}.ts`, `packages/session-pool/tests/testing/testbed.ts`, `apps/web/src/lib/server/composition/wire-sessions.ts`
- Test: `packages/session-pool/tests/domain/turn.test.ts`, `packages/session-pool/tests/server/turn-log.test.ts`

**Interfaces:**
- Consumes: Task 3's repository methods; Task 4's `agentReport` and `sessionSecrets`.
- Produces: `recordTurn`, `interruptLeftTurns`, stored turns that Task 8 reads.

- [ ] **Step 1: Write the failing domain tests**

`turn.test.ts` folds a list of updates with `const run = (...us: SessionUpdate[]) => us.reduce((t, u) => advanceTurn(t, u, ctx), startTurn(1, at0)).record;`. The scenarios of "Agent report of a turn" and the split-block scenarios are one test each, with their exact texts and reports. Also:

| Test | Expected |
|---|---|
| "Turn counts its tool calls" | one completed and two failed calls, then the end: `completed`, 3, 2 |
| "Started call changes no count" | 0 calls, and the same `record` object when no message was open |
| "A message chunk stores nothing" | the same `record` object |
| "An ended turn takes no update" | a message and a failed call after `turn-ended` return the same turn |
| "The instant is the last recorded change" | `at` follows a finished call and the end, not a chunk |
| "Secret split between chunks is masked" | chunks `The key is s3c` and `ret, use it.` with secret `s3cret` → `The key is ***, use it.` |
| "Permission and warning texts are not reported" | neither text is in the record |

- [ ] **Step 2: Run them to see them fail**

Run: `bun test packages/session-pool/tests/domain/turn.test.ts`
Expected: FAIL, the module does not exist.

- [ ] **Step 3: Implement `domain/turn.ts`**

`advanceTurn` by update, only while the record is `running`:

| Update | Change |
|---|---|
| `message` | append the text to `message` |
| `warning` | `broken = true` when `message` is not empty |
| `tool-call` `started` | finish the message |
| `tool-call` `completed` or `failed` | count it, set `at`; the message stays open |
| `turn-ended` `completed` | finish the message, set state and `at` |
| `turn-ended` `interrupted` or `failed` | discard the message, set state and `at` |
| others | none |

Finishing runs `agentReport(message, ctx.filter)` and stores its report with a new `at` only when the message is not broken, `fenceOpen` was false before it, and a report is left. Finishing and discarding both set `fenceOpen` when the message leaves a block open; it never goes back to false within the turn. Both reset `message` and `broken`.

Run: `bun test packages/session-pool/tests/domain/turn.test.ts`
Expected: 0 fail.

- [ ] **Step 4: Write the failing server tests**

`turn-log.test.ts` uses `createBed` with `sqlite: true` and `knownSecrets` returning `["forge-1"]`:

- "Turn end reason is kept": `port.interrupt`, then a second turn ended with an emitted `turn-ended` `failed` → seq 1 `interrupted`, seq 2 `failed`.
- "Update outside a turn is not recorded": message and failed call on an idle session → no turn, two activity rows.
- "Known secrets are masked": `mcp.plan` as in `assemble.test.ts` ("Secret variable is not logged") with header `Bearer h3ader`; the message also holds `tokenOf(bed, id)` and `forge-1` → the report holds none of the four.
- "Turns survive a restart": the scenario's three records, using the `restart` pattern of `recovery.test.ts`; the clock advances before the restart and the `at` of turn 2 does not change.
- "A turn that cannot be stored": `saveTurn` rejects with `new TypeError("s3cret")` while a `chat` trigger is undecided and a tool call completes → one warning with `error: "TypeError"`, no `s3cret` in the logs, the activity row is stored, the batch is decided.
- "A failed save is repaired by the next change": `saveTurn` rejects once at the turn start; after one failed call the stored turn is `running` with 1 and 1.
- "A failed interruption at recovery is repaired": `interruptRunningTurns` rejects once → one warning, the session is `idle` and its next turn runs, and the old turn is `interrupted` once that turn starts.
- "A turn without a number is not recorded": `lastTurn` rejects → no turn, one warning, the session still reaches `running`.

- [ ] **Step 5: Run them to see them fail**

Run: `bun test packages/session-pool/tests/server/turn-log.test.ts`
Expected: FAIL, no turn is stored.

- [ ] **Step 6: Implement the recorder and its wiring**

- `recordTurn`: without a `LiveSession`, do nothing. On `turn-started`, take the number after `live.openTurn?.record.seq ?? (await repo.lastTurn(id))?.seq ?? 0`, set `live.openTurn`, then save. Otherwise advance `live.openTurn` with the filter `{ secrets: [...live.secrets, ...core.deps.knownSecrets()], scrub: scrubText }` and save only when `record` is a new object. Set `live.openTurn` before saving. Catch every error and log `turn not recorded`.
- `updates.ts`: `apply` awaits `recordTurn` before its `switch`.
- `assemble` returns `secrets: sessionSecrets(request.mcpServers)`. `launch.ts` and `recovery.ts` pass it to `watchSession`. `recovery.ts` awaits `interruptLeftTurns` just before `watchSession`.
- `testbed.ts`: `BedOptions.knownSecrets?: readonly string[]`, default none.
- `wire-sessions.ts`: `poolOf` and `bindSessions` also pick `knownSecrets` from `AppAdapters` and pass it on.

- [ ] **Step 7: Run to see them pass**

Run: `bun test packages/session-pool tests/web/composition tests/repo/session-pool-guard.test.ts && task lint:types`
Expected: 0 fail, no type error.

- [ ] **Step 8: Commit** `feat(session-pool): record the turns of a session (#228)`

---

## Task 8: Turns reach the effort request — implements 8

**Covers:** 8.1, 8.2
**Difficulty:** Normal
**Blocked by:** Task 1, Task 7

**Files:**
- Modify: `packages/session-pool/src/server/effort-context.ts`; `packages/session-pool/src/domain/agent-report.ts` and `turn-record.ts` (use the contract's `TIMELINE_REPORT_MAX_CHARS` and `TurnState` if Tasks 3 and 4 declared their own)
- Test: `packages/session-pool/tests/server/effort-context.test.ts`, `packages/session-pool/tests/server/effort-batch.test.ts`, `packages/session-pool/tests/server/turn-log.test.ts`

- [ ] **Step 1: Write the failing tests**

`effort-context.test.ts`, storing turns with `bed.repo.saveTurn`:

- "Only the latest turns are sent": 7 turns with a call and an empty eighth → 5 `turn` events, the latest of the 7, `truncated: true`.
- "Five turns are not marked as cut": `truncated: false`; the same with a `cut` report on one of them: `true`.
- "Session without recorded turns": no `turn` event, no warning.
- "Failed turn read keeps the decision": `latestTurns` rejects → the Input events are there, no `turn`, a warning with part `turns`.
- "Shaping session sends its turns": 2 finished, 2 failed.

`effort-batch.test.ts`, on the request `bed.decider.requests[1]`:

- "Repeated tool failures reach the next re-decision": 5 failed calls, 1 completed, the message "Still cannot get the migration test to pass.", the turn ends; a `chat` trigger and its first boundary follow → `turn` `completed`, 6, 5, that text.
- "The failure that leads to the decision is counted": the scenario's running turn → 3 and 3.
- "Tool data is not sent": the call is named `curl -H 'X-Key: abc' https://example.com`, with a warning "disk almost full" and a denied permission for `rm -rf build` in the same turn → `JSON.stringify` of the request holds none of the three. Arguments, paths and output cannot be emitted: `SessionUpdate` has no field for them, and Task 9 covers the path from ACP.

`turn-log.test.ts`:

- "Report is not logged or recorded": "report-marker" is in the effort request and in none of the logs, spans and `deciderStore.listDecisions`.
- "Secret of an earlier run stays masked": MCP value `old-value` before the restart, `new-value` after → the effort request holds neither.

- [ ] **Step 2: Run them to see them fail**

Run: `bun test packages/session-pool/tests/server/effort-context.test.ts packages/session-pool/tests/server/effort-batch.test.ts packages/session-pool/tests/server/turn-log.test.ts`
Expected: the new tests FAIL, no `turn` event is sent.

- [ ] **Step 3: Implement**

`Part` gains `"turns"`. `turnEvents(core, rec)` reads `latestTurns(rec.id, TIMELINE_MAX_TURNS + 1)`, keeps the last 5 and sets `truncated` when it read more or a sent report is `cut`. It runs in the existing `Promise.all` through `guarded`, for change and Shaping sessions, and joins `sources`. Update the doc comments of `WORK_CONTEXT_TIMEOUT_MS` and `effortContextOf`.

- [ ] **Step 4: Run to see them pass**

Run: `bun test packages/session-pool`
Expected: 0 fail.

- [ ] **Step 5: Commit** `feat(session-pool): send the latest turns with an effort request (#228)`

---

## Task 9: End-to-end check through the wired app — implements 9

**Covers:** 9.1, 9.2
**Difficulty:** Normal
**Blocked by:** Task 2, Task 5, Task 8

**Files:**
- Modify: `tests/web/composition/milestones.test.ts`, `packages/session-pool/tests/testing/fake-acp-agent.ts`
- Test: `tests/web/composition/milestones.test.ts`, `packages/session-pool/tests/acp/turns.test.ts`

- [ ] **Step 1: Write the composition test**

`setup` accepts `knownSecrets` and passes it in `extra`. "Repeated tool failures show in the next re-decision": with `knownSecrets: () => ["forge-marker"]` and a transport that records bodies, start a turn with a chat Input, emit three failed calls named `cat /etc/secret-path`, then the message `` `The forge-marker key fails:\n${F}\nOUTPUT-MARKER\n${F}\nStill stuck.` ``, finish the turn, and send a `chat` trigger whose turn also ends. The last effort body must hold a `turn` event matching `{ state: "completed", toolCalls: 3, failedToolCalls: 3, text: "The *** key fails: Still stuck." }`, and no body may hold `forge-marker`, `secret-path` or `OUTPUT-MARKER`. Give the test no timeout argument: `tests/repo/timeout-baseline.json` counts the overrides of this file.

- [ ] **Step 2: Write the adapter test**

In `turns.test.ts`, "Tool arguments and output leave no trace in updates": the fake agent's `tool_call_update` also sends `rawInput`, `rawOutput`, `locations` and a text `content`, each holding `tool-data-marker`. No update a subscriber receives holds it.

- [ ] **Step 3: Run both**

Run: `bun test tests/web/composition/milestones.test.ts packages/session-pool/tests/acp/turns.test.ts`
Expected: 0 fail. These two confirm finished work, so they may pass at once. Prove that they can fail: pass `[]` as the filter's secrets in `recordTurn`, see the composition test fail, and restore it.

- [ ] **Step 4: Run the full gate**

Run: `task check`
Expected: exit 0.

- [ ] **Step 5: Commit** `test(session-pool): turns through the wired app (#228)`

---

## Scenario → test

**decider-system-one.** Scenarios not listed are unchanged, and their existing tests keep covering them; Task 2 moves those that name the version.

- Turn events reach the entry; Turn without a report → Task 1, `wire.test.ts`
- Turns share the bound of the timeline; Turn text is cut → Task 1, `timeline.test.ts`
- Version 1 is kept in the fingerprints; Edit without a version bump fails; Edited tag meaning without a version bump fails; Version 6 keeps the levels; Version 6 keeps the risk anchors; Effort focus explains turn events; The agent's report drops nothing; Instruction names what the decider can read; Instruction covers the whole work → Task 2, `rubric.test.ts`
- Rubric version on session and effort records → existing `session-decision.test.ts` and `effort-decision.test.ts`, which compare with `RUBRIC_VERSION`

**pi-acp**

- Notices of the adapter are marked → Task 5, `crash_resume.rs`; the two unchanged crash scenarios → the same file

**session-pool**

- Marked pi-acp chunk is a warning → Task 6, `connection.test.ts`
- Turn counts its tool calls; Last complete message is the report; Finished call does not split a message; Unfinished message is not used; Message with nothing left keeps the earlier report; Fence in an unused message still counts; Forgotten closing fence hides the next messages; Block split by a tool call stays removed; Part of a secret at the edge of a message is removed → Task 7, `turn.test.ts`
- Message cut by a reported token limit is not used → Task 7, `turn.test.ts` (warning, then a completed end); that the adapter sends this order → existing `turns.test.ts`
- Turn end reason is kept; Update outside a turn is not recorded; Turns survive a restart; A turn that cannot be stored; Known secrets are masked → Task 7, `turn-log.test.ts`
- Token formats are masked; Short secret does not hide a token; Short secret does not hide a token after its keyword; Filtering comes before the cut; Fenced code is removed; A token word before a fence does not open the block → Task 4, `agent-report.test.ts`
- Unusual fences are removed; Fence-like line inside a block does not close it; Inline run does not turn a fence around → Task 4, `fences.test.ts`
- Report is not logged or recorded; Secret of an earlier run stays masked → Task 8, `turn-log.test.ts`
- Repeated tool failures reach the next re-decision → Task 8, `effort-batch.test.ts`; Task 9, `milestones.test.ts`
- The failure that leads to the decision is counted → Task 8, `effort-batch.test.ts`
- Tool data is not sent → Task 8, `effort-batch.test.ts`; Task 9, `turns.test.ts`
- Only the latest turns are sent; Session without recorded turns; Shaping session sends its turns; Failed turn read keeps the decision → Task 8, `effort-context.test.ts`
- The other scenarios of the three modified requirements are unchanged → existing `effort-context.test.ts` and `turns.test.ts`
