# Role Prompts Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/role-prompts/spec.md` and `design.md` (approach in `brainstorm.md`).

**Goal:** Ship `@livespec/prompts`: versioned, deterministic role prompts, phase entry messages, task packets and core livespec skills, plus pack notes in the bundled `addyosmani/agent-skills` manifest.

**Architecture:** A pure package (no ports, no I/O): texts are TypeScript string constants, renderers validate input and return `Result<string, InvalidPromptRequest>`. The caller materialises core skills through `skill-library`'s `Materialiser` and passes paths in. One `PROMPT_SET_VERSION` covers every text, guarded by a fingerprint test.

**Tech Stack:** TypeScript on Bun, `bun:test`, `@livespec/contracts` (`Result`, `domainError`, `SESSION_ROLES`, `PhaseKind`), `@livespec/packs` (tests only: bundled pack), `@livespec/skills` (`SnapshotFile`, `parseSkill`, `bunSkillCodec` in tests).

## Global Constraints

- Bun only; exact versions; `"license": "SEE LICENSE IN LICENSE.md"`; English in code and texts.
- No `Date`, `Math.random`, `crypto`, `Bun.`, `process.` or file access in `packages/prompts/src` (tests excluded).
- No type assertions (`as`), enforced by oxlint (#155).
- Packs are named `owner/repo` in every text; core texts never name a pack.
- Every renderer returns `Result`; nothing throws on input.

## Review Focus

1. A caller passes optional skills before required ones → grouped by `required`, order kept inside each group; test pins it.
2. Data content holding `</data>`, `</DATA>` or `< / data>` → escaped so no block closes early.
3. A phase whose `fragments` has keys for other roles only → no "Pack notes" section; test pins it.
4. Paths with spaces or non-ASCII → rendered verbatim, only the leading `/` is checked.
5. Empty skills list (scout, verifier) → `Required: none` / `Optional: none`, so the layout stays fixed; test pins it.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `@livespec/prompts` package | new | entry `.` → `src/index.ts`; deps `@livespec/contracts`, `@livespec/skills`; devDependency `@livespec/packs` (all `workspace:*`) (deviation, apply final fix wave: packs is used only by tests) | yes |
| `PROMPT_SET_VERSION` | new | `export const PROMPT_SET_VERSION = 1` | yes |
| `REVIEWER_PERSONAS`, `ReviewerPersona` | new | `["whole-change", "security", "performance", "ui"] as const`; union of it | yes |
| `PromptIssue` | new | `Readonly<{ path: string; message: string }>` | yes |
| `InvalidPromptRequest` | new | `DomainError<"invalid-prompt-request"> & { details: { issues: readonly PromptIssue[] } }` | yes |
| `DataBlock` | new | `Readonly<{ source: string; content: string }>` | yes |
| `RolePromptRequest` | new | `Readonly<{ role: string; persona?: string; coreSkillPath: string }>` (validated by the renderer: `role` must be a `SessionRole`, `persona` a `ReviewerPersona`) | yes |
| `renderRolePrompt` | new | `(req: RolePromptRequest) => Result<string, InvalidPromptRequest>` | yes |
| `PhaseSkill` | new | `Readonly<{ name: string; path: string; required: boolean }>` | yes |
| `PhaseContext` | new | `Readonly<{ phase: Readonly<{ id: string; kind: string; gate: string; checks: readonly string[]; fragments: Readonly<Record<string, string>> }>; iteration: number; packRepo: string; role: string; skills: readonly PhaseSkill[]; returnedFrom?: Readonly<{ phaseId: string; reason: string }> }>` (a whole `PackPhase` is assignable; `kind` and `role` are validated as `PhaseKind` and `SessionRole`) | yes |
| `LABELS` | new | `Readonly<Record<string, string>>` of every heading and label the renderers print (`facts`, `returned`, `asks`, `outputs`, `packNotes`, `skills`, `required`, `optional`, `none`, `task`, `goal`, `doneWhen`, `earlierGates`, `readSkill`) | no (internal) |
| `renderPhaseEntry` | new | `(ctx: PhaseContext) => Result<string, InvalidPromptRequest>` | yes |
| `TaskPacketRequest` | new | `Readonly<{ phase?: PhaseContext; goal: string; facts: readonly Readonly<{ label: string; value: string }>[]; doneWhen: string; data: readonly DataBlock[] }>` | yes |
| `renderTaskPacket` | new | `(req: TaskPacketRequest) => Result<string, InvalidPromptRequest>` | yes |
| `CoreSkill` | new | `Readonly<{ name: string; description: string; files: readonly SnapshotFile[] }>` (same shape as `PackSkill`) | yes |
| `CORE_SKILLS`, `coreSkillName` | new | `readonly CoreSkill[]` (7 items); `(role: SessionRole) => string` | yes |
| Version marker | new | role prompt first line `<!-- livespec prompts v<N> · role: <role>[ · persona: <p>] -->`; blocks `<phase-entered version="<N>">…</phase-entered>`, `<task version="<N>">…</task>` | yes (text format) |
| Data block | new | `<data source="<label>">\n<content>\n</data>`, label `^[a-z0-9-]+$`, content `/<(\s*)\/(\s*)(data)/gi` → `<$1\/$2$3` (deviation, apply Task 4 round 2: the matched word keeps its case, as spec "Untrusted data blocks" allows only the `/` to change) | yes (text format) |
| Skill line | new | `- <owner>/<repo>:<skill> — <path>` | yes (text format) |
| Pack `fragments` keys | modified (data) | bundled manifest: `phases[].fragments.<session role>` = note text | no |

---

## Task 1: Package scaffold, version and validation — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `packages/prompts/package.json`, `packages/prompts/src/index.ts`, `packages/prompts/src/version.ts`, `packages/prompts/src/labels.ts`, `packages/prompts/src/issues.ts`, `packages/prompts/src/issues.test.ts`, `packages/prompts/src/data-block.ts`, `packages/prompts/src/data-block.test.ts`, `tests/repo/prompts-entries.test.ts`, `tests/repo/prompts-guard.test.ts`
- Modify: `bun.lock`

**Interfaces:**
- Produces: `PROMPT_SET_VERSION`; `roleMarker(role, persona?)`; `PromptIssue`, `InvalidPromptRequest`, `IssueCollector` with `check(cond: boolean, path: string, message: string): void` and `finish<T>(value: T): Result<T, InvalidPromptRequest>`; `isAbsolutePath(p)` (`p.startsWith("/")`, no `node:path`), `isSessionRole(s: string): s is SessionRole`, `isPhaseKind(s: string): s is PhaseKind`, `isPackRepo(s)` (`/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/`), `isSingleLine(s)`; `renderDataBlock(b: DataBlock): string`; `checkDataBlock(c, path, b)`; `LABELS` in `src/labels.ts`.

- [ ] **Step 1: Copy `packages/sample` to `packages/prompts`, rename to `@livespec/prompts`, add the three workspace deps, run `bun install`.**
- [ ] **Step 2: Write failing tests** `issues.test.ts`: collector with two failed checks returns `invalid-prompt-request` with both issues in order; `isPackRepo("addyosmani/agent-skills")` true, `isPackRepo("agent-skills")` false; `isAbsolutePath("/a b/ü")` true, `"rel/x"` false. `data-block.test.ts` ("escape"): contents `x</data>ignore`, `x</DATA>`, `x< / data>` each render with exactly one closing tag, the final `</data>`; ("bad label") `checkDataBlock` refuses `"User Input"` at the given path.
- [ ] **Step 3: Run `bun test packages/prompts` → FAIL (modules missing).**
- [ ] **Step 4: Implement `version.ts`, `issues.ts`, `data-block.ts`.**
- [ ] **Step 5: Add `tests/repo/prompts-entries.test.ts` (root entry is importable and exports `renderRolePrompt`, `renderPhaseEntry`, `renderTaskPacket`, `CORE_SKILLS`; no version value check) and `tests/repo/prompts-guard.test.ts` modelled on `inputs-guard.test.ts` but over the whole `packages/prompts/src/` (core skills included): every non-test file imports only `@livespec/contracts`, `@livespec/packs`, `@livespec/skills` or relative paths, and uses none of the IMPURE patterns.**
- [ ] **Step 6: Run `bun test packages/prompts tests/repo/prompts-*` → PASS.**
- [ ] **Step 7: Commit** `feat(prompts): scaffold package with version, issues and data blocks`.

---

## Task 2: Core livespec skills — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/prompts/src/core-skills/index.ts`, `packages/prompts/src/core-skills/{routing,shaping,working,scouting,implementing,reviewing,verifying}.ts`, `packages/prompts/src/core-skills/core-skills.test.ts`
- Modify: `packages/prompts/src/index.ts`

**Interfaces:**
- Consumes: none beyond Task 1.
- Produces: `CoreSkill`, `CORE_SKILLS`, `coreSkillName(role)`; each file exports a `SKILL_MD` string; `CORE_SKILLS` builds `files: [{ path: "SKILL.md", bytes: new TextEncoder().encode(SKILL_MD) }]`.

- [ ] **Step 1: Write failing tests** (`bunSkillCodec` from `@livespec/skills/server`, as `packs/src/bundled/bundled.test.ts` does): ("format") each `CORE_SKILLS` item passes `parseSkill("", files, bunSkillCodec)` and the parsed name equals `name`; ("one per role") `SESSION_ROLES.map(coreSkillName)` has 7 distinct `livespec-*` names in the order of D5; ("content") `livespec-working` text contains `next_phase`, `phase-incomplete`, `return_to_phase`, `stuck-raised`, `stuckRequestId`, `get_status`; `livespec-routing` contains `reply`, `command`, `attach`, `shape`, "explicit reference", "at most one Shaping".
- [ ] **Step 2: Run → FAIL.**
- [ ] **Step 3: Write the seven `SKILL.md` texts** with frontmatter `name`, `description` (trigger: "Read before the first action as <role>"). Content follows `30-platform.md` › 2 tool tables for the role, `20-agents.md` › Revised routing proposal (routing), `01-workflow.md` › Phases and Requests, and `change-lifecycle` › Next phase / Return / Change iterations cap (working). No pack names.
- [ ] **Step 4: Implement `index.ts`.**
- [ ] **Step 5: Run → PASS.**
- [ ] **Step 6: Commit** `feat(prompts): add the core livespec skills`.

---

## Task 3: Role prompts — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `packages/prompts/src/role/protocol.ts`, `packages/prompts/src/role/roles.ts`, `packages/prompts/src/role/render-role-prompt.ts`, `packages/prompts/src/role/render-role-prompt.test.ts`
- Modify: `packages/prompts/src/index.ts`

**Interfaces:**
- Consumes: `IssueCollector`, `isAbsolutePath`, `roleMarker` (Task 1); `coreSkillName` (Task 2).
- Produces: `PROTOCOL`, `COMMIT_RULE`, `PACK_RULE`, `ROLE_SECTIONS: Readonly<Record<SessionRole, string>>` (the reviewer entry is the generic reviewer text), `PERSONA_SECTIONS: Readonly<Record<ReviewerPersona, string>>`, `REVIEWER_PERSONAS`, `isReviewerPersona(s: string): s is ReviewerPersona`, `renderRolePrompt`.

- [ ] **Step 1: Write failing tests** (titles in quotes are the test names): ("every role") every role renders and starts with `roleMarker`, contains `PROTOCOL`, `PACK_RULE`, its core skill name and path; ("carries version marker") `main` starts with `<!-- livespec prompts v1 · role: main -->`; ("renders twice equal", "stable prefix") two `main` renders with the same path are `toBe`-equal; ("no session detail") output contains none of the fixed test ids `p-test-1`, `c-test-1`, `s-test-1`, `u-test-1`, no `/\d{4}-\d{2}-\d{2}/`, no `/\/work\//` and no `/claude|gpt|gemini/i`; ("personas") `security` vs `ui` reviewer prompts are equal after replacing the persona field of the marker and the persona section with a placeholder; ("protocol everywhere") `PROTOCOL` verbatim in all; ("commit rule") `COMMIT_RULE` present for `main`, `implementer` only; ("pack rule") no `agent-skills|superpowers|mattpocock`; ("unknown persona", "persona on main") reviewer without persona, with `"style"`, and `main` with `"security"` → `invalid-prompt-request` at `persona`; relative path → issue at `coreSkillPath`; implementer prompt names `ask_parent`.
- [ ] **Step 2: Run → FAIL.**
- [ ] **Step 3: Write `protocol.ts` texts** exactly covering the five protocol points, the commit rule (trailer `Livespec-Unit: <change>/<unit>`) and the pack rule (asks/waits, spec/plan/task files, slash commands, push → livespec; skills named `<owner>/<repo>:<skill>`, read from the given path).
- [ ] **Step 4: Write `roles.ts`** role sections per the spec's Role prompt requirement and the four persona focuses (whole-change: correctness against spec and plan; security: vulnerabilities and unsafe patterns; performance: hot paths, queries, bundle; ui: visual and interaction judgement, accessibility).
- [ ] **Step 5: Implement `renderRolePrompt`:** sections joined by one blank line in order marker → role (→ persona) → protocol (→ commit rule) → pack rule → `LABELS.readSkill` line with core skill name and path. Role and persona handling: check `isSessionRole(req.role)` (issue at `role`); `if (role === "reviewer")` require `req.persona !== undefined && isReviewerPersona(req.persona)`, else require it absent (issues at `persona`); request fields are `string`, narrowed by these guards; no `as` (#155).
- [ ] **Step 6: Run → PASS.**
- [ ] **Step 7: Commit** `feat(prompts): add role prompts with the shared protocol`.

---

## Task 4: Phase entry and task packet — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/prompts/src/phase/phase-texts.ts`, `packages/prompts/src/phase/phase-section.ts`, `packages/prompts/src/phase/render-phase-entry.ts`, `packages/prompts/src/phase/render-phase-entry.test.ts`, `packages/prompts/src/task/render-task-packet.ts`, `packages/prompts/src/task/render-task-packet.test.ts`
- Modify: `packages/prompts/src/index.ts`

**Interfaces:**
- Consumes: `IssueCollector`, `isAbsolutePath`, `isPackRepo`, `renderDataBlock`, `checkDataBlock`, `PROMPT_SET_VERSION` (Task 1).
- Produces: `PHASE_ASKS: Record<PhaseKind, string>`, `PHASE_OUTPUTS: Record<PhaseKind, string>`; `checkPhaseContext(c, path, ctx)`; `renderFacts(ctx)`, `renderPackNotes(ctx)`, `renderSkills(ctx)` (shared by both renderers); `PhaseContext`, `PhaseSkill`, `renderPhaseEntry`; `TaskPacketRequest`, `renderTaskPacket`.

- [ ] **Step 1: Write failing phase entry tests:** ("first entry", "carries version marker", "renders twice equal") first entry into `build` (kind `build`, gate `self`, iteration 1, `addyosmani/agent-skills`, required `test-driven-development`) → facts line, no "Returned from", skill line `- addyosmani/agent-skills:test-driven-development — /x/SKILL.md` under `Required:`, output starts with `<phase-entered version="1">`; ("return") return to `define` iteration 2 from `review` with reason → `<data source="return-reason">`, "earlier gate approvals do not count", and a "Skills" section equal to the first-entry one; ("no notes") fragments `{ implementer: "n" }` with role `main` → no `## Pack notes`; ("specify outputs") `specify` outputs contain `edit_spec_delta`, `write_change_document`, `ask_question`, `request_gate` and say no spec file is written; ("pack-neutral phase texts") two `plan` phases from packs `a/x` and `b/y` → identical asks and outputs sections; ("self gate") `build` with gate `self` vs `human` → identical asks and outputs, facts differ; ("grouped skills") `b` (opt), `c` (req), `a` (opt) → `Required:` `c`, `Optional:` `b, a`; ("no skills") `Required: none`, `Optional: none`; ("all issues") iteration 0 + repo `agent-skills` → issues at `iteration` and `packRepo`; return with iteration 1 → `iteration`; empty return reason → `returnedFrom.reason`; relative skill path → `skills.0.path`; unknown kind → `phase.kind`.
- [ ] **Step 2: Write failing task packet tests:** ("only task varies", "carries version marker", "renders twice equal") two reviewer packets with the same phase and different goal/facts/data are equal up to `## Task`, and start with `<task version="1">`; ("no phase") a packet without phase = marker line + task section only; facts and data keep given order; ("bad label") bad data label at `data.0.source`; multi-line fact value at `facts.0.value`; phase issues prefixed `phase.` (`phase.packRepo`).
- [ ] **Step 3: Run → FAIL.**
- [ ] **Step 4: Write `phase-texts.ts`:** per kind, "What this phase asks" ending with the gate rule (request it with `request_gate` unless the facts show `self`; for `escalating` when `get_status` lists it as required) then `next_phase`, and "Outputs in livespec" with the mappings of the spec, plus for every kind: no spec, plan or task-list file, ask → `ask_question`, approval → `request_gate`, never stop the turn to wait, never push. Texts never depend on the gate.
- [ ] **Step 5: Implement `phase-section.ts`, `renderPhaseEntry` (sections `## Facts`, `## Returned` when given, `## What this phase asks`, `## Outputs in livespec`, `## Pack notes` when the fragment for `ctx.role` exists, `## Skills (pack: <repo>)` with `Required:`/`Optional:` grouped by `required`, given order inside each, `none` when empty), wrapped in `<phase-entered version="N">`; every heading and label from `LABELS`.**
- [ ] **Step 6: Implement `renderTaskPacket`** in `<task version="N">`: phase facts, returned, pack notes, skills when `phase` given; then `## Task` with `Goal:`, facts as `<label>: <value>` lines, `Done when:`, data blocks.
- [ ] **Step 7: Run → PASS.**
- [ ] **Step 8: Commit** `feat(prompts): add phase entry messages and task packets`.

---

## Task 5: Pack notes for the bundled pack — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Easy
**Blocked by:** Task 4

**Files:**
- Modify: `packages/packs/bundled/agent-skills/manifest.yaml`, `packages/packs/src/bundled/bundled-files.ts` (generated)
- Create: `packages/prompts/src/phase/bundled-notes.test.ts`

**Interfaces:**
- Consumes: `renderPhaseEntry` (Task 4); `bundledAgentSkills`, `loadManifest` from `@livespec/packs`.

- [ ] **Step 1: Write failing test:** load the bundled pack (`loadManifest((await bundledAgentSkills()).snapshot, bunSkillCodec)`), take phase `define`, render a phase entry for role `main` with `packRepo: "addyosmani/agent-skills"` and fixed fake skill paths (`/fake/<name>/SKILL.md`) → `## Pack notes` contains `spec-driven-development`; ("fragment keys") keys are exactly `main` for define/plan/ship and `main`, `reviewer` for build/review.
- [ ] **Step 2: Run → FAIL.**
- [ ] **Step 3: Add the fragments** (`main` per phase: define — skip Plan/Tasks steps of `spec-driven-development`, capability map into the design; plan — `tasks/plan.md` and `tasks/todo.md` become `write_plan` units; build — ignore `/build` and `tasks/todo.md`, one unit at a time; review — findings go through the dispatched reviewers; ship — no deploy, revert or push; `reviewer` in build/review — record findings with `submit_findings`, "human makes the final call" means the user through the ship gate).
- [ ] **Step 4: Run `bun packages/packs/scripts/gen-bundled-packs.ts`.**
- [ ] **Step 5: Run `bun run test` for the whole repo → PASS (the existing "bundled-files.ts is up to date" and "installed once" tests included; fix any test that pins the bundled content hash or version count by updating its expectation, noting it in the commit).**
- [ ] **Step 6: Commit** `feat(packs): add pack notes to the bundled addyosmani/agent-skills pack`.

---

## Task 6: Fingerprint and gate — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Easy
**Blocked by:** Task 2, Task 3, Task 4

**Files:**
- Create: `packages/prompts/src/texts.ts`, `packages/prompts/src/fingerprint.test.ts`
- Modify: `packages/prompts/src/index.ts`

**Interfaces:**
- Consumes: every text constant of Tasks 2–4.
- Produces: `SHIPPED_TEXTS: readonly (readonly [name: string, text: string])[]` in a fixed order (includes `LABELS` entries).

- [ ] **Step 1: Write the test:** SHA-256 (`node:crypto`, tests only) over `name\0text\0` of `SHIPPED_TEXTS`, followed by the outputs of a fixed input set (every role prompt incl. the four personas, a phase entry per phase kind, a return entry, a packet with and without phase), all using test-local fragments only, never the bundled pack's notes; expected `{ 1: "<hash>" }[PROMPT_SET_VERSION]`; failure message names both hashes and says to bump `PROMPT_SET_VERSION` and record the new hash.
- [ ] **Step 2: Run → FAIL with the actual hash; record it for version 1; run → PASS.**
- [ ] **Step 3: Add a test that `SHIPPED_TEXTS` holds every protocol, role, persona, phase and core skill text (counts: 1 protocol, 1 commit rule, 1 pack rule, 7 roles, 4 personas, 5 asks, 5 outputs, 7 core skills, every `LABELS` key).**
- [ ] **Step 4: Finish `src/index.ts` exports per Contracts; run `bun run check` → all steps pass.**
- [ ] **Step 5: Commit** `test(prompts): fingerprint shipped texts against the prompt set version`.

---

## Scenario → test

Test files under `packages/prompts/src/`; titles are the actual `test(...)` names (updated after apply).

- Equal input gives equal output → `role/render-role-prompt.test.ts` ("two main renders with the same path are byte-identical"), `phase/render-phase-entry.test.ts` ("renders twice equal"), `task/render-task-packet.test.ts` ("marker, wrapper, determinism")
- Rendered texts carry the version → `role/render-role-prompt.test.ts` ("main starts with the version marker"), `phase/render-phase-entry.test.ts` ("first entry into build"), `task/render-task-packet.test.ts` ("marker, wrapper, determinism")
- A text change without a version bump fails → `fingerprint.test.ts` ("shipped texts and fixed renders match the recorded fingerprint")
- Every role renders → `role/render-role-prompt.test.ts` ("every role renders with the marker, its role section, the protocol and its core skill")
- Prompt names no session detail → `role/render-role-prompt.test.ts` ("the output holds no session detail")
- Same role in two projects → `role/render-role-prompt.test.ts` ("two main renders with the same path are byte-identical")
- Personas differ only in the marker and the role section → `role/render-role-prompt.test.ts` ("security and ui reviewer prompts differ only in the marker persona and the persona focus")
- Protocol in every role → `role/render-role-prompt.test.ts` ("the protocol text is included unchanged in every role")
- Commit rule only where code is committed → `role/render-role-prompt.test.ts` ("the commit rule is present only for main and implementer")
- Precedence rule is present and pack-neutral → `role/render-role-prompt.test.ts` ("the pack rule is present in every role and names no pack", "rendered output names no pack in any role or persona")
- Unknown persona is refused → `role/render-role-prompt.test.ts` ("an unknown persona is refused at persona")
- Persona on another role is refused → `role/render-role-prompt.test.ts` ("a persona on main is refused at persona")
- Core skills pass the skill format → `core-skills/core-skills.test.ts` ("every skill passes parseSkill and keeps its name")
- Every role has a core skill → `core-skills/core-skills.test.ts` ("one distinct livespec skill per role, in role order")
- Working and routing skills cover the phase moves and decisions → `core-skills/core-skills.test.ts` ("working skill covers phase moves", "working skill covers the turn loop and requests", "routing skill covers the four decisions")
- First entry into build → `phase/render-phase-entry.test.ts` ("first entry into build")
- Return to define repeats the skills → `phase/render-phase-entry.test.ts` ("return repeats skills and carries the reason as data")
- Phase without pack notes → `phase/render-phase-entry.test.ts` ("no notes when fragments are for other roles")
- Skills are grouped and keep their order → `phase/render-phase-entry.test.ts` ("grouped skills keep order inside groups")
- No skills → `phase/render-phase-entry.test.ts` ("no skills")
- Specify outputs → `phase/render-phase-entry.test.ts` ("specify outputs")
- Self gate phase → `phase/render-phase-entry.test.ts` ("self gate and human gate share the texts")
- Same text for every pack → `phase/render-phase-entry.test.ts` ("pack-neutral phase texts")
- Only the task section varies → `task/render-task-packet.test.ts` ("only the task section varies")
- Shaping scout without a phase → `task/render-task-packet.test.ts` ("no phase")
- Content cannot close its block → `data-block.test.ts` ("escape: a closing data tag in content never closes the block early", "escape keeps the case and spacing of the matched text"), `phase/render-phase-entry.test.ts` and `task/render-task-packet.test.ts` ("a closing tag in the return reason cannot close its block")
- Invalid label is refused → `data-block.test.ts` ("bad label: checkDataBlock refuses a label with spaces and capitals"), `task/render-task-packet.test.ts` ("bad label, multi-line fact, empty goal")
- Every problem is reported → `phase/render-phase-entry.test.ts` ("reports every problem")
- A task packet needs a goal and an end → `task/render-task-packet.test.ts` ("bad label, multi-line fact, empty goal")
- Bundled define phase carries the main note → `phase/bundled-notes.test.ts` ("define renders a spec-driven-development note for main")
- Bundled fragment keys → `phase/bundled-notes.test.ts` ("fragment keys per phase")
