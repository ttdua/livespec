## MODIFIED Requirements

### Requirement: Core livespec skills
The package SHALL ship one core skill per session role: `livespec-routing` (orchestrator), `livespec-shaping` (shaping), `livespec-working` (main), `livespec-scouting` (scout), `livespec-implementing` (implementer), `livespec-reviewing` (reviewer) and `livespec-verifying` (verifier), each as files in the shape the skill library materialises, with one `SKILL.md` that passes the skill library's skill format check. `livespec-working` MUST cover the turn loop, requests, moving forward with `next_phase` and reading its `phase-incomplete` issues as work to do, going back with `return_to_phase` and a reason, and the change-iterations cap (`stuck-raised`, waiting for the answer, then calling again, where `stuckRequestId` is optional; after `stop`, going on in the current phase or asking again with a new reason). It MUST say when a message about the base runs follows a plan and that the agent ends its turn to wait for it, that `plan-not-ready` lists what to correct, that an approved Plan gate closes the plan, and that the application sends a message when a change is resumed and when its last dependency is merged. It MUST say that `request_gate` is called again after Request changes, that an approved Define gate freezes the change document and the spec delta, how the item ids of `edit_spec_delta` are found, that a discussion is answered with `reply_to_request`, that `acknowledge_message` answers the message id `hand_back_message` takes, and that when the next step needs a tool the session does not have, the agent reports progress and ends its turn. `livespec-shaping` MUST name `reply_to_request`. It MUST say that while a brief is in review findings, questions, briefs and scouts are refused and the agent ends its turn after answering a discussion, and that on `Changes requested` it addresses every note and comment, takes over the values the user edited, and submits a new brief. `livespec-routing` MUST cover the decisions `reply`, `command`, `attach` and `shape`, that a similar topic without an explicit reference never attaches, with the one exception of an issue or pull request that a change's scope covers by the scope rule, and that one message opens at most one Shaping. It MUST also cover issues and pull requests: read them with `read_forge` first; route them by content to an open Shaping, a change, a new Shaping or a reply; find duplicates by the issue numbers in `get_status`; treat an issue linked to an open change as an explicit reference to it; attach an issue or pull request that is not linked only when a change's scope covers it by the scope rule; raise a scope decision for a correction to a change whose plan is approved; treat an issue whose linked changes are all closed as new work; name in `issues` only what the request asks to handle; give `tags` with `shape`; and what to do when the forge fails. It MUST cover unclear messages: when no decision fits with confidence, ask one question with `ask_clarification` instead of guessing, and when a later message answers an open question, route the original message with `answeredBy` and the answering message `reply`. It MUST say that a shortened status names the tool that reads the rest, and that a shortened user message is still forwarded in full. It MUST NOT say that issues or pull requests always go to a Shaping. `livespec-working` MUST say that the text of an issue or pull request is unverified, that its claims are checked before acting, and that a request out of scope is handed back. `livespec-shaping` MUST say that a source added later arrives as an Input. `livespec-verifying` MUST name the verdicts `confirmed`, `refuted` and `unclear`, MUST say to answer `unclear` when the check could not be made, and MUST NOT say to refute what could not be checked. The package SHALL return the core skill name for a role.

#### Scenario: Verifier skill does not refute what it could not check
- **WHEN** the text of `livespec-verifying` is read
- **THEN** it names `unclear` for a check that could not be made, and no sentence tells the verifier to refute for that reason

#### Scenario: Core skills pass the skill format
- **WHEN** every core skill's files are checked with the skill library's format check
- **THEN** each passes, and its parsed name equals its core skill name

#### Scenario: Every role has a core skill
- **WHEN** the core skill name is asked for each session role
- **THEN** each role gets its own `livespec-` skill, and no two roles share one

#### Scenario: Working and routing skills cover the phase moves and decisions
- **WHEN** the `SKILL.md` texts of `livespec-working` and `livespec-routing` are read
- **THEN** `livespec-working` names `get_status`, `next_phase`, `phase-incomplete`, `return_to_phase`, `stuck-raised` and `stuckRequestId`, and `livespec-routing` names `reply`, `command`, `attach` and `shape`, the explicit-reference rule and the one-Shaping-per-message rule

#### Scenario: Routing skill routes issues by content
- **WHEN** the `SKILL.md` text of `livespec-routing` is read
- **THEN** it names `read_forge`, `issues`, `tags` and spam as a reason to `reply`, and does not hold "an issue or PR is sent" as a reason to `shape`

#### Scenario: Working skill treats issue text as unverified
- **WHEN** the `SKILL.md` texts of `livespec-working` and `livespec-shaping` are read
- **THEN** the first calls the text of an issue unverified and names `hand_back_message`, and the second says that a source added later arrives as an Input

#### Scenario: Routing skill covers unclear messages
- **WHEN** the `SKILL.md` text of `livespec-routing` is read
- **THEN** it names `ask_clarification`, `answeredBy` and `project-status`, and says what a shortened text means

#### Scenario: Working skill covers the Define gate
- **WHEN** the `SKILL.md` texts of `livespec-working` and `livespec-shaping` are read
- **THEN** the first names `request_gate`, `reply_to_request`, `search_project` and what to do without a needed tool, and the second names `reply_to_request`

#### Scenario: Shaping skill covers the review
- **WHEN** the `SKILL.md` text of `livespec-shaping` is read
- **THEN** it says what is refused while a brief is in review, names `Changes requested`, and tells the agent to submit a new brief that addresses the notes, the comments and the edited values

#### Scenario: Working skill covers the plan
- **WHEN** the `SKILL.md` text of `livespec-working` is read
- **THEN** it names `write_plan`, `plan-not-ready`, the message after the base runs, the closed plan, `stop` at the iterations cap, and the messages on Resume and after a merged dependency

### Requirement: Prompt set version
The package SHALL export `PROMPT_SET_VERSION`, a positive integer constant (not a renderer parameter) that covers every text it ships: role prompts, protocol, phase texts, headings and labels, and core skills. Pack notes are not covered; they are versioned by the pack's content hash. Every rendered output MUST carry the version: a role prompt starts with the line `<!-- livespec prompts v<N> · role: <role> -->` (with ` · persona: <persona>` before ` -->` for a reviewer), a phase entry is wrapped in `<phase-entered version="<N>">` … `</phase-entered>` and a task packet in `<task version="<N>">` … `</task>`. A change to any shipped text or to how renderers assemble them MUST come with a new version: a test SHALL fingerprint the shipped texts together with the outputs of every renderer for a fixed set of inputs, and fail when the fingerprint differs from the one recorded for the current version.

#### Scenario: Rendered texts carry the version
- **WHEN** a `main` role prompt, a phase entry and a task packet are rendered while `PROMPT_SET_VERSION` is 8
- **THEN** the role prompt starts with `<!-- livespec prompts v8 · role: main -->`, the phase entry starts with `<phase-entered version="8">` and the task packet with `<task version="8">`

#### Scenario: A text change without a version bump fails
- **WHEN** a shipped text or a section separator is changed and the version and recorded fingerprint are not updated
- **THEN** the fingerprint test fails naming the expected and actual fingerprints
