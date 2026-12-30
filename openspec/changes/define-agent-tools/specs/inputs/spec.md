## MODIFIED Requirements

### Requirement: Acknowledge an instruction
Acknowledging SHALL move a `delivered` or `read` instruction to `acknowledged`. It MUST refuse, checked in this order, an unknown input id with `input-not-found`, an Input that is not an instruction with `not-an-instruction`, and an instruction still `queued` with `not-delivered`. Acknowledging an already acknowledged instruction MUST succeed without recording another transition. A delivered instruction that was transferred is `queued` again and MUST be refused with `not-delivered` until it is delivered to the replacement.

Acknowledging the next instruction of a session SHALL take the session id and a one-line acknowledgement and SHALL refuse, checked in this order, a line that is not 1 to 200 characters after trimming or holds a line break with `invalid-input`, and a session with no instruction in state `delivered` or `read` with `nothing-to-acknowledge`. The caller MAY limit it to instructions whose idempotency key starts with one of given prefixes; every other instruction SHALL then be left out, as if it were not there. Otherwise it SHALL acknowledge, as above, the session's oldest such instruction by queue position, storing the trimmed line with it in the same transaction, and return the Input. The stored line SHALL be returned as `ackLine` by `get` and `list` (absent when none) and MUST NOT be overwritten; acknowledging by input id stores no line. The line SHALL be stored in a nullable column added to the Input table by a new migration of the `inputs` module. It SHALL be traced as span `inputs.acknowledge`.

#### Scenario: Instruction acknowledged after delivery
- **WHEN** a delivered instruction is acknowledged twice
- **THEN** it is `acknowledged` with one `acknowledged` transition

#### Scenario: Answer cannot be acknowledged
- **WHEN** a delivered `answer` is acknowledged
- **THEN** the result is `not-an-instruction` and the answer's state is unchanged

#### Scenario: Queued instruction cannot be acknowledged
- **WHEN** a still-queued instruction is acknowledged
- **THEN** the result is `not-delivered` and its state is unchanged

#### Scenario: Unknown input cannot be acknowledged
- **WHEN** an input id that was never enqueued is acknowledged
- **THEN** the result is `input-not-found`

#### Scenario: Next instruction acknowledged with a line
- **WHEN** session `s-1` has a delivered `answer`, then delivered instructions `i-1` and `i-2`, and its next instruction is acknowledged twice with lines `on it` and `checking`
- **THEN** `i-1` is `acknowledged` with line `on it`, `i-2` is `acknowledged` with line `checking`, the answer is unchanged, and one `input.state-changed` with state `acknowledged` was published for each

#### Scenario: Nothing left to acknowledge
- **WHEN** session `s-1` has only a queued instruction and an acknowledged one, and its next instruction is acknowledged
- **THEN** the result is `nothing-to-acknowledge` and nothing changes

#### Scenario: Line survives a restart
- **WHEN** an instruction is acknowledged with line `on it` and the store is closed and reopened
- **THEN** reading the Input returns state `acknowledged` and line `on it`

#### Scenario: Invalid acknowledgement line
- **WHEN** session `s-1` has a delivered instruction and its next instruction is acknowledged with `  `, with 201 characters, and with `a\nb`
- **THEN** each result is `invalid-input` and the instruction stays `delivered`

#### Scenario: Acknowledging by id stores no line
- **WHEN** a delivered instruction is acknowledged by its input id and then read with `get` and `list`
- **THEN** both reads return it `acknowledged` without `ackLine`

#### Scenario: Limited to key prefixes
- **WHEN** session `s-1` read instructions with keys `change:c1:context` and `chat:p1:m1:1:c1`, and its next instruction is acknowledged twice with the prefix `chat:`
- **THEN** the second instruction is acknowledged, the first is unchanged, and the second call is `nothing-to-acknowledge`
