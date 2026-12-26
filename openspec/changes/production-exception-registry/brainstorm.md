## Design Summary

**Intent.** Production code follows strict checks, and every exception needs the owner's approval (#275). Today a comment can switch off the rule that checks comments, and loosened configuration needs no approval. This change (#280) puts every exception in one registry and checks it from outside `bun lint`, where no comment can reach it.

**What a contributor sees.**

- `task lint` runs a standalone checker. It names the file and the exact content of every exception that has no approved entry, and every entry that matches nothing.
- An entry in `lint/exceptions.json` holds the kind, the file, the exact covered content, the reason and the approver.
- A suppression entry covers the directive together with the line of code it applies to. Changing either one drops the approval.
- A directive that covers a whole file or an open-ended range is refused and cannot be approved, because its covered content is not fixed. Production code has none today.
- A recorded strict level says how strict the configuration must be. A setting looser than that level needs an entry; a stricter one does not.
- Test code still suppresses checks freely, and rules relaxed only for test code need no entry. The patterns that decide what counts as test code do need entries.

**Kinds in this change.**

| Kind | Covers |
|---|---|
| Suppression | Lint, type check, Svelte and formatter directives in TypeScript, JavaScript and Svelte; Rust `#[allow]` and `#[expect]`, also through `cfg_attr`; Go `nolint` |
| Configuration | Lint rules, lint and format exclusions, test file patterns, strict `tsconfig` settings and exclusions, Clippy settings and extra Clippy configuration files |

#284 (dynamic imports) and #285 (comments) each add a kind without changing the shape of an entry.

**Fresh scan (commit 6be12917).**

- The example in #280 still passes `bun lint`.
- `prettier-ignore` switches the formatter off in `.ts` and `.svelte` files, and no check looks for it.
- `/** @ts-ignore */` works for the type checker, but `livespec/approved-exceptions` does not recognise that form.
- The exclusion lists and `testFiles` are compared in `task test`, not in `task lint`. Nothing stops most rules from being lowered or removed.
- `scripts/**` gives 17 findings under the production rules, and `packages/*/scripts/**` gives 6. All are fixed in code, without exceptions.

**Existing requirements this change alters** (`repo-scaffold`):

| Requirement | Change |
|---|---|
| Lint and format checks | Exclusions and test patterns also need approved entries, checked by `task lint`; `scripts/**` and `packages/*/scripts/**` follow the production rules |
| No lint attributes in Rust production code | The absolute ban becomes "refused without an approved entry" |
| Contributor conventions | `AGENTS.md` describes the registry and the approval rule |

`No unwrap or expect in Rust production code` keeps its meaning: no attribute lifts it, approved or not.

**Non-goals.** The dynamic import kind (#284), the comment kind (#285), and who may approve (#279).

## Alternatives Considered

### Alternative A: Recorded strict level plus registry
- **Approach**: Record the required strictness under `lint/`. Every looser setting needs its own approved registry entry.
- **Pros**:
  - Each loosening has its own reason and approver.
  - Tightening a check needs no approval.
  - Suppressions and configuration share one list.
- **Cons**:
  - A new rule must also be added to the strict level to be protected.

### Alternative B: Baseline snapshot of the configuration
- **Approach**: Record the whole configuration and fail on any difference.
- **Pros**:
  - The simplest checker.
- **Cons**:
  - Tightening and loosening fail alike.
  - Updating the snapshot accepts a loosening without a reason.
- **Why not chosen**: It adds a second list that carries no approval, which contradicts "recorded in one registry and approved by the owner" in #275.

### Alternative C: Keep the check as a lint rule
- **Approach**: Extend `livespec/approved-exceptions` with more directives and kinds.
- **Pros**:
  - Reuses the linter's parser and its reports.
- **Cons**:
  - A comment can still disable the rule.
  - It cannot see Rust, Go or configuration.
- **Why not chosen**: It keeps the problem this change exists to remove.

## Agreed Approach

Alternative A, chosen by the owner on 2026-12-26. It is the only one that gives every loosening a reason and an approver while leaving contributors free to tighten checks.

## Key Decisions

**Decided by the owner on 2026-12-26**

1. Loosened configuration is detected against a recorded strict level.
2. The registry stays at `lint/exceptions.json`, the path #279 protects, with a new entry shape: `kind`, `file`, `content`, `reason`, `approvedBy`.
3. Whole-file and open-ended directives are refused outright in production code.
4. `livespec/approved-exceptions` is removed, so one checker remains.
5. `packages/*/scripts/**` stops counting as test code and its findings are fixed.
6. The exclusion of `src/service-worker` is removed from both web `tsconfig` files, because the folder does not exist.
7. The 28 entries below are approved. Anything beyond them needs a new approval.

**Approved suppressions.** The reasons in `lint/exceptions.json` move over unchanged.

| # | File | Suppresses |
|---|---|---|
| 1 | `packages/contracts/src/kernel/ids.ts` | Type assertion rules |
| 2 | `packages/store/src/transaction.ts` | Type assertion rules |
| 3 | `packages/store/src/projectors.ts` | Type assertion rules |
| 4 | `packages/contracts/src/system/event-bus.ts` | Type assertion rules |
| 5 | `packages/durable-docs/src/decode/decode.ts` | `no-thenable` |
| 6 | `packages/di/src/binding-map.ts` | Type assertion rules |

**Approved configuration**

| # | Loosens | Value | Reason |
|---|---|---|---|
| 7 | Lint exclusion | `packages/adapter-bun/**` | Fork of an outside project |
| 8 | Lint exclusion | `tests/repo/fixtures/remote-files/**` | Deliberately broken test input |
| 9 | Lint exclusion | `tests/repo/fixtures/lint/**` | Deliberately broken test input |
| 10 | Lint exclusion | `tests/repo/fixtures/typecheck-error/**` | Deliberately broken test input |
| 11 | Format exclusion | `docs/**` | Documents, not code |
| 12 | Format exclusion | `openspec/**` | Documents, not code |
| 13 | Format exclusion | `LICENSE.md` | Must match the license text byte for byte |
| 14 | Format exclusion | `packages/adapter-bun/**` | Fork of an outside project |
| 15 | Format exclusion | `packages/packs/bundled/**` | Vendored text |
| 16 | Format exclusion | `packages/durable-docs/tests/domain/fixtures/**` | Test input |
| 17 | Format exclusion | `packages/forge/tests/fixtures/**` | Test input |
| 18 | Format exclusion | `tests/repo/fixtures/remote-files/**` | Test input |
| 19 | Format exclusion | `tests/repo/fixtures/typecheck-error/**` | Test input |
| 20 | Test code pattern | `packages/*/tests/**` | Test code |
| 21 | Test code pattern | `tests/**` | Test code |
| 22 | Test code pattern | `e2e/**` | Test code |
| 23 | Test code pattern | `e2e.config.ts` | Test code |
| 24 | Test code pattern | `crates/*/tests/**` | Test code |
| 25 | Type check exclusion in `tsconfig.json` | `tests/repo/fixtures/remote-files` | Test input |
| 26 | Type check exclusion in `tsconfig.json` | `tests/repo/fixtures/typecheck-error` | Holds a deliberate type error |
| 27 | Type check exclusion in `apps/web/tsconfig.check.json` | `src/svelte-shim.d.ts` | The file exists only for lint |
| 28 | `skipLibCheck` in `tsconfig.json` | `true` | Turning it off reports errors inside the declarations of `bun-types`, `gaxios` and `vite` |

**Proposed for this gate: the limits of the Rust check recorded on #280**

The issue has a comment from #277 listing what the current Rust check misses. The proposal is:

| Limit | Proposal |
|---|---|
| A file declared both as a test module and as a production module counts as test code | Fix: it counts as production |
| `union as T` in a test list element can hide a later attribute | Fix |
| A second `clippy.toml` or a `.clippy.toml` can loosen Clippy | Fix: it is a configuration exception |
| A `#[cfg(test)]` module with a `path` attribute or inside a block counts as production | Keep: it reports too much, never too little |
| An attribute produced by a macro is not seen | Follow-up issue, opened only with the owner's approval |
| Clippy does not report `v.map(Option::unwrap)` | Follow-up issue: it is a gap in the unwrap rule, not an exception |

**Known limit until #279.** The checker stops exceptions that are not recorded. It cannot tell who wrote `approvedBy`, who lowered the strict level, or who edited the checker itself. #279 closes that by requiring the owner's review for `lint/**` and `scripts/lint/**`.

**Added during apply.** #428 put four `no-empty` suppressions into the registry after this list was approved. The owner confirmed them in the new form on 2026-12-26, which makes 32 entries.

## Open Questions

None. Both open questions of #280 are answered by decisions 1 and 2.
