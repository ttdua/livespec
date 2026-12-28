## Why

The rule that checks suppression comments runs inside `bun lint`, so a comment can disable it: `/* oxlint-disable livespec/approved-exceptions, typescript/no-explicit-any */` passes lint today. A formatter directive and one form of `@ts-ignore` are not checked at all, and a lint rule can be turned off in the configuration without approval. The owner decided in #275 that every exception is recorded in one registry and approved. #283, #284, #285 and #416 build on that registry, so it comes first.

## What Changes

**Exception check**
- From: a lint rule plus a stale-entry script, and a separate Rust attribute script
- To: one standalone checker, run by `task lint` as `lint:exceptions`, that reads the sources and the configuration itself
- Reason: no comment can switch it off, and one place decides for every language
- Impact: `livespec/approved-exceptions` is removed

**Registry `lint/exceptions.json`**
- From: `file`, `rules`, `code`, `reason`, `approvedBy`, for lint suppressions only
- To: `kind`, `file`, `content`, `reason`, `approvedBy`, for every kind
- Reason: later changes add a kind without changing the shape
- Impact: the ten existing entries, four of them added by #428, are rewritten with their reasons unchanged; 22 configuration entries are added. The owner approved all 32 on 2026-12-26

**Loosened configuration**
- From: exclusions and test patterns are compared in `task test`; nothing protects rule levels
- To: every setting looser than `lint/strict-level.json` needs an approved entry, and `task lint` checks it
- Reason: loosening a check is an exception like any other
- Impact: `.gitignore` can no longer hide a tracked file from lint. Whoever loosens a check needs the owner's approval; tightening does not

**Rust lint attributes**
- From: `#[allow]` and `#[expect]` are always refused in production code
- To: `#[expect]` on an item can be approved; `#[allow]` and inner attributes stay refused
- Reason: one registry for every language
- Impact: none today, no such attribute exists

**Scripts**
- From: `scripts/**` and `packages/*/scripts/**` count as test code
- To: both follow the production rules
- Reason: they hold the lint tooling and generators, not tests
- Impact: 23 lint findings are fixed in code, without exceptions

The exclusion of the folder `src/service-worker`, which does not exist, is removed from both web `tsconfig` files.

Out of scope: dynamic imports (#284), comments (#285), who may approve (#279), and the two Rust gaps that became follow-up issues under #275.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `repo-scaffold`:
  - Adds requirements for the registry, for suppressions, for the strict level and for loosened configuration.
  - Renames and changes "No lint attributes in Rust production code".
  - Changes "Lint and format checks", "Single quality command" and "Contributor conventions".
- `ci-pipeline`: "Grouped task names" gains the leaf `lint:exceptions`; `lint:rust` no longer checks attributes.

## Impact

- **Lint tooling:** `scripts/lint/`, `lint/`, `.oxlintrc.json`, `Taskfile.yml`.
- **Type check configuration:** `apps/web/tsconfig.json`, `apps/web/tsconfig.check.json`.
- **Scripts:** `scripts/*.ts`, `scripts/design/`, `packages/forge/scripts/`; output and behaviour stay the same.
- **Tests and docs:** `tests/repo/`, `AGENTS.md`.
- **Product code:** none changes.
- **Dependencies:** none added.
