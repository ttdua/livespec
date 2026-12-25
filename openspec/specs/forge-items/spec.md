# forge-items Specification

## Purpose

Defines `@livespec/forge-items`: stored copies of the issues and pull requests that something has referred to, with their versions, freshness, shared and forced forge reads, and their item source for the reference index.

## Requirements

### Requirement: Forge items package
The workspace SHALL contain `@livespec/forge-items` at `packages/forge-items`, with the rules of a stored copy in a `domain/` folder that imports no storage, forge adapter or clock. Its runtime dependencies SHALL be `@livespec/contracts`, `@livespec/references`, `@livespec/store` and `kysely` only; it SHALL reach the forge through a port it declares.

#### Scenario: Domain stays pure
- **WHEN** the repository tests inspect the imports and calls of `packages/forge-items/src/domain`
- **THEN** it imports only `@livespec/contracts`, `@livespec/references` and its own files, and reads no clock and no random source

### Requirement: Stored copy of a forge item
The package SHALL keep at most one copy per project and number, holding kind, title, body, state (`open`, `closed` or `merged`), version and the time its last read started. Copies SHALL be stored only for items that were asked for. An item the forge no longer has MUST keep its last copy: only the read time changes, and it is still answered as known.

#### Scenario: Only items asked for are stored
- **WHEN** a repository has 200 open issues and issue 12 is loaded
- **THEN** the project has one copy, of issue 12

#### Scenario: Item deleted on the forge
- **WHEN** issue 12 has a copy in state `open` and a later read finds that the forge no longer has it
- **THEN** the answer is known with the copy's title, state and version, and loading it again within a minute in mode `if-old` does not read the forge

#### Scenario: Same number in two projects
- **WHEN** issue 12 is loaded in projects `p1` and `p2` with different repositories
- **THEN** each project has its own copy

### Requirement: Version of a forge item
The first copy of an item SHALL have version 1. A read SHALL raise the version by 1 exactly when the kind, title, body or state differs from the copy. A new copy or a raised version SHALL record one `forge-item.changed` event in the transaction that stores it, published after commit; a read that finds no difference MUST record none.

#### Scenario: Closed issue raises the version
- **WHEN** issue 12 has a copy at version 1 in state `open` and a read answers `closed`
- **THEN** the copy is `closed` at version 2 and one `forge-item.changed` with number 12 and version 2 is published

#### Scenario: Unchanged item
- **WHEN** issue 12 is read again and nothing differs
- **THEN** its version stays and no event is published

### Requirement: Loading forge items
Loading SHALL take a project, a list of items and one of three modes, and SHALL answer each item in input order as known with its copy, missing, or unread. In mode `if-old` it SHALL read from the forge only the items whose last read started at least 1 minute ago or that were never read; in modes `now` and `after-write` it SHALL read every item. The items one call has to read SHALL be read in one forge read.

#### Scenario: Fresh copy is not read
- **WHEN** issue 12 was read 59 seconds ago and is loaded in mode `if-old`
- **THEN** the answer is its copy and the forge is not read

#### Scenario: Old copy is read again
- **WHEN** issue 12 was read 60 seconds ago, was closed since and is loaded in mode `if-old`
- **THEN** the forge is read and the answer has state `closed`

#### Scenario: Forced read of a fresh copy
- **WHEN** issue 12 was read 5 seconds ago, was closed since and is loaded in mode `now`
- **THEN** the forge is read and the answer has state `closed`

#### Scenario: Only what is needed is read
- **WHEN** items 1 to 5 are loaded in mode `if-old`, two of them with fresh copies
- **THEN** one forge read is made, for the other three

### Requirement: Shared reads
While a read of an item is running, loading that item again in mode `if-old` or `now` SHALL wait for the running read instead of starting another, also when a fresh copy exists.

#### Scenario: Two callers, one read
- **WHEN** issue 12 without a copy is loaded twice before the forge answers
- **THEN** the forge is read once and both callers get the item

#### Scenario: Reader joins a forced read
- **WHEN** issue 12 has a fresh copy in state `open`, a forced read of it is running that will answer `closed`, and it is loaded in mode `if-old`
- **THEN** the answer has state `closed`

### Requirement: Read after a write
Loading in mode `after-write` MUST start a new read also when one is running, and the result of a read that was running before MUST NOT be stored for that item. Later callers, and callers already waiting for the replaced read, SHALL get what is stored when the new read ends. When the new read fails, the copy stays as it was.

#### Scenario: Slow answer from before the merge
- **WHEN** a read of pull request 30 is running, the pull request is merged and loaded in mode `after-write`, the new read answers `merged` and then the first read answers `open`
- **THEN** the copy is `merged`

#### Scenario: Waiting caller gets the new result
- **WHEN** a caller waits for a read of pull request 30 that a read after a write replaces, and the new read answers `merged`
- **THEN** that caller's answer has state `merged`

#### Scenario: Replaced while waiting for the store
- **WHEN** the first read has answered `open` and waits for the store's connection, a load in mode `after-write` starts, and its read fails
- **THEN** `open` from the first read is not stored

#### Scenario: Read after a write fails
- **WHEN** the new read fails and the replaced read answers `open` later
- **THEN** the copy stays as it was before both reads

### Requirement: Items the forge does not have
A number without a copy that the forge does not have SHALL be remembered as missing with the time of the check and SHALL be read again under the same rules as a copy. An item whose kind differs from the kind of the number's copy SHALL be missing. A number found later SHALL no longer be missing.

#### Scenario: Unknown number is not read again at once
- **WHEN** the forge answered 10 seconds ago that it has no number 999 and issue 999 is loaded in mode `if-old`
- **THEN** the answer is missing and the forge is not read

#### Scenario: Wrong kind
- **WHEN** number 30 has a copy as a pull request and issue 30 is loaded
- **THEN** the answer is missing

#### Scenario: Number created later
- **WHEN** number 999 was missing, issue 999 is created and loaded after a minute
- **THEN** the answer is its copy

### Requirement: Failed forge reads
When the project's forge cannot be resolved or read, nothing SHALL be stored; items with a copy SHALL be answered with that copy and items without one as unread, also when they were found missing earlier. A load MUST NOT fail because of the forge. The failure SHALL be logged with the project id and the code, without item content.

#### Scenario: Forge down with a copy
- **WHEN** issue 12 has a copy that is 5 minutes old and the forge cannot be read
- **THEN** the answer is that copy

#### Scenario: Forge down without a copy
- **WHEN** issue 12 has no copy and the forge cannot be read
- **THEN** the answer is unread

#### Scenario: Forge down after a miss
- **WHEN** number 999 was found missing 10 seconds ago, is loaded in mode `now` and the forge cannot be read
- **THEN** the answer is unread

### Requirement: Limited wait
A load SHALL wait for the forge at most 10 seconds, or a shorter time the caller gives, and SHALL then answer from what is stored. The read SHALL go on and its result SHALL be stored.

#### Scenario: Slow forge
- **WHEN** issue 12 has an old copy, it is loaded and the forge answers after 15 seconds
- **THEN** the load answers the old copy after 10 seconds, and the new state is stored when the forge answers

#### Scenario: Slow forge without a copy
- **WHEN** issue 12 has no copy, it is loaded and the forge answers after 15 seconds
- **THEN** the load answers unread after 10 seconds, and a later load finds the copy

### Requirement: Looking up stored copies
Looking up items SHALL answer from the stored copies only, in input order, with one query per table whatever the number of items, and SHALL say for each item whether it is due: never read, or last read at least 1 minute ago. An item whose kind differs from the kind of the number's copy SHALL be answered as missing. It MUST NOT read the forge or write.

#### Scenario: Lookup of several items
- **WHEN** an item with a fresh copy, one with an old copy, one found missing 5 minutes ago and one never read are looked up
- **THEN** the answers are known and not due, known and due, missing and due, and unread and due, and the forge is not read

#### Scenario: Lookup with the wrong kind
- **WHEN** number 30 has a copy as a pull request and issue 30 is looked up
- **THEN** the answer is missing

### Requirement: Closing the service
After the service is closed it MUST NOT start a read, and the answer of a read still running MUST be dropped. Loads that are waiting SHALL be answered at once from what is stored. Closing SHALL wait for those answers and for a store write in progress, not for the forge.

#### Scenario: Close during a read
- **WHEN** the service is closed while a forge read is running
- **THEN** closing returns before the forge answers and the answer is not stored

#### Scenario: Close while a load waits
- **WHEN** the service is closed while a load of issue 12, which has an old copy, waits for the forge
- **THEN** the load answers the old copy before closing returns, and no error is raised

#### Scenario: Load after closing
- **WHEN** issue 12 without a copy is loaded after the service was closed
- **THEN** the answer is unread and the forge is not read

### Requirement: Forge items in the reference index
The package SHALL provide an item source that, on `forge-item.changed`, upserts the item with its kind, its number as id, the copy's version, its title, `#<number>` as path, its body as text, its state, and `open` set only in state `open`, and removes an item of the other kind with the same number.

#### Scenario: Loaded issue is searchable
- **WHEN** issue 12 `Rate limit bug` is loaded in project `p1`
- **THEN** `is:rate` and `is:12` in `p1` find it, and `ref:issue/12@1` resolves as `current` with its body as text

#### Scenario: Changed issue
- **WHEN** issue 12 is closed on the forge and read again
- **THEN** `ref:issue/12@1` resolves as `changed` with version 2 and state `closed`

### Requirement: Forge item loads are traced
Each load SHALL run in a span `forge-items.load` with attributes `project.id`, `item.count` and `load.mode`. Spans and logs MUST NOT hold titles or bodies.

#### Scenario: Load span
- **WHEN** two items are loaded in project `p1` in mode `now`
- **THEN** one `forge-items.load` span is recorded with `project.id` `p1`, `item.count` 2 and `load.mode` `now`
