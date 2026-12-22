# Measurements

Machine: macOS (Darwin 24.6.0), 10 cores, heavily loaded by unrelated processes. Times are wall clock (`/usr/bin/time -p`, `real`); load is `uptime`'s 1, 5 and 15 minute averages before → after each run.

`Before`: Bun 1.4.5, commit `b58574b5`, 2026-12-22, with only `scripts/measure-binary.ts` changed.

| Measurement | Before | Load (Before) | After | Load (After) |
|---|---|---|---|---|
| `task lint`, `.task` removed | 19.7 s | 87.5 103.3 90.5 → 80.7 100.7 89.8 | | |
| `task lint` after editing one `packages/*/src` file | 29.7 s | 80.7 100.7 89.8 → 82.4 99.1 89.6 | | |
| `task test` (includes a web build) | 199.3 s | 82.4 99.1 89.6 → 122.7 111.4 96.6 | | |
| Unit tests | 8046 in 848 files (8042 pass, 4 skip, 0 fail) | same run | | |
| Binary size (`sizeBytes`) | 142163586 | 155.3 127.8 90.5 → 111.6 120.2 89.3 | | |
| Start to first healthy response (`startMs`, median of 5) | 125 ms | same run | | |
| Memory after 200 requests (`rssBytes`, median of 5) | 145227776 | same run | | |

The first three rows ran one after another in that order; the load varies enough that single timings are only indicative. The binary rows come from `bun scripts/measure-binary.ts`; the edit for the second row appends a comment to `packages/sample/src/index.ts`.

## Web type check on TypeScript 7.1

2026-12-22, `svelte-check` 4.8.2. A type error (`const n: number = "x"`), an unchecked index (`const first: string = xs[0]`) and an `<img>` without `alt` were added to `ProjectList.svelte`, then the file was restored.

| Command | Findings (line:column) | Exit |
|---|---|---|
| `svelte-check --tsconfig ./tsconfig.json --fail-on-warnings` (TypeScript 6.0.3) | type error 6:9, unchecked index 7:34, `a11y_missing_attribute` 25:1 | 1 |
| `svelte-check --tsconfig ./tsconfig.check.json --fail-on-warnings --tsgo` (TypeScript 7.1.2) | the same three, at the same positions | 1 |

Missing component: with `src/svelte-shim.d.ts` removed from the `exclude` of `tsconfig.check.json`, `tests/repo/web-typecheck.test.ts` failed because `NoSuch.svelte` was no longer reported; the other findings stayed.

Clean install (all `node_modules`, `apps/web/.svelte-kit` and `.task` removed, then `bun install --frozen-lockfile`): `task lint:ts`, `task --force lint:types` and `task lint:ts` each exited 0. The installed `svelte/types/index.d.ts` declared `*.svelte` before the type check and no longer after it. Repeated at `d4a6f6fc` with `bun lint`: the same three commands and `task lint:format` each exited 0.

## bun lint against oxlint 1.96

2026-12-22. One file of deliberate violations, copied into `packages/sample/src` as production code and as `.test.ts`, linted by both with `--type-aware -f json`, then removed. Findings are compared by file, line and rule.

| File | oxlint 1.96.0 | `bun lint` (Bun 1.5.0) |
|---|---|---|
| Production | 89 | 90 |
| `.test.ts` | 59 | 60 |

No oxlint finding is missing from `bun lint`, over 61 distinct rules. The one extra finding per file is `promise/no-multiple-resolved` on a second `resolve()` call.
