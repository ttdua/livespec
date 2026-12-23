## ADDED Requirements

### Requirement: Missed request answers are applied
At app start the service SHALL apply every answer and withdrawal its event handler missed, for the Stuck requests stored on units that are not dropped and for the requests of pending amendments. It SHALL read the outcomes through the `RequestAnswers` port in one call and follow "Fix-loop budget" and "Unit amendments". Applying an outcome twice MUST change nothing the second time.

#### Scenario: Missed continue restarts the budget at the next start
- **WHEN** a unit is stuck, its Stuck request was answered `continue` while the service was not subscribed, and `resumeAnswers` runs
- **THEN** the unit is not stuck, its next finish is round 1, and it stores no Stuck request id

#### Scenario: Applying twice restarts once
- **WHEN** `resumeAnswers` runs twice after a missed `continue`
- **THEN** the plan version rises by 1 in total

#### Scenario: Missed amendment answers are applied
- **WHEN** one pending amendment was approved and another withdrawn while the service was not subscribed, and `resumeAnswers` runs
- **THEN** the first is applied, the second is rejected, and a new amendment of the second unit is accepted

#### Scenario: Stop, withdrawal and open requests change nothing
- **WHEN** three stuck units have Stuck requests answered `stop`, withdrawn and still open, and `resumeAnswers` runs
- **THEN** all three are still stuck with the same request ids and the plan version is unchanged

### Requirement: Recovery skips what is not waiting
The recovery of missed request answers MUST skip a request that is still open or unknown, and every request of a change whose stage is not `started` (not started or closed).

#### Scenario: Closed change is left alone
- **WHEN** a stuck unit's request was answered `continue`, its change was then abandoned, and `resumeAnswers` runs
- **THEN** its plan version is unchanged

#### Scenario: Unknown request is skipped
- **WHEN** a stuck unit holds the id of a request the `RequestAnswers` port does not know, and `resumeAnswers` runs
- **THEN** the unit is still stuck, nothing is logged and no `units.resume` effect is stored

### Requirement: Failed request answers are retried
A failure to apply one outcome, in the event handler or at start, MUST NOT stop the others or the app start, and SHALL be logged with ids and a code. The service SHALL then store one `units.resume` outbox effect, which applies the missed outcomes again. That effect fails while one still fails, so the dispatcher retries it with backoff and reports it when the retries run out. A failure to read the awaited requests or their outcomes at start SHALL be handled the same way.

#### Scenario: Failed handler is applied without a restart
- **WHEN** the event handler of a `continue` answer fails, and the effects dispatcher then runs
- **THEN** a warning names the request, and the unit's budget has restarted

#### Scenario: One failing answer does not stop the others
- **WHEN** two units have missed `continue` answers, applying the first fails, and `resumeAnswers` runs
- **THEN** the call succeeds, the second unit's budget has restarted, and one `units.resume` effect is pending; once the failure is gone and the dispatcher runs, the first has restarted too

#### Scenario: Unreadable outcomes do not stop the start
- **WHEN** reading the outcomes fails once and `resumeAnswers` runs with a missed `continue` answer
- **THEN** the call succeeds, a warning with a code is logged and one `units.resume` effect is pending; after the dispatcher runs, the budget has restarted
