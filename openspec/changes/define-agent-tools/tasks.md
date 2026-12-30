## 1. MCP: tool names per role and rule tables

Blocked by: none

- [ ] 1.1 The registry keeps tools per role and the dispatcher looks them up with the caller's role
- [ ] 1.2 One table per agent answers both a refusal and the allowed tools; the Shaping check uses its table

## 2. Durable docs: a versioned draft written inside a caller's transaction

Blocked by: none

- [ ] 2.1 Revision per draft delta with its migration, and the draft read
- [ ] 2.2 Delta write and delta presence inside a caller's unit
- [ ] 2.3 Storage-free entry with strict content schemas

## 3. Requests: replies, named discussions and the state of a gate

Blocked by: none

- [ ] 3.1 The recipient of a discussion may reply; the discussion Input names its request
- [ ] 3.2 Gate state read, approval read inside a unit, no second Define gate for an approved iteration

## 4. Inputs and orchestrator: messages of the user

Blocked by: none

- [ ] 4.1 Acknowledging limited to key prefixes
- [ ] 4.2 Hand-back from a named change, and the message id of an Input key

## 5. Changes: document, authoring rule, progress and gate conditions

Blocked by: 2, 3

- [ ] 5.1 Authoring rule and Define gate conditions in the domain
- [ ] 5.2 Change document with its migration, written under the rule in one transaction
- [ ] 5.3 Agent progress and its timeline rows, up to the change dialog
- [ ] 5.4 `nextPhase` reads the delta in its transaction
- [ ] 5.5 Reads of one change's row and of its phase gate

## 6. MCP: the main agent's tools and the reply tool

Blocked by: 1, 2

- [ ] 6.1 Ports with fakes, and the state check
- [ ] 6.2 The eight main agent tools
- [ ] 6.3 `reply_to_request` for the Shaping agent

## 7. Prompts and platform design

Blocked by: none

- [ ] 7.1 Working and Shaping skills, prompt set version 6
- [ ] 7.2 `30-platform.md` tool tables

## 8. App: main agent tools on the services

Blocked by: 4, 5, 6

- [ ] 8.1 Drafts resolve as references, and an open gate dialog hears of their edits
- [ ] 8.2 Adapters for states, drafts, gate, question, replies and messages
- [ ] 8.3 Registration in the tool registry and parity of the two rule sets

## 9. App: status of a change and of a Shaping

Blocked by: 8

- [ ] 9.1 Status readers for changes and Shapings, with requested changes and allowed actions
- [ ] 9.2 Default status reader of the wiring

## 10. Acceptance

Blocked by: 9

- [ ] 10.1 From Start to an approved Define gate through the MCP tools, also across a restart
- [ ] 10.2 Journey for agent progress on the timeline, with its recording
- [ ] 10.3 Full gate and the check of every case of #454
