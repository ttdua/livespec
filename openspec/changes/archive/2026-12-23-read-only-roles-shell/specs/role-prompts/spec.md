## MODIFIED Requirements

### Requirement: Prompt set version
The package SHALL export `PROMPT_SET_VERSION`, a positive integer constant (not a renderer parameter) that covers every text it ships: role prompts, protocol, phase texts, headings and labels, and core skills. Pack notes are not covered; they are versioned by the pack's content hash. Every rendered output MUST carry the version: a role prompt starts with the line `<!-- livespec prompts v<N> · role: <role> -->` (with ` · persona: <persona>` before ` -->` for a reviewer), a phase entry is wrapped in `<phase-entered version="<N>">` … `</phase-entered>` and a task packet in `<task version="<N>">` … `</task>`. A change to any shipped text or to how renderers assemble them MUST come with a new version: a test SHALL fingerprint the shipped texts together with the outputs of every renderer for a fixed set of inputs, and fail when the fingerprint differs from the one recorded for the current version.

#### Scenario: Rendered texts carry the version
- **WHEN** a `main` role prompt, a phase entry and a task packet are rendered while `PROMPT_SET_VERSION` is 2
- **THEN** the role prompt starts with `<!-- livespec prompts v2 · role: main -->`, the phase entry starts with `<phase-entered version="2">` and the task packet with `<task version="2">`

#### Scenario: A text change without a version bump fails
- **WHEN** a shipped text or a section separator is changed and the version and recorded fingerprint are not updated
- **THEN** the fingerprint test fails naming the expected and actual fingerprints

### Requirement: Role prompt
Rendering a role prompt SHALL take a session role from `SESSION_ROLES`, a reviewer persona when the role is `reviewer`, and the absolute path of the role's core skill. It SHALL return these sections in this order, separated by one blank line: the version marker; the role section (for a reviewer, followed by the persona's focus); the shared protocol; the commit rule (only for `main` and `implementer`); the livespec-over-pack rule; and the instruction to read the role's core skill, named and with its path, before the first action. The role section SHALL describe the orchestrator as routing every top-level user message without editing code, specs or plans; the Shaping agent as settling what to change with the user; the main agent as owning one change across all its phases; the scout as surveying read-only; the implementer as building one unit in its worktree and asking the main agent with `ask_parent` when only the parent can answer; the reviewer as reviewing independently without editing; and the verifier as confirming or refuting one finding. The role sections of the Shaping agent and the scout SHALL state that project files are locked and that temporary files go under `$TMPDIR`. Those of the reviewer and the verifier SHALL state that they work in a disposable copy where builds and tests may write, that the copy stays at the state it was made from, and that a refused write outside it comes from the sandbox and is not a defect.

#### Scenario: Every role renders
- **WHEN** a role prompt is rendered for each session role (the reviewer with persona `whole-change`)
- **THEN** each result starts with the version marker, contains its role section, the protocol and the name and path of its core skill

#### Scenario: Prompt names no session detail
- **WHEN** a role prompt is rendered
- **THEN** it contains no project, change, session or unit id, no phase id, no model name, no date and no worktree path

#### Scenario: Read-only roles know what is locked
- **WHEN** role prompts are rendered for every role
- **THEN** those of `shaping` and `scout` contain `Project files are locked` and `$TMPDIR`, those of `reviewer` and `verifier` contain `disposable copy` and `sandbox`, and those of `orchestrator`, `main` and `implementer` contain none of the four
