## Why

Every agent session needs instructions, and cache misses re-bill the whole prompt. Without one source of versioned, deterministic texts, each session builder would write its own, the prefix would drift between sessions, and pack skills written for an agent alone with a human ("ask the human", "save SPEC.md", "git push") would steer agents away from livespec's real work. The orchestrator (#44) and the session pool need these texts now.

## What Changes

- New package `@livespec/prompts` with versioned texts and pure renderers:
  - **Role prompt** per session role (orchestrator, shaping, main, scout, implementer, reviewer with personas, verifier): role, shared protocol, the rule that livespec wins over pack skills on the real work, and the core skill to read. Depends only on the prompt version, role and persona, plus the core skill path.
  - **Phase entry** message for the change main agent, sent on every phase entry including returns: facts, what the phase kind asks for, "Outputs in livespec" per phase kind, the pack's notes (`fragments`) and the phase's pack skills with paths, named by the pack's repository (`owner/repo:skill`).
  - **Task packet** for subagents: the phase section for the role plus the task, with user- and forge-originated text marked as untrusted data.
  - **Core livespec skills**, one per role, shipped as skill files for the caller to materialise and deliver like any skill.
- Fill the `fragments` of the bundled `addyosmani/agent-skills` manifest with pack notes (data only; a new bundled pack version through the existing content hash).

**Assembly order from the issue**
- From: role → protocol → pack skills → project shared skills → task.
- To: tools per role → role prompt (role, protocol, core skill pointer) → runtime context ║ phase entry (with the phase's pack skills) → task packet; shared skills are only listed by the runtime.
- Reason: prompt-cache research and the main session living across phases (approved in brainstorm).
- Impact: non-breaking; nothing consumes prompts yet. Issue #41 should be updated.

## Capabilities

### New Capabilities
- `role-prompts`: versioned role prompts, phase entry messages, task packets and core livespec skills, rendered deterministically with a stable prefix.

### Modified Capabilities
None. The bundled `addyosmani/agent-skills` manifest gains fragment data; no `workflow-packs` requirement changes.

## Impact

- New: `packages/prompts` (`@livespec/prompts`), depending on `@livespec/contracts`, `@livespec/packs` (manifest types) and `@livespec/skills` (skill file shape and format check).
- Changed data: `packages/packs/bundled/agent-skills/manifest.yaml` fragments and the generated `packages/packs/src/bundled/bundled-files.ts`.
- Follow-ups outside this change: delivery of the texts into sessions (`session-pool`, `pi-acp`, `orchestrator`, by each harness's rules); MCP tools `next_phase` and `return_to_phase` named by the texts (`mcp-tools-change`); `owner/repo` label for packs in the project settings UI; deriving `owner/repo` from a pack's source, including folder-sourced packs that have none (`session-pool`).
