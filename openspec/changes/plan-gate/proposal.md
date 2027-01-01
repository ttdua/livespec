## Why

A change stops at its approved Define gate: no tool leaves `define`, writes a plan or asks for the Plan gate, and the request dialog shows no plan. The rule behind the gate is also broken. An approved plan can be rewritten and still counts as approved, a plan that cannot leave `plan` can be approved, and an old gate stays open after a return. Several waits end with nobody to act. #458 cannot build units before this works, so M2 starts here (#457).

## What Changes

**Tools of the main agent**
- `write_plan`, `next_phase` and `return_to_phase`; `request_gate` also asks for the Plan gate
- A failed call can return structured details, so `next_phase` lists every failing condition

**An approval covers the plan that is built**
- From: the plan can be written after its approval; an approval ignores the plan's checks
- To: the approval checks the plan and stores the user's edits in its own transaction, and the plan is then closed for that iteration
- Impact: a later correction needs a return or an amendment

**When the gate is required with `on-escalation`**
- From: only when a gate was requested
- To: also when the plan exceeds a size limit or holds a unit tagged `security-review` or `data`

**Versions**
- From: every unit has the version of the whole plan
- To: a unit's version rises only with its contract, classification or dropped state; the plan has a revision of its own that the gate cites

**Every wait has a trigger**
- One message after the last base run of a plan, one when the last dependency of a waiting change is merged, one on Resume
- A move withdraws the open gate of the phase it leaves
- Iterations cap: only its own Stuck request counts, `continue` needs no request id, and a return after `stop` can ask again

**Web app**
- The Plan gate shows units, order, coverage and the output of each `Verify` on the base, and lets the user edit difficulty, tags and build mode

**BREAKING** (internal packages only): `UnitsService.classify` is removed, because edits reach the plan only with an approval. The ports `StuckRequests`, `UnitRequests` and `AnswerChecks` change.

## Capabilities

### New Capabilities
- `ui-review-plan`: the main view of the Plan gate with its edits

### Modified Capabilities
- `units-and-evidence`: versions, the closed plan, the approval with edits, escalation, the message after the base runs
- `requests`: approval of a plan, one approval per iteration, withdrawal of a change's gates, the Stuck request of the iterations cap
- `change-lifecycle`: gates withdrawn on a move, the iterations cap, messages on Resume and after a merge
- `mcp-server`: details of a failed call
- `mcp-tools-change`: the three new tools, the Plan gate, the plan as a reference
- `ui-request-frame`: refusal of a plan approval; the kind without a view is now the Ship gate
- `role-prompts`: the working skill; prompt set version 8
- `durable-docs`: living docs and docs with a delta read through a caller's transaction
- `verify-runner`: runs of a change read through a caller's transaction
- `composition-root`: wiring of the plan approval, the escalation and the messages

## Impact

- **Packages:** `units`, `requests`, `changes`, `mcp`, `orchestrator` (text of a failed call), `prompts`, `durable-docs`, `repo-git`.
- **App:** a feature `plan-gate`, the composition root, the dev fixture.
- **Database:** one additive migration of `units`.
- **Dependencies:** none.
- **Tests:** one replayed journey per user scenario, with recordings. Recordings that hold the prompt set version are made again.
- **Not included:** build tools, the unit dialog and the other request views (#458); review tools (#460); a main agent that stops with nothing to wait for (#459); a unit that is green on the base by design (#468).
