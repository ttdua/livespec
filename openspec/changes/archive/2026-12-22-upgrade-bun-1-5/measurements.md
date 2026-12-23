# Measurements

Machine: macOS (Darwin 24.6.0), 10 cores, heavily loaded by unrelated processes. Times are wall clock (`/usr/bin/time -p`, `real`); load is `uptime`'s 1, 5 and 15 minute averages before → after each run.

`Before`: Bun 1.4.5, commit `b58574b5`, 2026-12-22, with only `scripts/measure-binary.ts` changed.

| Measurement | Before | Load (Before) | After | Load (After) |
|---|---|---|---|---|
| `task lint`, `.task` removed | 19.7 s | 87.5 103.3 90.5 → 80.7 100.7 89.8 | 8.7 s | 149.4 74.6 46.6 → 144.3 75.9 47.4 |
| `task lint` after editing one `packages/*/src` file | 29.7 s | 80.7 100.7 89.8 → 82.4 99.1 89.6 | 9.4 s | 144.3 75.9 47.4 → 145.9 78.5 48.7 |
| `task test` (includes a web build) | 199.3 s | 82.4 99.1 89.6 → 122.7 111.4 96.6 | 210.5 s | 145.9 78.5 48.7 → 62.5 81.6 57.5 |
| Unit tests | 8046 in 848 files (8042 pass, 4 skip, 0 fail) | same run | 8067 in 851 files (8063 pass, 4 skip, 0 fail) | same run |
| Binary size (`sizeBytes`) | 142163586 | 155.3 127.8 90.5 → 111.6 120.2 89.3 | 107578978 (old binary, same state: 192186450) | 149.4 74.6 46.6 |
| Start to first healthy response (`startMs`, median of 5) | 125 ms | same run | 76 ms (old: 182 ms) | same run |
| Memory after 200 requests (`rssBytes`, median of 5) | 145227776 | same run | 91684864 (old: 140115968) | same run |

The first three rows ran one after another in that order; the load varies enough that single timings are only indicative. The binary rows come from `bun scripts/measure-binary.ts`; the edit for the second row appends a comment to `packages/sample/src/index.ts`.

`After`: Bun 1.5.0, Task 6, the same day. `Binary` rows: the old binary is the Bun 1.5.0 JIT build with `bytecode` at `7c64af38`, the new one is ahead of time; both were measured back to back with the measuring code of `scripts/measure-binary.ts` without its build step. The `old` values in the `After` column are that Bun 1.5.0 JIT build; the `Before` column is Bun 1.4.5. The load after these binary runs was not recorded. An earlier pair under load 135 gave 272 ms and 139345920 for the old binary, 111 ms and 92487680 for the new one.

## Ahead-of-time binary

2026-12-22. With the adapter's default `sourcemap: "external"`, every stack frame of the ahead-of-time binary was `./compiled.js <anonymous>`; a minimal `Bun.build` on 1.5.0 reproduced it, and `linked`, `inline` or no source map kept the positions. The size is 95128930 with `external` and 107578978 with `linked`.

Options compared after apply, on a copy of `c8daf06e` (load 8 to 13, two rounds of 9 starts, medians). The web build now sets `sourcemap: "none"`.

| `buildOptions` | Size | Start | Memory | Stack of a reported error |
|---|---|---|---|---|
| `aot`, `linked` | 107.6 MB | 114 / 87 ms | 87 / 87 MB | function, chunk, line |
| `aot`, `none` | 107.6 MB | 91 / 79 ms | 88 / 87 MB | the same |
| `aot`, `none`, `minify` | 106.7 MB | 72 / 71 ms | 88 / 87 MB | function names replaced (`Jxmw`) |
| `aot`, `bytecode` | refused by Bun | | | |
| JIT, `none`, `minify`, `bytecode` | 175.0 MB | 124 / 104 ms | 134 / 132 MB | `/$bunfs/root/server` only |

Rustrak, `raiseTestError` sent from the page:

| Item | Old binary (JIT) | New binary (ahead of time) |
|---|---|---|
| Error event, stack names the server chunk `telemetry.remote.js` (not the `.ts` source) | yes | yes |
| `http.server` transaction of the POST | yes | yes |
| Page load sharing the error's trace id | yes | yes |
| `unexpected server error` log line, same trace id | yes | yes |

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
