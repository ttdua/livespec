# Verification Report

**Change**: `skip-unchanged-lint`
**Verified at**: `2026-12-30 16:10`
**Iteration**: `1`
**Verifier**: parent session, inline

## 1. Structural Validation

- [x] `openspec validate skip-unchanged-lint --strict`: valid

## 2. Task Completion

- [x] 6 of 6 boxes are ticked

## 3. Requirement Evidence

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Skipped when unchanged | MODIFIED | Pass | `Taskfile.yml`: `sources` of the three language lints, success marker on all seven checks; `AGENTS.md` |

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh

**Test command**: `task check` on `5a9e9c2b`
**Result**: exit 0; 13575 pass, 4 skip, 0 fail in the unit tests; Rust tests pass

| Scenario | Test |
|---|---|
| Unchanged leaf is skipped | `lint-skip.test.ts`: `an unchanged leaf is skipped` |
| Documentation change runs no language lint | `lint-skip.test.ts`: `a documentation change runs no language lint` |
| Change runs the lint of its language | `lint-skip.test.ts`: `a change runs the lint of its language` (changed files only) |
| Embedded file runs the Rust lint | `lint-skip.test.ts`: `an embedded file runs the Rust lint` |
| Failed lint runs again | `lint-skip.test.ts`: `a failed lint runs again` |
| Killed lint runs again | `lint-skip.test.ts`: `a killed lint runs again` |
| Sources are guarded | `scripts.test.ts`: `skippable leaves declare complete sources`, `language lint sources cover every tracked file`, `Rust embeds are covered` |
| Skipping is documented | `agents-md.test.ts`: `documents skipped lints` |

## 5. Design and Contract Coherence

**Drift warnings**:

- Added, deleted and renamed files were checked by hand on a sample project, not in a repository test.
- Failed and killed runs are tested for `lint:ts` and `lint:types:root`; the other five checks share the same marker commands.
- A broken link or unreadable folder in `packages/*/node_modules` can hide a change (design, Risks).
- `test workers default to half the cores and can be overridden` timed out at 5 seconds once in a direct `bun test` run on a busy machine. It passed in the `task check` run after that. This change does not touch it.

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `9dd4028a..5a9e9c2b`

## Overall Decision

- [x] PASS_WITH_WARNINGS: proceed, noting the drift warnings above

**Next step**: the code review gate, then finalize.
