## ADDED Requirements

### Requirement: Recorded session turns
The pool SHALL store one record per turn of a session, numbered from 1 in turn order across restarts, with its state (`running`, `completed`, `interrupted` or `failed`), the number of its tool calls that completed or failed, the number of those that failed, its report and the instant of its last recorded change. An update that arrives outside a turn SHALL change no record. Turns SHALL NOT change the session's activity rows or activity version.

#### Scenario: Turn counts its tool calls
- **WHEN** a turn runs one tool call that completes and two that fail, and then ends
- **THEN** its record has state `completed`, 3 finished tool calls and 2 failed

#### Scenario: Turn end reason is kept
- **WHEN** one turn of a session is interrupted and the next one fails
- **THEN** their records are numbered 1 and 2 and have the states `interrupted` and `failed`

#### Scenario: Update outside a turn is not recorded
- **WHEN** a message and a failed tool call arrive while the session has no running turn
- **THEN** no turn is stored, and the session's activity shows both

### Requirement: Turns after a restart
A session SHALL have at most one `running` turn. One left by an earlier run of the application SHALL become `interrupted`, with its instant unchanged, before the resumed session handles any update.

#### Scenario: Turns survive a restart
- **WHEN** a session has an ended turn with 4 failed tool calls and a running turn with 1, the application restarts, and the resumed session starts another turn
- **THEN** its records are the first turn unchanged, the second as `interrupted` with its 1 failed call and its instant unchanged, and a third as `running`

### Requirement: Turn recording order and failure
A tool call or a turn end SHALL be recorded before the step boundary it makes is handled. A turn that cannot be stored SHALL log a warning with the error name only, and MUST NOT stop the update from being handled; the next change of the same turn SHALL store the whole turn again. A turn whose number cannot be read when it starts SHALL NOT be recorded. The change to `interrupted` after a restart SHALL be tried again when the session's next turn starts. A turn whose end could not be stored therefore becomes `interrupted` when the next turn starts.

#### Scenario: A turn that cannot be stored
- **WHEN** storing a turn fails during a running session with an undecided `chat` trigger, and a tool call completes
- **THEN** a warning with the error name is logged, the activity row is stored, and the batch is decided

### Requirement: Agent report of a turn
A turn's report SHALL be an excerpt of the last complete message the agent wrote in it that has text left after filtering. A message SHALL be complete when the agent then starts a tool call, or when its turn ends as `completed`; a tool call that completes or fails SHALL NOT end it. A message that is open when its turn is interrupted or fails, when the application restarts, or when a `warning` update arrives MUST NOT be used, nor its text up to the next tool call start.

#### Scenario: Last complete message is the report
- **WHEN** the agent writes "Reading the schema.", starts a tool call that completes, writes "The index is missing." and ends its turn
- **THEN** the turn's report is "The index is missing."

#### Scenario: Finished call does not split a message
- **WHEN** a tool call is running, the agent writes "The index ", the call completes, and the agent writes "is missing." and ends its turn
- **THEN** the turn's report is "The index is missing."

#### Scenario: Unfinished message is not used
- **WHEN** the agent writes "First try failed.", starts a tool call that fails, writes "The next step is" and the turn is interrupted
- **THEN** the turn's report is "First try failed."

#### Scenario: Message cut by a reported token limit is not used
- **WHEN** the agent writes "First try failed.", starts a tool call that fails, writes "The next step is" and its prompt ends with stop reason `max_tokens`
- **THEN** the turn's report is "First try failed."

#### Scenario: Message with nothing left keeps the earlier report
- **WHEN** the agent writes "Checking the logs.", starts a tool call that completes, writes a message that is one fenced block, and ends its turn
- **THEN** the turn's report is "Checking the logs."

### Requirement: Agent report filter
Before a message is stored as a report it SHALL be filtered in this order:
1. known secrets, which are the environment and header values of the session's MCP servers (a header value also without its scheme), the session token, the forge tokens the application has read and the telemetry DSN, are replaced, together with every word that holds a token format on its own or as the value after the word before it; a beginning of one at the end of the message, or an end of one at its start, of at least 4 characters, is removed;
2. fenced code blocks are removed, as "Fenced blocks in a report" defines;
3. every text in a token format the telemetry scrubbing knows is replaced;
4. whitespace is collapsed;
5. the result is cut to its first 300 characters, noting whether it was cut.

#### Scenario: Known secrets are masked
- **WHEN** a session has an MCP server with variable value `s3cret` and one with header `Bearer h3ader`, forge token `forge-1` is known, and the agent writes a complete message holding `s3cret`, `h3ader`, `forge-1` and the session token
- **THEN** the turn's report holds none of the four values

#### Scenario: Part of a secret at the edge of a message is removed
- **WHEN** a session has an MCP variable with value `s3cret-value`, and the agent writes "The key is s3cret-", starts a tool call, and the turn is then interrupted
- **THEN** the turn's report is "The key is"

#### Scenario: Token formats are masked
- **WHEN** the agent writes a complete message holding a `ghp_` token of 36 characters and `Bearer abc.def`, neither known to the application
- **THEN** the turn's report holds neither value

#### Scenario: Short secret does not hide a token
- **WHEN** a session has an MCP variable with value `1`, and the agent writes a complete message holding a `ghp_` token whose tenth character after the prefix is `1`
- **THEN** the turn's report holds no part of the token

#### Scenario: Short secret does not hide a token after its keyword
- **WHEN** a session has an MCP variable with value `er`, and the agent writes a complete message holding `Bearer abc.def`
- **THEN** the turn's report does not hold `abc.def`

#### Scenario: Filtering comes before the cut
- **WHEN** a known secret of 20 characters starts at character 290 of a complete message
- **THEN** the turn's report has at most 300 characters and holds no part of the secret

#### Scenario: Secret of an earlier run stays masked
- **WHEN** a turn's report was stored with its MCP value masked, the application restarts with another value for that variable, and an effort is decided
- **THEN** the effort request holds neither value

### Requirement: Fenced blocks in a report
A run of three or more backticks or tildes anywhere in a line SHALL open a fenced block, and the text from there on SHALL be removed. A block opened by the first run of its line, with nothing but whitespace and `>` marks before it and no second such run after it, SHALL close at the next line that has exactly the same text before its run, and then nothing but a run of the same character at least as long as the opening one. If another line with such a run comes first, or the block was opened any other way, the block SHALL NOT close. A block still open at the end of a message, used or not, SHALL reach the end of the turn: no later message of that turn SHALL give a report.

#### Scenario: Fenced code is removed
- **WHEN** the agent writes a complete message with "It fails:", a block fenced with backticks holding `ERROR 42`, "Trying again.", and a block opened with tildes holding `ERROR 43` that is never closed
- **THEN** the turn's report is "It fails: Trying again."

#### Scenario: Unusual fences are removed
- **WHEN** complete messages hold `ERROR 42` in a block that is indented under a list item, in one that is quoted with `>`, in one opened after text on the same line, and in one fenced with four backticks around an inner pair of three
- **THEN** no report of these messages holds `ERROR 42`

#### Scenario: Inline run does not turn a fence around
- **WHEN** the agent writes a complete message whose first line is "Use", three backticks, "bun test", three backticks and "here:", followed by a block fenced with three backticks holding `ERROR 42`
- **THEN** the turn's report is "Use"

#### Scenario: Fence-like line inside a block does not close it
- **WHEN** a complete message opens a block with three backticks at the start of a line, and the block holds a line of `>` and three backticks, or an indented line of three backticks, or a line of three backticks and `js`, followed by `ERROR 42` and a closing fence
- **THEN** the turn's report does not hold `ERROR 42`

#### Scenario: Fence in an unused message still counts
- **WHEN** the agent writes "Log:" and, on the next line, an opening fence, a warning arrives, the agent starts a tool call, and then writes `ERROR 42`, a closing fence and "Trying again." and ends its turn
- **THEN** the turn has no report

#### Scenario: Block split by a tool call stays removed
- **WHEN** the agent writes "Log:" and, on the next line, an opening fence, starts a tool call, then writes `ERROR 42`, a closing fence and "Trying again.", and ends its turn
- **THEN** the turn's report is "Log:"

#### Scenario: Forgotten closing fence hides the next messages
- **WHEN** the agent writes an opening fence that it never closes, starts a tool call, then writes "Now:", a block fenced the same way holding `ERROR 42`, and "Done.", and ends its turn
- **THEN** the turn has no report

#### Scenario: A token word before a fence does not open the block
- **WHEN** the agent writes a complete message with "Invalid token", a fenced block holding `ERROR 42`, and "Trying again."
- **THEN** the turn's report ends with "again." and does not hold `ERROR 42`

### Requirement: Agent report stays private
An unfiltered message MUST NOT be stored in a turn, and a report MUST NOT be written to a log entry, a span attribute or a decision record.

#### Scenario: Report is not logged or recorded
- **WHEN** a turn with report "report-marker" is stored and an effort is decided under a recording logger and tracer
- **THEN** the effort request holds "report-marker", and no log entry, span attribute or decision record does

## MODIFIED Requirements

### Requirement: Agent session updates over ACP
The adapter SHALL map agent message chunks to `message`, except that a chunk with a text `_meta.piAcp.warning`, which `pi-acp` writes itself, SHALL become a `warning` with the chunk's text, tool calls and their updates to `tool-call` with status `started`, `completed` or `failed`, the prompt's stop reason to `turn-ended` with reason `completed` (`end_turn`; `max_tokens` and `max_turn_requests` also add a `warning` update naming the stop reason), `interrupted` (`cancelled`) or `failed` (`refusal` or an error), and the end of the agent process to `exited`. Usage SHALL be read from the prompt response's `usage` or, for the `pi` profile, from `_meta.piAcp.usage`, and missing fields SHALL count as 0.

#### Scenario: pi usage is read from its metadata
- **WHEN** a `pi` turn ends with `_meta.piAcp.usage` `{ inputTokens: 150, outputTokens: 30, cachedReadTokens: 120, cachedWriteTokens: 5 }`
- **THEN** its `turn-ended` usage is input 150, output 30, cache read 120, cache write 5

#### Scenario: Agent process dies
- **WHEN** the fake agent process exits during a turn
- **THEN** subscribers receive `turn-ended` with reason `failed`, then `exited`

#### Scenario: Marked pi-acp chunk is a warning
- **WHEN** the agent sends an `agent_message_chunk` with text "dialog cancelled" and `_meta.piAcp.warning` `extension_ui_cancelled`, then one without that marker
- **THEN** subscribers receive a `warning` with that text, then a `message`

### Requirement: Effort request events
The pool SHALL send as `input` events the session's delivered Inputs (class, text, enqueue instant), except its context Input and the Inputs of the triggers it sends. A change session SHALL also send `attempt` and `review` events (round and outcome or findings) since its creation, from the change progress port. After those exclusions, Inputs and outcomes SHALL each send at most their latest 20 events. Every session SHALL also send as `turn` events at most its latest 5 recorded turns, the running one included, each with its state, its finished and failed tool calls, its report when it has one, and the instant of its last recorded change. A turn with no finished tool call and no report SHALL be left out and SHALL NOT count toward the 5. The events SHALL be marked as cut when a source left some out or a sent report was cut. A `turn` event MUST NOT carry a tool's name, title, arguments, path or output, nor the text of a warning or permission.

#### Scenario: Inputs are sent without the context and the batch
- **WHEN** a main session received its context Input, an `instruction` "keep the API stable", a queued undelivered `signal` and then a `chat`-triggered `instruction`, and that `chat` batch is decided
- **THEN** the effort request's `input` events hold only "keep the API stable"

#### Scenario: Outcomes since creation are sent
- **WHEN** a main session created at 10:00 of a change with a red attempt at 09:50, a red attempt at 10:20 (round 1) and a review with 3 findings at 10:30 receives a `ci-failed` trigger
- **THEN** the effort request's events hold the 10:20 attempt and the review with 3 findings, and not the 09:50 attempt

#### Scenario: Shaping session sends Inputs and no outcomes
- **WHEN** a `chat` batch of a Shaping session that received its context Input (key `shaping:<id>:context:<session id>:<n>`) and then one `answer` is decided
- **THEN** the change progress port is not called, the request holds the stored phase kind, and its events hold that `answer` only

#### Scenario: Sources are bounded with a flag
- **WHEN** a main session's change has 25 unit attempts since the session's creation and a milestone is decided
- **THEN** the effort request holds the latest 20 attempts, each with its round and outcome, marked as cut

#### Scenario: Excluded Inputs do not count toward the bound
- **WHEN** a main session received its context Input and 20 other delivered Inputs, and a batch is decided whose trigger Input is one more delivered Input
- **THEN** the effort request holds the 20 other Inputs as `input` events and is not marked as cut

#### Scenario: Repeated tool failures reach the next re-decision
- **WHEN** a main session ends a turn in which 5 tool calls failed and 1 completed and the agent last wrote "Still cannot get the migration test to pass.", and its next `chat` batch is decided
- **THEN** the effort request's events hold a `turn` with state `completed`, 6 finished tool calls, 5 failed and that text

#### Scenario: The failure that leads to the decision is counted
- **WHEN** a `chat` trigger is undecided in a running turn with 2 failed tool calls, and a third tool call fails
- **THEN** the effort request made at that boundary holds a `turn` with state `running`, 3 finished tool calls and 3 failed

#### Scenario: Only the latest turns are sent
- **WHEN** a main session with 7 ended turns, each with a finished tool call, followed by one turn with neither a finished tool call nor a report, has a batch decided
- **THEN** the effort request holds the latest 5 of the 7 turns as `turn` events and is marked as cut

#### Scenario: Tool data is not sent
- **WHEN** a tool call titled `curl -H 'X-Key: abc' https://example.com` fails, with argument, path and output texts of its own, a warning "disk almost full" and a denied permission for `rm -rf build` are recorded in the same turn, and the next batch is decided
- **THEN** the effort request counts the failed call and holds none of the title, the argument, path and output texts, the warning's text and the permission's text

#### Scenario: Session without recorded turns
- **WHEN** a session whose turns all ended before turns were recorded has a batch decided
- **THEN** the effort request holds its other events and no `turn` event, and no warning is logged

#### Scenario: Shaping session sends its turns
- **WHEN** a `chat` batch of a Shaping session whose last turn had 2 failed tool calls is decided
- **THEN** the effort request holds a `turn` with 2 finished tool calls and 2 failed

### Requirement: Failed work context read
The phase, outcome, Input and turn reads of an effort request SHALL run in parallel, so they add at most 2 seconds together. A read that fails, or does not answer within 2 seconds, SHALL count as failed and its late answer SHALL be ignored: the request SHALL send the stored phase kind, or none of that source's events, log a warning naming the part and the error name (`timeout` for a late read), and the decision SHALL proceed.

#### Scenario: Failed progress read keeps the decision
- **WHEN** the change progress port fails while a milestone of a main session opened in phase `plan` is decided
- **THEN** the effort request holds phase kind `plan`, its `input` events and no attempt or review, a warning is logged, and the milestone is delivered after the decision

#### Scenario: Hanging progress read is a failure
- **WHEN** the change progress port does not answer within 2 seconds while a `chat` batch of a main session is decided
- **THEN** the effort request is sent with the stored phase kind and no attempt or review, and a warning naming `timeout` is logged

#### Scenario: Failed Input read keeps the decision
- **WHEN** reading the session's Inputs fails while a milestone of a main session is decided
- **THEN** the effort request holds its attempt and review events and no `input` event, a warning naming the Input part is logged, and the decision is made

#### Scenario: Failed turn read keeps the decision
- **WHEN** reading the session's turns fails while a milestone of a main session is decided
- **THEN** the effort request holds its other events and no `turn` event, a warning naming the turn part is logged, and the decision is made
