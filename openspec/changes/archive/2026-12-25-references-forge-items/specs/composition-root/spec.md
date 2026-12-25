## ADDED Requirements

### Requirement: Forge items wiring
The composition root SHALL apply the `forgeitems` migrations, attach the forge item source to the references projector, and bind one forge items service in the app scope over the project's forge, the store and the system clock and timers. Disposing the container SHALL close the service before the store. The MCP item reading tool and the evidence resolver SHALL load issues and pull requests through that service.

#### Scenario: Forge items resolve
- **WHEN** a test wires the container with fakes and an issue is loaded through the forge items service
- **THEN** the reference search of that project resolves the issue

#### Scenario: Late answer after disposal
- **WHEN** the container is disposed while a forge read is running and the forge answers afterwards
- **THEN** nothing is stored and no error is raised

### Requirement: Forge items read after events
From app start, the composition root SHALL start a forced read of every issue and pull request a user message references when `chat.message-posted` is published for it, and of the pull request of a `pull-request.checks-changed` event. Publishing the event MUST NOT wait for the forge, and the read MUST be running before the message is handed to the orchestrator. A failed read MUST NOT fail the message.

#### Scenario: Sent message forces a read
- **WHEN** a user message with chips of issue 12 and pull request 30 is posted while both copies are fresh
- **THEN** both are read from the forge in one read, and the post returns before the forge answers

#### Scenario: Orchestrator message forces nothing
- **WHEN** an orchestrator message with a chip of issue 12 is posted while its copy is fresh
- **THEN** the forge is not read

#### Scenario: Agent gets the forced read
- **WHEN** issue 12 was closed since its fresh copy was stored, the user sends a message with its chip, and `read_item` is called for it while the read is running
- **THEN** the answer has state `closed`

#### Scenario: Checks changed
- **WHEN** `pull-request.checks-changed` is published for pull request 30
- **THEN** pull request 30 is read from the forge

### Requirement: Forge writes read the item again
The project forge bound in the composition root SHALL start a read after the write of the item concerned when creating, editing, closing or merging an issue or pull request through it succeeds, and when such a call on a known number fails with `unavailable`. The call's own answer MUST be returned unchanged and without waiting for that read. Labels, comments and reads MUST NOT start one.

#### Scenario: Merge is shown
- **WHEN** pull request 30 has a fresh copy in state `open` and is squash-merged through the project forge
- **THEN** its copy becomes `merged` without another request for it

#### Scenario: Unclear outcome is checked
- **WHEN** closing issue 12 through the project forge fails with `unavailable`
- **THEN** the caller gets that failure and issue 12 is read again

#### Scenario: Label starts no read
- **WHEN** a label is added to issue 12 through the project forge
- **THEN** no item is read
