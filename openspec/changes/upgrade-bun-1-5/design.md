## Context

`brainstorm.md` holds the agreed scope, the trial results and the condition attached to each replacement. This document records how each part is built and what further trials on 2026-12-22 showed. Those trials also answered the brainstorm's open questions, except the telemetry one.

| Open question | Answer |
|---|---|
| Unstable `bundle.test.ts` | `tests/repo/hook-env.test.ts` runs `task test:unit`, which depends on `build:web`. With no current checksum in `.task/`, that nested task rebuilds the web app while parallel workers read `apps/web/.svelte-kit/output`. Watching the directory showed it disappear and return with the checksum missing, and stay untouched with it current. It is not specific to Bun 1.5 |
| 11 findings on `.svelte` imports | `svelte-check --tsgo` rewrites the installed `svelte/types/index.d.ts` and blanks its `declare module '*.svelte'`. Lint then sees those imports as untyped |
| 29 findings only oxlint 1.99 reports | 13 `consistent-return` and 16 `strict-boolean-expressions`. The `oxlint-tsgolint` 7.1.2000 release notes list changes to exactly these rules (implicit returns, branded primitives). The versions pinned today do not report them |

## Goals / Non-Goals

**Goals:** as in `brainstorm.md`.

**Non-Goals:** as in `brainstorm.md`, plus moving SvelteKit itself to TypeScript 7.1 and renaming the `.oxlintrc.json` and `.oxfmtrc.json` files.

## Decisions

1. **Fix the unstable test first, on the current Bun.** Later tasks rely on green runs as evidence.
   - `hook-env.test.ts` checks `task --status build:web` before its nested run and fails with "run `task build:web` first" when the build is stale. This matches `copyPreparedServer`.
   - `bundle.test.ts` stops turning directory-read errors into an empty list, and stops listing `apps/web/build/client`, which a compiled build never creates.
   - Guard R7 also refuses a spawn of a task that builds the web app, unless the file calls the new check.
   - Rejected: a retry, or moving the test out of the parallel run. Both keep the hidden rebuild.

2. **TypeScript 7.1 is installed as `@typescript/native`; `typescript` stays 6.0.3.** With 7.1 as `typescript`, the SvelteKit 3.6 build fails under Bun in TypeScript's `SyncRpcChannel` (`stdout._handle.fd`). The exact-version rule must therefore accept `npm:<name>@<exact version>`.

3. **The web check gets its own `apps/web/tsconfig.check.json`.** It extends `tsconfig.json` and adds the content mapper. Putting the mapper in `tsconfig.json` makes both linters fail, because it needs `--runExternalCode`.

4. **`apps/web/src/svelte-shim.d.ts` declares `*.svelte` for lint.** It repeats Svelte's own declaration, so lint gives the same result whether or not `svelte-check` has rewritten the installed file. `tsconfig.check.json` excludes it, so an import of a missing component is still an error. In the trial, lint had 0 such findings in both states, and a missing component was reported.
   - The rewrite is atomic and replaces the file, so Bun's install cache is not changed.
   - Rejected: `bun check --runExternalCode` for types plus `svelte-check` for Svelte and CSS diagnostics. The second command alone took 12 s.

5. **No incremental type check for the web app either.** The reason given in `brainstorm.md` for `bun check -i` applies equally to `svelte-check --incremental`.

6. **`bun lint` and `bun fmt` read the existing config files.** Rule names, `oxlint-disable` comments, `lint/exceptions.json` and the plugin stay as they are. `--no-script` is always passed so that a package script cannot replace the tool.
   - A repository test runs `bun lint --doctor --type-aware` and fails if any configured rule does not run. Without it, a rule Bun does not know could drop out unnoticed.
   - The 29 extra findings are not adopted. No rule in today's gate is lost, and the code they point at is existing style. Revisit when `bun lint` reports them.

7. **The adapter is rebased, then the workaround is dropped.** Upstream 1.0.4 changes only `index.js` and `package.json`. The one conflict is the options block: keep upstream's form, which resolves `out` against the Vite root, and add `entry`.
   - `Bun.build` runs in the build process again, exactly as upstream, and `compile.js` is deleted.
   - The regression test starts a small build and a large one, waits for the small one, then runs the adapter. With in-process builds it failed 5 of 5 times on Bun 1.4.5 and passed 5 of 5 on 1.5.0.
   - The fork needs SvelteKit 3.6.0, because `builder.root` is undefined before it.

8. **Ahead-of-time compilation is set in `buildOptions`:** `{ compile: { aot: true, autoloadDotenv: false, autoloadBunfig: false }, sourcemap: "none" }`. `bytecode` is dropped: Bun refuses it together with `aot`.
   - `autoloadDotenv: false` is written out. An ahead-of-time build already skips `.env` by default, but a JIT build does not, and the behaviour should not flip if `aot` is ever turned off. The current JIT binary loads `.env` from its working directory. `livespec` is started inside other people's repositories, whose `.env` should not configure the daemon, and `app-config` lists arguments, environment, `config.toml` and defaults as the only sources.
   - `autoloadBunfig: false` is written out for the same reason: a JIT build loads the working directory's `bunfig.toml`, `preload` included.
   - `sourcemap: "none"` replaces the adapter's default `external`, with which reported errors lose file and function names. Keeping them costs 12 MB (95 MB to 108 MB), with `none` and `linked` alike; `none` is used because no map file is produced either way; the binary (108 MB) is still 24 % smaller than on Bun 1.4.5 (142 MB) and 44 % smaller than a JIT build on 1.5.0 (192 MB). `tests/web/executable.test.ts` checks that the stack names the server chunk `telemetry.remote.js`, named after the source module.
   - Rejected: `minify`. It saves 0.9 MB and no measurable start time or memory, and turns function names in reported stacks into `Jxmw`.
   - Rejected: `autoloadDotenv: true` to keep today's behaviour. It would preserve an unspecified configuration source.

9. **`scripts/measure-binary.ts` is repaired and extended.** It calls a root `build` script that no longer exists. It will call `task build:web` and also report memory use.

10. **Measurements live in `measurements.md` in this change directory**, before and after, with the machine load noted.

11. **Lint covers `.svelte` script blocks, as it does today.** Both linters reported the same two deliberate errors in a component's script. The non-goal in `brainstorm.md` means that this coverage is not extended to markup or formatting.

12. **SvelteKit's generated types get their own internal task, `web:sync`.** On a clean clone, type-aware lint fails today because `apps/web/tsconfig.json` extends `$app/tsconfig`, which only `svelte-kit sync` or a build creates. In `task lint` this is a race with the web type check.
    - `lint:ts` and `lint:types:web` depend on `web:sync`, which runs once per invocation and is skipped while its sources (`src`, `static`, the root `*.ts` files and `package.json` of `apps/web`, and `bun.lock`) are unchanged and both status files exist: `node_modules/$app/tsconfig.json` and `.svelte-kit/types/route_meta_data.json`. The `typecheck` script no longer syncs. `svelte-check` still refreshes `.svelte-kit/types/route_meta_data.json` itself; nothing else reads that file during a run.

13. **The adapter is merged from extracted tarballs, without a baseline commit.** A commit with the pristine files would not type-check, because `apps/web` uses the fork's `Entry` type, so the pre-commit hook refuses it. The README's rebase steps change accordingly.

## Risks / Trade-offs

- [OpenTelemetry auto-instrumentation does not work ahead of time] → livespec instruments itself, and the 9 tests in `tests/web/telemetry` passed on both binaries in the trial. The Rustrak check then compares error, server transaction, page load and log line on both binaries: open the page in a browser and send the `raiseTestError` POST with `fetch` from that page's console, so that the browser SDK attaches the page's trace. The dev-server steps in `AGENTS.md` do not cover the binary; their 403 note is out of date because #77 is closed. If an item is missing, only `aot` is turned off (`bytecode` returns) and the ahead-of-time wording and its scenario are dropped from the delta. `autoloadDotenv: false` stays
- [Someone relies on `.env` beside the binary] → Named in the proposal and in `AGENTS.md`; `config.toml` and real environment variables still work.
- [`svelte-check` support for TypeScript 7 is experimental] → A repository test keeps the error, warning and missing-component cases; `typescript@6.0.3` stays installed, so returning is a one-line change.
- [`svelte-check` rewrites a file in `node_modules` while lint reads it] → The replacement is atomic, and Decision 4 makes both versions equivalent for lint.
- [`bun lint` is new] → The rule check in Decision 6, the existing fixture tests and exact version pins.
- [Playwright and journeys need Chrome for Testing 159.0.8154.59 locally] → The version and download steps are in `.github/actions/chrome-headless-shell`.

**Rollback:** each task is its own commit. The ahead-of-time binary, the linter and formatter, and the web type check can each be reverted alone.
