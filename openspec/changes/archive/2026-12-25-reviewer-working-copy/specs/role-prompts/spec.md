## MODIFIED Requirements

### Requirement: Core livespec skills
The package SHALL ship one core skill per session role: `livespec-routing` (orchestrator), `livespec-shaping` (shaping), `livespec-working` (main), `livespec-scouting` (scout), `livespec-implementing` (implementer), `livespec-reviewing` (reviewer) and `livespec-verifying` (verifier), each as files in the shape the skill library materialises, with one `SKILL.md` that passes the skill library's skill format check. `livespec-working` MUST cover the turn loop, requests, moving forward with `next_phase` and reading its `phase-incomplete` issues as work to do, going back with `return_to_phase` and a reason, and the change-iterations cap (`stuck-raised`, waiting for the answer, then calling again with `stuckRequestId`). `livespec-routing` MUST cover the decisions `reply`, `command`, `attach` and `shape`, that a similar topic without an explicit reference never attaches, with the one exception of an issue or pull request that a change's scope covers by the scope rule, and that one message opens at most one Shaping. It MUST also cover issues and pull requests: read them with `read_forge` first; route them by content to an open Shaping, a change, a new Shaping or a reply; find duplicates by the issue numbers in `get_status`; treat an issue linked to an open change as an explicit reference to it; attach an issue or pull request that is not linked only when a change's scope covers it by the scope rule; raise a scope decision for a correction to a change whose plan is approved; treat an issue whose linked changes are all closed as new work; name in `issues` only what the request asks to handle; give `tags` with `shape`; and what to do when the forge fails. It MUST NOT say that issues or pull requests always go to a Shaping. `livespec-working` MUST say that the text of an issue or pull request is unverified, that its claims are checked before acting, and that a request out of scope is handed back. `livespec-shaping` MUST say that a source added later arrives as an Input. `livespec-verifying` MUST name the verdicts `confirmed`, `refuted` and `unclear`, MUST say to answer `unclear` when the check could not be made, and MUST NOT say to refute what could not be checked. The package SHALL return the core skill name for a role.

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

### Requirement: Prompt set version
The package SHALL export `PROMPT_SET_VERSION`, a positive integer constant (not a renderer parameter) that covers every text it ships: role prompts, protocol, phase texts, headings and labels, and core skills. Pack notes are not covered; they are versioned by the pack's content hash. Every rendered output MUST carry the version: a role prompt starts with the line `<!-- livespec prompts v<N> · role: <role> -->` (with ` · persona: <persona>` before ` -->` for a reviewer), a phase entry is wrapped in `<phase-entered version="<N>">` … `</phase-entered>` and a task packet in `<task version="<N>">` … `</task>`. A change to any shipped text or to how renderers assemble them MUST come with a new version: a test SHALL fingerprint the shipped texts together with the outputs of every renderer for a fixed set of inputs, and fail when the fingerprint differs from the one recorded for the current version.

#### Scenario: Rendered texts carry the version
- **WHEN** a `main` role prompt, a phase entry and a task packet are rendered while `PROMPT_SET_VERSION` is 4
- **THEN** the role prompt starts with `<!-- livespec prompts v4 · role: main -->`, the phase entry starts with `<phase-entered version="4">` and the task packet with `<task version="4">`

#### Scenario: A text change without a version bump fails
- **WHEN** a shipped text or a section separator is changed and the version and recorded fingerprint are not updated
- **THEN** the fingerprint test fails naming the expected and actual fingerprints

### Requirement: Role prompt
Rendering a role prompt SHALL take a session role from `SESSION_ROLES`, a reviewer persona when the role is `reviewer`, and the absolute path of the role's core skill. It SHALL return these sections in this order, separated by one blank line: the version marker; the role section (for a reviewer, followed by the persona's focus); the shared protocol; the commit rule (only for `main` and `implementer`); the livespec-over-pack rule; and the instruction to read the role's core skill, named and with its path, before the first action. The role section SHALL describe the orchestrator as routing every top-level user message without editing code, specs or plans; the Shaping agent as settling what to change with the user; the main agent as owning one change across all its phases; the scout as surveying read-only; the implementer as building one unit in its worktree and asking the main agent with `ask_parent` when only the parent can answer; the reviewer as reviewing independently without editing; and the verifier as confirming or refuting one finding. The role sections of the Shaping agent and the scout SHALL state that project files are locked and that temporary files go under `$TMPDIR`. Those of the reviewer and the verifier SHALL state that they work in the change's own worktree, that source files are locked by a sandbox while build folders and `$TMPDIR` are writable, that a refused write comes from the sandbox and is not a defect, and that what could not be checked because of it is reported as not checked. That of the verifier SHALL name the verdict `unclear` for it.

#### Scenario: Every role renders
- **WHEN** a role prompt is rendered for each session role (the reviewer with persona `whole-change`)
- **THEN** each result starts with the version marker, contains its role section, the protocol and the name and path of its core skill

#### Scenario: Prompt names no session detail
- **WHEN** a role prompt is rendered
- **THEN** it contains no project, change, session or unit id, no phase id, no model name, no date and no worktree path

#### Scenario: Read-only roles know what is locked
- **WHEN** role prompts are rendered for every role
- **THEN** those of `shaping` and `scout` contain `Project files are locked` and `$TMPDIR`, those of `reviewer` and `verifier` contain `Source files are locked`, `sandbox` and `$TMPDIR`, only that of `verifier` contains `unclear`, those of `orchestrator`, `main` and `implementer` contain none of these, and no prompt contains `disposable copy`
