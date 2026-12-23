## Design Summary

Move the repository to Bun 1.5.0 and use the parts of it that pay off here: a faster local gate with fewer tools, a thinner `adapter-bun` fork, and a smaller, faster `livespec` binary. Source: #270, extended by the owner to use as much of Bun 1.5 as is useful, to drop the temporary `adapter-bun` workaround, and to pick up the new upstream adapter. #271 (wording of *Strict TypeScript*) is folded in.

**Who it serves.** Contributors and agents, who wait for the pre-commit and pre-push hooks on every change, and users of the binary, who get a faster start and lower memory use.

**What changes for them**

- `task` names, hooks and CI jobs stay the same. The tools behind `lint:ts`, `lint:format`, `fmt:ts` and `lint:types:web` change.
- Three dev dependencies go away: `oxlint`, `oxlint-tsgolint`, `oxfmt`.
- The web build no longer starts a second process to work around a Bun bug.
- The `livespec` binary is compiled ahead of time.

**Trial results.** Measured on 2026-12-22 on throw-away copies of `f1869553` (macOS arm64). The machine was under heavy outside load, so times are only comparable in order of magnitude; the change re-measures them.

| Item | Result on Bun 1.5.0 |
|---|---|
| Stale directory listing (#225) | Reproduction script: 7 of 200 runs fail on 1.4.5, 0 of 200 on 1.5.0. Eight in-process web builds: 0 failures |
| `svelte-check` on TypeScript 7.1 | 17.4 s to 7.7 s, 2 to 4 s with its cache. Reports the same 2 type errors and 1 Svelte warning on a deliberately broken component |
| `bun lint` | Same 63 findings as oxlint 1.96 on a file of deliberate violations. Runs both `livespec` plugin rules with the expected lines on the existing fixtures |
| `bun fmt` | Differs from oxfmt 0.81 in 1 of 2850 files |
| Ahead-of-time binary | 192 MB to 95 MB, start 211 ms to 81 ms, memory after 200 requests 134 MB to 88 MB. The 37 executable and bundle tests pass |
| Package tests | 6322 pass, 0 fail |

**Existing requirements this change alters**

| Capability / requirement | Alteration |
|---|---|
| `repo-scaffold` / *Bun workspace layout* | Minimum Bun rises from 1.4 to 1.5 |
| `repo-scaffold` / *Strict TypeScript* | States that `scripts/design` is type-checked (#271) |
| `repo-scaffold` / *Lint and format* | Names `bun lint` and `bun fmt` instead of oxlint and oxfmt |
| `ci-pipeline` / *Fast type check*, *Local git hooks* | The web app is checked on TypeScript 7.1; scenario wording no longer names oxlint |
| `adapter-bun-fork` / *Vendored adapter package*, *Application-owned entry*, *Documented divergence from upstream* | Upstream baseline moves from 1.0.3 to 1.0.4 |
| `adapter-bun-fork` / *Single executable with embedded assets* | The web executable is compiled ahead of time |

`ci-pipeline` / *Skipped when unchanged*, *Parallel unit tests* and *Test worker cap* stay as specified.

## Alternatives Considered

### Alternative A: Everything useful, each behind a condition
- **Approach**: Upgrade Bun and the adapter, move the web type check to TypeScript 7.1, replace oxc with `bun lint` and `bun fmt`, compile the binary ahead of time. Each replacement has a condition; if it is not met, the current tool stays and the reason is recorded.
- **Pros**: Fewest tools to maintain; the largest gain for the hooks and the binary; one round of fixing for the upgrade.
- **Cons**: The widest change; the ahead-of-time binary adds runtime risk to what is otherwise tooling work.

### Alternative B: As A, with the ahead-of-time binary in its own change
- **Approach**: Ship the toolchain first and the binary later.
- **Pros**: Runtime risk is reviewed alone.
- **Cons**: A second full change for a one-line setting; the binary gain arrives later.
- **Why not chosen**: Keeping it as the last, separately revertible commit gives the same isolation.

### Alternative C: Versions, adapter and `svelte-check` only
- **Approach**: Keep oxlint, tsgolint and oxfmt.
- **Pros**: Smallest diff; oxc keeps its editor language server.
- **Cons**: Three more dependencies that must be upgraded in step with TypeScript 7.
- **Why not chosen**: `bun lint` covered every configured rule in the trial, which is the condition #270 set for replacing oxc.

## Agreed Approach

Alternative A, chosen by the owner on 2026-12-22, together with archiving `optimize-ci-cd` first so that this change edits up-to-date specs.

**Goals**

- `task check` and three `task test:unit` runs in a row are green on Bun 1.5.0, with no test lost.
- A deliberate type error in a `.ts` file and in a `.svelte` file still fails `task lint:types`.
- Before and after times for `task lint` and `task test`, and size, start time and memory of the binary, are recorded.

**Non-goals**

- Dropping the `adapter-bun` fork. Upstream 1.0.4 still has no application-owned entry and still rejects unknown prefixed variables.
- Making tests independent of CPU load (#272).
- Linting or formatting `.svelte` files.

**Anti-goals**

- A weaker gate: no rule is dropped, no finding silenced and no timeout raised to make the upgrade pass.

## Key Decisions

1. **Each replacement has a condition.** If it is not met, that item is left out and the reason goes into the change.

   | Item | Condition |
   |---|---|
   | `bun lint` | Every configured rule and both `livespec` rules run; each finding that only a current oxlint reports is explained |
   | `bun fmt` | Existing ignore scope is kept; reformatting stays limited to the known difference |
   | TypeScript 7.1 for the web app | Same diagnostics as TypeScript 6 on deliberate errors, and nothing new on clean code |
   | Ahead-of-time binary | Executable tests, Playwright, journeys replay and the Rustrak telemetry smoke check pass |

2. **TypeScript 6 stays beside 7.1.** With 7.1 as the main `typescript`, the SvelteKit build crashes under Bun. This follows the side-by-side setup in #270.
3. **The workaround is removed only with its proof.** A regression test covers the case from #225: a file written just before an in-process build must be found.
4. **The ahead-of-time binary is the last commit**, so it can be reverted alone.
5. **`bun check -i` is not used.** It saves about 1.4 s, but Bun documents that it can report different errors from a full check, and CI does not repeat lint.
6. **`bun lint --staged` is not used.** An edit can break a type-aware rule in a file that was not staged.
7. **Accepted cost:** `bun lint` has no editor language server yet, so editors stop showing lint findings inline.

## Open Questions

None of these needs an answer from the owner; the change resolves them.

- **`tests/web/telemetry/bundle.test.ts` is unstable.** Two of its tests found no client assets in 2 of 4 full runs on Bun 1.5.0, with and without the ahead-of-time binary. The cause is unknown, and it was not checked whether 1.4.5 is affected. The helper turns every directory-read error into an empty list, which may hide it. The cause must be found and its flaky class guarded.
- **New findings from the upgrade.** Two type errors in the `contracts` port tests, one unnecessary assertion in `units`, and 11 lint findings on `.svelte` imports in files such as `kinds.ts`. The last group appeared only with the full dependency upgrade; its cause is not yet known.
- **About 29 findings that oxlint 1.99 reports and `bun lint` does not** (`consistent-return`, `strict-boolean-expressions`). The trial comparison was against 1.96, so these may be new checks in oxlint or gaps in `bun lint`.
- **Telemetry in the ahead-of-time binary.** Bun documents that OpenTelemetry auto-instrumentation does not work there. The smoke check decides whether livespec depends on it.
