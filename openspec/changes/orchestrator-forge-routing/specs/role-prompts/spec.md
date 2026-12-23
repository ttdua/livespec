## MODIFIED Requirements

### Requirement: Core livespec skills
The package SHALL ship one core skill per session role: `livespec-routing` (orchestrator), `livespec-shaping` (shaping), `livespec-working` (main), `livespec-scouting` (scout), `livespec-implementing` (implementer), `livespec-reviewing` (reviewer) and `livespec-verifying` (verifier), each as files in the shape the skill library materialises, with one `SKILL.md` that passes the skill library's skill format check. `livespec-working` MUST cover the turn loop, requests, moving forward with `next_phase` and reading its `phase-incomplete` issues as work to do, going back with `return_to_phase` and a reason, and the change-iterations cap (`stuck-raised`, waiting for the answer, then calling again with `stuckRequestId`). `livespec-routing` MUST cover the decisions `reply`, `command`, `attach` and `shape`, that a similar topic without an explicit reference never attaches, with the one exception of an issue or pull request that a change's scope covers by the scope rule, and that one message opens at most one Shaping. It MUST also cover issues and pull requests: read them with `read_forge` first; route them by content to an open Shaping, a change, a new Shaping or a reply; find duplicates by the issue numbers in `get_status`; treat an issue linked to an open change as an explicit reference to it; attach an issue or pull request that is not linked only when a change's scope covers it by the scope rule; raise a scope decision for a correction to a change whose plan is approved; treat an issue whose linked changes are all closed as new work; name in `issues` only what the request asks to handle; give `tags` with `shape`; and what to do when the forge fails. It MUST NOT say that issues or pull requests always go to a Shaping. `livespec-working` MUST say that the text of an issue or pull request is unverified, that its claims are checked before acting, and that a request out of scope is handed back. `livespec-shaping` MUST say that a source added later arrives as an Input. The package SHALL return the core skill name for a role.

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
