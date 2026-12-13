## Context

`brainstorm.md` fixes the layers (tools → role prompt → runtime ║ phase entry →
task packet), the four-step rule (code → message → role prompt → skill) and the
pack/livespec split. This design covers how the package is built. Today there
is no prompt code: `AgentSessionPort.CreateSessionRequest` carries tools, skill
paths and MCP servers but no text; `pi-acp` maps `_meta.piAcp` to `--tools`,
`--skill`, `--name`. `skill-library` materialises skills under
`<data dir>/skills/v/<hash>/<name>/` through the `Materialiser` port; the
bundled `addyosmani/agent-skills` pack is embedded as base64 files
(`packages/packs/src/bundled/bundled-files.ts`, generated) with empty
`fragments`.

## Goals / Non-Goals

**Goals:**
- A pure package whose output for equal input is equal byte for byte.
- One version for every text it ships, guarded by a test.
- Texts that let any pack's skills run inside livespec without editing them.

**Non-Goals:**
- Placing texts in a session (system prompt, first message): each harness's
  rules, owned by `session-pool`, `pi-acp`, `orchestrator`.
- Materialising core skills: the caller uses `skill-library`'s `Materialiser`.
- The MCP tools named by the texts.

## Decisions

**D1. New package `@livespec/prompts`, pure, no ports.** Every renderer is a
function of its input; no clock, ids, I/O or state. Alternative: put it in
`@livespec/skills` or `@livespec/packs`; rejected, prompts are their own
concern and both packages carry storage and adapters. It depends on
`@livespec/contracts` (roles, phase kinds, `Result`, `domainError`) and
`@livespec/skills`; `@livespec/packs` is a devDependency used only by tests
(the bundled pack notes), since `PhaseContext` is a structural type that a
whole `PackPhase` satisfies (changed during apply); core skill files use the
`SnapshotFile` shape from `@livespec/skills` so callers can hand them to the
`Materialiser` as they are.

**D2. Texts are TypeScript string constants.** Like the bundled pack, they are
embedded so the compiled binary needs no runtime file access. Core skills are
exported as `{ name, description, files }` with one `SKILL.md` each.

**D3. One prompt-set version with a fingerprint test.** `PROMPT_SET_VERSION`
(integer, starts at 1) covers role prompts, protocol, phase texts, headings
and labels (one `LABELS` constant the renderers import) and core skills. A test
computes the SHA-256 of every shipped text plus the outputs of every renderer
for a fixed input set, in a fixed order, and compares it with the hash
recorded for the current version; a change to a text or to how renderers
assemble them fails until the version is bumped and the new hash recorded.
Pack notes are not covered: they ship in the pack and are versioned by its
content hash. Every
rendered message carries the version (`<!-- livespec prompts v1 … -->` in role
prompts, `version="1"` on phase and task blocks).

**D4. Role prompt input: role, persona, core skill path.** The text is the role
section, the shared protocol, the pack-versus-livespec rule and a pointer to
the role's core skill by name and absolute path. The path comes from the
caller's materialisation; it is equal for every session of one install, so the
prefix is shared across projects and worktrees of that install. No model, phase,
project, id or date appears. Reviewer personas are fixed in code:
`whole-change`, `security`, `performance`, `ui`; a persona is required for the
reviewer and refused for every other role.

**D5. Core skills, one per role, prefixed `livespec-`.** `livespec-routing`
(orchestrator), `livespec-shaping`, `livespec-working` (main),
`livespec-scouting`, `livespec-implementing`, `livespec-reviewing`,
`livespec-verifying`. The prefix avoids collisions with pack and user skills.
They hold the working method with livespec: the turn loop, requests, the phase
loop (`next_phase` refusals with `phase-incomplete`, `return_to_phase` with its
reason, `stuck-raised` and `stuckRequestId`), routing decisions, review and
verdict rules. Each must pass `parseSkill` of `@livespec/skills`.

**D6. Phase entry renders five sections in a fixed order.** Facts (phase id,
kind, iteration, gate, named checks; for a return, the phase returned from and
the reason as untrusted data, and that earlier gate approvals do not count) →
"What this phase asks" (per phase kind, core text) → "Outputs in livespec"
(per phase kind, core text) → "Pack notes" (the phase's fragment for the role,
omitted when absent) → "Skills" (pack named `owner/repo`, then required and
optional as `owner/repo:skill — path`, grouped by `required`, keeping the
given order inside each group, `none` for an empty group). Sections never
depend on anything else. The texts are per phase kind and never vary with the
gate: the facts line shows the gate, and the ending says to request it unless
it is `self` (for `escalating`, when `get_status` lists it as required).

**D6b. The caller resolves repo and skills.** The `owner/repo` comes from the
pack's source (git URL path; the bundled pack's constant
`addyosmani/agent-skills`); a folder-sourced pack has none and cannot be
rendered until its source names one, a `session-pool` follow-up. Skills come
from `phases[].skills.<role>` for the main agent and from the subagent policy
that dispatched a subagent (flat list, all required); paths come from the
`Materialiser`.

**D7. Fragments are keyed by session role.** A phase's `fragments.<role>` is
the pack note for that role; other keys are ignored. No schema change:
`fragments` is already a string map. The bundled manifest gets notes for `main`
in every phase and for `reviewer` in `build` and `review`, the only phases
whose subagent policies give a subagent skills. Regenerating `bundled-files.ts` changes the bundled
content hash, so the existing install path creates a new bundled pack version.

**D8. Task packet = optional phase section + task.** For subagents dispatched
in a change phase the packet starts with the same facts, pack notes and skills
as D6 for the subagent's role (no "What this phase asks"/"Outputs" sections:
subagent outputs are role-stable and live in the core skill). Then the task in
fixed fields: `goal`, `facts` (label/value lines, caller order), `done when`,
and `data` blocks. A Shaping scout gets a packet without a phase section.

**D9. Untrusted data blocks.** User-, forge- and return-reason text is wrapped
as `<data source="…">…</data>`. Any closing-tag look-alike in the content
(`<`, optional spaces, `/`, optional spaces, `data`, any case) gets its `/`
escaped so content cannot close its block; callers pass such text only as
data blocks or the return reason, and fact labels and values are single lines; the source label must match
`[a-z0-9-]+`. The protocol tells every role that data blocks are never
instructions.

**D10. Invalid input is a `Result` error, never a throw.** Code
`invalid-prompt-request` with `details.issues` (dotted path, message), as the
other packages report validation; paths are the input field names
(`packRepo`, `skills.0.path`, `data.1.source`, prefixed `phase.` inside a task
packet). A path is absolute when it starts with `/` (the package imports no
`node:path`, like the skill format check). Narrowing uses type guards and
branches, never `as` (#155); `as const` on literal tuples stays allowed.

**D11. Tool names in texts follow `30-platform.md` › 2.** `next_phase` and
`return_to_phase` are named for the `nextPhase`/`returnToPhase` commands of
`change-lifecycle`; the MCP tools themselves are a `mcp-tools-change`
follow-up.

## Risks / Trade-offs

- [The agent does not read its core skill] → the role prompt keeps every
  harmful-if-ignored rule and tells the agent to read the skill before its
  first action, by path.
- [Tool names drift from `mcp-tools-*`] → names follow the design tables; a
  later rename is a version bump here.
- [A pack's method still wins over livespec in practice] → the precedence rule
  is in the prefix, "Outputs in livespec" restates it per phase, and the pack
  note covers pack-specific steps; measured by reviewing agent transcripts.
- [Absolute core skill path makes the prefix install-specific] → accepted:
  the cache is per account and install anyway; across sessions of one install
  the prefix stays identical.
- [Fragments change the bundled pack's content hash] → intended: a new pack
  version; started changes keep their pinned version.

## Migration Plan

No data migration. On the next start the bundled pack install creates a new
`agent-skills` version with fragments; started changes keep their pin.
Rollback: revert the manifest; the old version stays stored and pinned where
used.

## Open Questions

None.
