## ADDED Requirements

### Requirement: Shaping session replacement delay
Ensuring without a retry SHALL replace the latest Shaping session only once a delay since that session ended has passed: 10 seconds when no replacement of the Shaping was opened in the last 30 minutes, 30 seconds when one was, and 90 seconds when two or more were. A replacement is a Shaping session of generation 2 or higher; it counts as opened when it is created, also while it waits for a slot.

#### Scenario: First replacement waits 10 seconds
- **WHEN** Shaping `sh-1`'s generation 1 session finished a turn and exits, and its session is ensured
- **THEN** no session is opened before 10 seconds after the exit, and generation 2 is opened at 10 seconds

#### Scenario: Delays grow with the replacements in the window
- **WHEN** each Shaping session of `sh-1` finishes a turn and exits, and its session is ensured after each exit
- **THEN** the first four replacements are opened 10, 30, 90 and 90 seconds after the exit before them

#### Scenario: An elapsed delay adds no wait
- **WHEN** the latest Shaping session ended 10 minutes ago with no replacement in the last 30 minutes, and its session is ensured
- **THEN** the next generation is opened at once

### Requirement: Waiting Shaping session replacement
When the failure cap and the budget allow a replacement but its delay has not passed, ensuring without a retry MUST open none and SHALL schedule one ensure without a retry for when it passes; at most one SHALL be waiting per Shaping. A scheduled ensure that throws SHALL be logged by the Shaping id and the error name.

#### Scenario: Ensuring again while a replacement waits
- **WHEN** a replacement of `sh-1` waits, and its session is ensured twice more before the delay has passed
- **THEN** one ensure is waiting, one session is opened when the delay counted from the exit has passed, and it receives the sources added meanwhile

#### Scenario: A failing scheduled ensure is logged
- **WHEN** opening the replacement throws when the delay has passed
- **THEN** one error names `sh-1` and the error name

### Requirement: Shaping session replacement budget
Ensuring without a retry MUST NOT open a replacement of a Shaping that had 5 or more replacements opened in the last 30 minutes, or 20 or more in the last 24 hours, whatever turns they finished. A replacement opened exactly one window ago or earlier MUST NOT count toward that window.

#### Scenario: Sessions that finish a turn and exit are stopped
- **WHEN** every Shaping session of `sh-1` finishes a turn and exits, and its session is ensured after each exit
- **THEN** after generation 6 exits no session is opened, none is scheduled, and one error names `sh-1`, the count 5 and the 30 minutes

#### Scenario: Sessions that work longer are stopped by the daily limit
- **WHEN** every Shaping session of `sh-1` finishes a turn and exits 10 minutes after it was opened, and its session is ensured after each exit
- **THEN** after generation 21 exits no session is opened, none is scheduled, and one error names `sh-1`, the count 20 and the 24 hours

#### Scenario: The daily limit passes
- **WHEN** the daily limit of `sh-1` was reached, 24 hours pass and its session is ensured
- **THEN** the next generation is opened

#### Scenario: An ensure after the window opens again
- **WHEN** the 30-minute limit of `sh-1` is reached, 30 minutes pass, a source is added and its session is ensured
- **THEN** the next generation is opened and receives that source

#### Scenario: The count survives a restart
- **WHEN** the 30-minute limit of `sh-1` is reached, and its session is ensured without a retry by a newly built service over the same store within the window
- **THEN** no session is opened

### Requirement: Refused Shaping session replacement
When the budget refuses a replacement, ensuring MUST schedule nothing and SHALL log one error naming the Shaping, the count and the window of the limit reached, the shorter window when both are. The failure cap SHALL be checked before the delay and the budget; when it refuses, only its error is logged and nothing is scheduled.

#### Scenario: The window alone opens nothing
- **WHEN** the 30-minute limit of `sh-1` is reached and 30 minutes pass without an ensure
- **THEN** no session is opened

#### Scenario: An ensure within the window is refused
- **WHEN** the 30-minute limit of `sh-1` is reached, a source is added within the window and its session is ensured
- **THEN** no session is opened, and a second error names `sh-1`, the count 5 and the 30 minutes

#### Scenario: The failure cap answers first
- **WHEN** three Shaping sessions of `sh-1` in a row failed without finishing a turn, and its session is ensured
- **THEN** only the failure cap's error is logged, and nothing is scheduled

### Requirement: Retry past the replacement limits
Ensuring with a retry SHALL open the next generation at once when no Shaping session is live, whatever the delay and the budget, and SHALL cancel a waiting replacement. The session it opens SHALL count as a replacement when its generation is 2 or higher.

#### Scenario: A retry passes a spent budget once
- **WHEN** the 30-minute limit of `sh-1` is reached and its session is ensured with a retry, exits after a finished turn, and is ensured without a retry while all six replacements are in the last 30 minutes
- **THEN** the retry opens generation 7 at once, and the later ensure opens none and logs the count 6

#### Scenario: A retry replaces a waiting replacement
- **WHEN** a replacement of `sh-1` waits and its session is ensured with a retry
- **THEN** the next generation is opened at once, and no second one when the delay has passed

### Requirement: Cancelling a waiting replacement
Closing the sessions of a Shaping, and disposing the Shaping sessions, SHALL cancel its waiting replacement. After disposing, nothing MUST be scheduled, also by an ensure that was still running.

#### Scenario: Closing cancels the waiting replacement
- **WHEN** a replacement of `sh-1` waits, its sessions are closed, and the delay passes
- **THEN** no session is opened

#### Scenario: Disposing cancels every waiting replacement
- **WHEN** replacements of two Shapings wait and the Shaping sessions are disposed
- **THEN** nothing is waiting, and no session is opened when the delays pass

#### Scenario: A running ensure schedules nothing after disposing
- **WHEN** the Shaping sessions are disposed while an ensure that would wait is still reading the sessions
- **THEN** nothing is waiting after that ensure ends

## MODIFIED Requirements

### Requirement: Ensuring a Shaping session
Ensuring the session of a Shaping SHALL run one at a time per Shaping and MUST open none while a Shaping session of it is `pending`, `starting`, `idle` or `running`. Otherwise it SHALL open the next generation from the source's answer: generation 1 by opening, at once; a later one by replacing the latest Shaping session, when the failure cap, the replacement delay and the replacement budget allow it, which keeps the work brief and moves the unread Inputs; a replaced session that had failed stays `failed`. The same Shaping and generation MUST give the same session.

#### Scenario: Ensuring twice opens one session
- **WHEN** the session of Shaping `sh-1` is ensured twice, concurrently
- **THEN** one Shaping session of generation 1 exists, opened with the source's request

#### Scenario: A failed session is replaced
- **WHEN** Shaping `sh-1`'s generation 1 session finished a turn, has a queued Input, then fails, and its session is ensured after the replacement delay
- **THEN** a generation 2 Shaping session is opened with the same work brief and holds the queued Input, and generation 1 stays `failed`
