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
