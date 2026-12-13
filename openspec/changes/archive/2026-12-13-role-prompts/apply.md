# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `role-prompts`
**Iteration**: `1`
**Applied at**: `2026-12-12 17:57` (UTC)
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final reviewer: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.role-prompts`
- **Worktree branch**: `role-prompts`
- **Feature branch**: `change/role-prompts`
- **Base branch**: `main`

---

## Commits

- **Range**: `6cf6390..f4230ba` (this receipt's commit follows)
- **Count**: `27`

---

## Tasks

- **Completed**: `20 of 20` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

> Contracts changed during apply, each with its reason. Cumulative:
> keep entries from earlier iterations. Write `none` if there are none.

- `Data block` (public text format): the escape regex captures the matched word, `/<(\s*)\/(\s*)(data)/gi` → `<$1\/$2$3`, so `</DATA>` becomes `<\/DATA>` instead of a lowercased `<\/data>`. Spec "Untrusted data blocks" allows only the `/` to change. Internal decision under the contract rule, made in Task 4 fix round 2; plan.md updated.
- `renderTaskPacket` validation (addition): it also refuses an empty `goal` or `doneWhen` (paths `goal`, `doneWhen`). The spec's refusal list does not name these; this is a deliberate addition so a packet always states its task and end.
- `LABELS` (internal): now `as const satisfies Readonly<Record<string, string>>` with an exported `LabelKey`, so `label()` takes a closed key set; no text change.
- `@livespec/prompts` dependencies (internal): `@livespec/packs` moved to `devDependencies` because only tests use it; the purity guard no longer allows it in production code.
- `SHARED_RULES` (internal): exported from `phase/phase-texts.ts` so the fingerprint covers it.
- Core skill descriptions (internal wording, ruling R2): they end with "Read before your first action as the <role>." instead of the plan's "Read before the first action as <role>".

---

## Lanes

> One row per plan task. Lane branch is `<change-name>--task-<N>` or
> `sequential`. The Commit range above covers the lane merges too.

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `6cf6390..45b96a3` | approve with notes (minors deferred) | n/a (sequential) |
| Task 2 | sequential | `02fe0e4..cb3354a` | approve after fix round 1 | n/a (sequential) |
| Task 3 | sequential | `a8f2f02..52668c6` | approve after fix round 1 | n/a (sequential) |
| Task 4 | sequential | `dc465ad..0209d78` | approve after fix round 2 | n/a (sequential) |
| Task 5 | sequential | `97551a3..46476cf` | approve after fix round 1 | n/a (sequential) |
| Task 6 | sequential | `71b81d2..4226a35` | approve after fix round 1 | n/a (sequential) |
| Final review | sequential | `6cf6390..fc192fc`, fix wave `fc192fc..f4230ba` | approve with notes; fix wave re-review residuals adjudicated (R5, R6) | n/a |

Every task touched `packages/prompts/src/index.ts` or depended on the previous task, so lanes ran one after another in the worktree.

## Rulings made during apply

- R1: the entries test grows per task (Task 1 asserted only importability and the version export). Cost if wrong: one test edited in three tasks.
- R2: core skill description wording accepted as written. Cost if wrong: a wording change and a fingerprint re-record.
- R3: inside a task packet the phase context's own kind path is `phase.phase.kind` (spec prefix rule). Cost if wrong: one path string.
- R4: the version-1 fingerprint was re-recorded instead of bumping, because version 1 is unreleased. Cost if wrong: a later version bump.
- R5: `SHARED_RULES` (with `ask_question`) stays in phase entries. Phase entries are for the main agent; subagent task packets never carry the asks or outputs sections (spec "Task packet"). Cost if wrong: a text change plus role validation in `renderPhaseEntry`.
- R6: "Define/Plan/Ship" gate names in the core skills stay. They are core request kinds (`define-gate`, `plan-gate`, `ship-gate` in `REQUEST_KINDS`), not pack phase ids. Cost if wrong: a wording change for packs with other phase names.

## Deferred minors (for finalize/follow-ups)

- `working.ts` lists "Stuck: `report_stuck`" in the request list without the cap scoping given later in the same skill.
- The shared protocol lists only the main agent's request tools; the orchestrator's channels are named in its role section and skill.
- `phase.id`, `gate`, `checks` and `returnedFrom.phaseId` are printed without single-line validation (manifest-derived).
- `renderPhaseEntry` assembles its own section list instead of reusing `renderPhaseSections` (asks and outputs interleave).
- Test polish: turn-loop order not asserted; `readSkillLine` in the role prompt test rebuilds the production format; no fixture renders a packet without phase but with a data block; `descriptionOf` returns `""` silently (a test catches it).
- Consumers: render phase entries only for role `main` (R5), and materialise core skills at a stable path so `coreSkillPath`, and with it the role prompt, stays byte-identical.

## Verification evidence

- `bun run check` at `f4230ba`: exit 0. Typecheck, lint, format:check and build pass; 4267 tests pass, 0 fail.
- Fingerprint for version 1: `7825a709983b6c04c475ebc41bc27ed0412555f87f3def9a74b1e009c633015f`.

---

## Next step

Run `/opsx-verify`.
