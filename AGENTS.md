# AGENTS.md

Guide for coding agents and contributors working in the livespec monorepo (a Bun workspace for the livespec workbench).

## Commands

Commands are go-task tasks in `Taskfile.yml` (run `task` to list them). Install once: `bun install` (use `bun install --frozen-lockfile` in CI), then `brew install go-task lefthook` and `task setup` (installs the git hooks). On macOS also `brew install nono`: `task test:os`, which the pre-push hook runs, needs `nono` 0.84 on `PATH` (check `nono --version`; the session-pool README names the release archive).

- `task check`: the full gate, stops at the first failing step:
  1. `task lint` (runs `task lint:types`: `bun check` for the root project, `scripts/design` and pi-acp, plus `svelte-check` for `apps/web`; `task lint:ts`: `bun lint --type-aware --deny-warnings`; `task lint:format`: `bun fmt --check`; `task lint:rust`; `task lint:go`; `task lint:exceptions`: the exception check, `bun scripts/lint/check-exceptions.ts`)
  2. `task test` (runs `task test:unit`: `bun test --parallel` on half the cores, `LIVESPEC_TEST_WORKERS=<n>` overrides; `task test:rust`; `task test:go`)
  3. `task build:web`: web app build

  `task lint` skips a type check or language lint whose input is the same as at its last successful run; `lint:format` and `lint:exceptions` always run. After a Rust or Go upgrade, run `task --force lint:rust` or `task --force lint:go`. A file that Rust embeds from outside `crates/` goes into the `sources` of `lint:rust`.

- `task fmt`: write formatting (`bun fmt`, `cargo fmt`, `gofmt`)
- `task dev:web`: start the web app dev server
- `task e2e`: replay both browser test groups, technical checks first. e2e Army is the only browser test runner
- `task e2e:journeys:record -- --workers 1`: run the user journeys (e2e Army) and record missing cache entries; record with `--workers 1` because journeys share the dev fixture store
- `task e2e:journeys:replay`: replay the committed journey cache strictly (`CI=1`); needs no model
- `task e2e:technical:record -- --workers 1`: build the web app, run the technical checks and record missing cache entries
- `task e2e:technical:replay`: build the web app and replay the technical checks strictly; needs no model
- Both groups: `CHROME_HEADLESS_SHELL_PATH` points at the Chrome for Testing `chrome-headless-shell` 159.0.8154.59 binary. Each run starts its own dev server on a free port, with the cache keyed by the pinned identity in `e2e/app.ts`, so both groups and parallel worktrees need no setup; app data and temporary files stay in `.e2e/run/<group>/`. To record, export `E2E_MODEL_BASE_URL`, `E2E_MODEL_ID` and `E2E_MODEL_API_KEY` in the shell (no `.env`)
- `task test:os`: the OS-specific tests of the current OS (today `task test:macos`, the real-sandbox suite `tests/os/sandbox.os.ts`; `bun test` does not discover `*.os.ts`). On macOS it needs `nono` 0.84 on `PATH`. The session-pool README has the command that runs the suite on Linux
- `task test:smoke`: real-agent ACP smoke tests (`packages/session-pool/README.md`); set `SMOKE_<AGENT>_COMMAND` and `SMOKE_<AGENT>_MODEL` for `PI`, `PIG`, `OPENCODE` or `CLAUDE`, unset ones are skipped

Git hooks (`lefthook.yml`, installed by `task setup`): pre-commit runs `task fmt` (restaging the whole files it fixed) then `task lint`; pre-push runs `task test` and `task test:os`. The pull request workflow (`.github/workflows/ci.yml`) runs only the macOS tests: `changes` (`task ci:macos-paths`), `test-macos` when a covered path changed, and `ci-ok`. Fmt, lint, unit tests and build are not rerun remotely, so a bypassed hook goes unchecked until `e2e` (technical checks and journeys) runs after merge to `main`.

When GitHub gives `test-macos` no runner (quota or capacity: the job ends with 0 steps and "not acquired by Runner"), `task test:os` on a Mac replaces it. Run it on the PR's head commit with a clean tree, comment the commit and the result on the PR, and go on without waiting for `ci-ok`. A `test-macos` job that started and failed is a real failure and is never replaced.

## Layout

- `apps/web`: SvelteKit 3 web app (`@livespec/web`)
- `packages/*`: shared packages (`@livespec/<name>`); `src/` is production only, tests, fakes and contract suites live in `packages/<name>/tests/`, mirroring `src/`
- `tests/repo`: repository invariant tests (manifests, CI, license, conventions)
- `tests/os`: tests that need the real operating system (`*.os.ts`), run by `task test:os`
- `tests/journeys`: user journeys (`*.journey.ts`, e2e Army); `e2e/`: e2e Army support files
- `.e2e/cache/`: recorded cache of both browser test groups, committed; the rest of `.e2e/` is ignored output
- `tests/e2e`: technical checks (`*.check.ts`, e2e Army), not journeys
- `scripts/design`: design helper scripts, type-checked by their own tsconfig
- `scripts/lint`: lint JS plugin with `bun:test` rules `bun lint` lacks, plus the repository's own rules such as `livespec/no-test-code-in-src`, and the exception checker (`check-exceptions.ts`, `exceptions/`)
- `lint`: the registry of approved exceptions (`exceptions.json`) and the strict level of the checks (`strict-level.json`)

## Adding a package

1. Copy `packages/sample` to `packages/<name>`.
2. Rename it to `@livespec/<name>` in `package.json`.
3. Run `bun install`.
4. Add dependencies with `bun add -E <pkg>` (exact versions).

## Conventions

- Bun only: use `bun`/`bunx`; no npm, pnpm or yarn; the only lockfile is `bun.lock`.
- English for code, docs, comments and commits.
- Follow the `coding-standards` skill; use `ddd-standards` for business logic and `svelte-coding-standards` for Svelte code.
- TDD: write the failing test first.
- Test location: never put test code under `packages/*/src` or `apps/*/src`; the lint rule `livespec/no-test-code-in-src` stops the commit. Tests of `apps/web` live in `tests/web/`. The fork keeps `packages/adapter-bun/test/`.
- Flaky tests: an issue names its class (time, readiness or shared resource) and the fix names the guard in `tests/repo/test-determinism.test.ts` that stops the class, or adds one; no retries or timeout raises as a fix.
- Issues: one issue is one business rule, solved by one change. Before opening one, search the open issues; a case of the same rule goes into that issue. Open a new one only for a defect that was reproduced and fits no open issue, or for a security or data-loss risk. A smaller finding is fixed in the change that found it or dropped with the reason in its review record. Title is `<change-name>: <summary>`.
- Issue tracking: every change issue has the label `livespec:change`, one `module:*` label, its milestone (`M1` to `M5`), its module issue as parent, and native "blocked by" links. Milestones run in order: the next one starts when the acceptance in the description of the current one is met with the real app. New work joins the current milestone only when it blocks that acceptance or is a security or data-loss risk. Ideas without a milestone are lines in the `backlog` issue. The `wave:*` labels are history.
- User journeys: a change with user-facing scenarios adds one journey per scenario and commits the recorded cache `.e2e/cache/` in the same PR. Title is `<Requirement> / <Scenario>`; actions go through `agent.act`, checks through `expect`; seed data only through `tests/journeys/support/seed.ts`. See the `e2e-army-testing` and `e2e-army-browser` skills.
- Technical checks: one file per area, `tests/e2e/<name>.check.ts`. Open pages with `openPage` (`e2e/pending.ts`) or the other helpers in `tests/e2e/support`; every user action is an `agent.act` followed by an `expect`, never `agent.assert`, `waitFor` or `extract`; a native call needs an entry in `tests/repo/native-actions.json`. Record one file with `task e2e:technical:record -- tests/e2e/<name>.check.ts`, run `bun fmt --no-script .e2e/cache` and commit the recording in the same PR.
- Component scripts: a `.svelte` script may not drop the result of a call (`livespec/no-dropped-call-in-component`), because lint cannot see there whether it is a promise. Await it, or move the logic to a `use-*.svelte.ts` hook.
- Agent first: journeys and technical checks perform every user action with `agent.act`. A native action needs a reviewed entry in `tests/repo/native-actions.json` (`file`, `line`, `count`, `test`, `kind`, `reason`): only when the step cannot be replayed (a recording attempt shows it) or no user goal can express it; speed or cost is no reason. Journeys open a page with `openPage`.
- Routes: pages with different functions have their own path under a shared layout with a navigation; the query string is only for filters and views of the same data, and `?d=` for the dialog stack.
- GET requests never have side effects; mutations go through SvelteKit `command`/`form` (POST).
- Pin exact versions; no ranges.
- `bun lint` reads `.oxlintrc.json` and `bun fmt` reads `[fmt]` in `bunfig.toml`; always pass `--no-script`. Exclusions live only in these two root files and need an approved entry; `packages/adapter-bun` is exempt from both checks. Editors show no inline lint findings yet, so run `task lint:ts`.
- Lint is strict for production code and relaxed for test code; test code is selected by folder (`testFiles` in `.oxlintrc.json`), never by file name. `scripts/**` and `packages/*/scripts/**` are production code.
- Exceptions: every suppression directive in production code (`oxlint-disable-next-line`, `oxlint-disable-line`, `eslint-disable-next-line`, `eslint-disable-line`, each with rule names, `@ts-expect-error`, `@ts-ignore`, `nolint`, Rust `#[expect]` and `#[rustfmt::skip]`) and every loosened setting (lint, format, type check or Clippy) needs an owner-approved entry in `lint/exceptions.json` (`kind`, `file`, `content`, `reason`, `approvedBy`). Fix the code first; if that is impossible, an agent proposes an entry and waits for the owner's approval. `task lint:exceptions` also fails on an entry that matches nothing.
- Strict level: `lint/strict-level.json` records the minimum the configuration must meet; a new lint rule goes into both `.oxlintrc.json` and that file.
- Never approvable: a directive with no fixed end or no named rule (`oxlint-disable`, `eslint-disable`, `@ts-nocheck`, `svelte-ignore`, `prettier-ignore`, `-line` forms and `nolint` without a rule), a directive whose comment spans several lines (`-line`, `-next-line` and `nolint`), a directive whose covered line does not hold the whole statement, a directive about later code whose comment does not stand alone on its line, a `nolint` after code that is not a `//` comment, Rust `#[allow]`, inner attributes and any attribute whose item brings in another file (`mod x;` or `include!`), any Rust `include!`, a `path` to anything but a production `.rs` file, a `tsconfig*.json` or `jsconfig*.json` that the strict level does not name, a component script block with a `type` attribute or another `lang` than `ts`, a `package.yaml`, a second lint or format configuration (names in any letter case), a `[lint]` section in `bunfig.toml`, a `prettier` key in a `package.json`, a tracked file that git ignores, a file name with `.min.`, `-min.` or `_min.`, a file extension not in lower case, and a Svelte warning filter.
- Rust: `task lint:rust` refuses `unwrap` and `expect` in production code (`crates/*/src/` and `build.rs`), and no entry lifts that. `task lint:exceptions` reports lint attributes (`#[allow]`, `#[expect]`, `rustfmt::skip`, also through `cfg_attr`) there. Items under `#[cfg(test)]` and `crates/*/tests/` are free.
- Use `#lib` imports instead of `$lib` in `apps/web`.
- License: PolyForm Strict 1.0.0 (`LICENSE.md`); every `package.json` uses `"license": "SEE LICENSE IN LICENSE.md"`.

## Releasing pi-acp

1. Bump the `pi-acp` crate version in the PR and merge it to `main`.
2. After a green `e2e-ok` on that `main` commit, push tag `pi-acp-vX.Y.Z` (or `pi-acp-vX.Y.Z-rc.N` for a pre-release). The release preflight rejects tags off `main` or with a mismatched crate version.
3. Recovery after a failed run: delete the stray draft release, then re-run all jobs. The publish step refuses to run when a release or draft for the tag already exists.

## Telemetry smoke check (Rustrak)

Telemetry is off unless `LIVESPEC_TELEMETRY_DSN` is set. To check the whole path against the local Rustrak (`http://127.0.0.1:18080`, container `vr-rustrak`):

1. In Rustrak, create a project and copy its DSN. Never commit it.
2. Build and start the binary (it loads no `.env` file): `task build:web`, then `LIVESPEC_DATA_DIR=<temp dir> LIVESPEC_TELEMETRY_DSN=<dsn> apps/web/build/server --port <free port>` (the default 4317 may be in use).
3. Open the page so the browser SDK sends a pageload transaction, then run in the page's console `fetch("/_app/remote/<hash>/raiseTestError", { method: "POST", headers: { "content-type": "application/json" }, body: '{"payload":""}' })`, where `<hash>` is `kitHash("src/routes/telemetry.remote.ts")` from `apps/web/remote-files-plugin.ts`. The SDK adds the page's trace to the request.
4. In Rustrak, expect: the error event whose stack names the server chunk `telemetry.remote.js` (named after the source module `telemetry.remote.ts`, not `compiled.js`), an `http.server` transaction, a browser pageload transaction sharing the error's trace id, and the `unexpected server error` log line with the same trace id.

The shared DSN reaches pi-acp once the session pool spawns it with `piAcpEnv(...)` and puts `propagator.inject()` into `session/prompt` `_meta`; until then pi-acp telemetry is verified by `cargo test -p pi-acp` (fake ingest).
