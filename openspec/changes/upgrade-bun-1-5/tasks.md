## 1. Stable baseline

Blocked by: none

- [x] 1.1 Record the "before" numbers on Bun 1.4.5 in `measurements.md`: `task lint` cold and with a one-file edit, `task test`, test counts; repair `scripts/measure-binary.ts` (it calls a root `build` script that no longer exists), add memory use, and record size, start and memory of the binary; note the machine load
- [x] 1.2 Extend guard R7 in `tests/repo/determinism-scan.ts` with failing cases in `tests/repo/test-determinism.test.ts`: a spawned `task` that builds the web app needs the prepared-build check (spec `test-determinism` / *Test determinism guards*)
- [x] 1.3 Add `requirePreparedWebBuild()` to `tests/support/web-binary.ts`, test it on a temporary Taskfile project, and call it in `tests/repo/hook-env.test.ts` before the nested `task test:unit`
- [x] 1.4 Make `tests/web/telemetry/bundle.test.ts` report directory-read errors and read only directories a compiled build creates
- [x] 1.5 Verify: with a stale build the hook environment test fails fast and leaves `.svelte-kit/output` untouched; `task check` is green

## 2. Bun 1.5.0

Blocked by: 1

- [x] 2.1 Raise the version tests in `tests/repo/workspace.test.ts` to 1.5; watch them fail
- [x] 2.2 Set `packageManager`, `engines.bun`, `@types/bun` and `bun-types` to 1.5.0 and update `bun.lock`
- [x] 2.3 Add `playwright.config.ts` to the root `tsconfig.json` and the `lint:types:root` sources; fix the findings of the new `bun check` in the `contracts` port tests and the unnecessary assertion in `packages/units/src/domain/evidence.test.ts`
- [x] 2.4 Search the repository for code hit by the Bun 1.5 breaking changes (un-awaited async assertions, module mocks, `Bun.serve` development mode) and fix what applies
- [x] 2.5 Verify: `task check` and three `task test:unit` runs in a row are green with the test count of 1.1 plus the tests added since

## 3. adapter-bun on upstream 1.0.4

Blocked by: 2

- [x] 3.1 Check the integrity of the 1.0.4 tarball and merge it into the fork with a three-way merge from the extracted tarballs
- [x] 3.2 Drop the child-process build and `compile.js`; move to SvelteKit 3.6.0 and `@sveltejs/adapter-server` 0.2.1; update the hashes and the manifest test
- [x] 3.3 Replace the fresh-process test in `packages/adapter-bun/test/compile.test.ts` with the freshly-written-file regression test (spec `adapter-bun-fork` / *Single executable with embedded assets*); show it failing on Bun 1.4.5; add a test of `src/entry.js` (spec *Application-owned entry* / *Entry receives handler and routes*)
- [x] 3.4 Update the fork's README and its test: version, integrity, changed files, minimum Bun, rebase steps without a baseline commit
- [x] 3.5 Verify: the README's diff recipe lists only the documented files; `task check` is green

## 4. Web type check on TypeScript 7.1

Blocked by: 3

- [x] 4.1 Accept exact npm aliases and refuse ranged ones in `tests/repo/versions.test.ts`
- [x] 4.2 Add failing repository tests: the web check names TypeScript 7.1 and reports a type error, a Svelte warning, an unchecked index and a missing component through the real check config; no type check command is incremental; `lint:types:web` lists the new config in `sources`
- [x] 4.3 Add `@typescript/native`, `@sveltejs/ts-content-mapper` and `svelte-check` 4.8.2, `apps/web/tsconfig.check.json` and `apps/web/src/svelte-shim.d.ts`; switch the `typecheck` script; add the internal `web:sync` task before `lint:ts` and `lint:types:web`
- [x] 4.4 Verify: diagnostics equal those of TypeScript 6 on the broken component; `task lint:ts` reports nothing right after a clean install and again after a forced `task lint:types`; `task check` is green

## 5. bun lint and bun fmt

Blocked by: 4

- [x] 5.1 Move `tests/repo/lint-rules.test.ts` to `bun lint`; add the failing check that every configured rule runs, one that the oxc packages are not dependencies, one that a lint error in a `.svelte` script is reported, and one that `bun fmt` honours the ignore scope
- [x] 5.2 Switch `lint:ts`, `lint:format` and `fmt:ts` in `Taskfile.yml`; remove `oxlint`, `oxlint-tsgolint` and `oxfmt`; make `deps:node` test for another installed tool; reformat the files that differ
- [x] 5.3 Compare findings of `bun lint` and the removed oxlint 1.96 on a file of deliberate violations and record the result in `measurements.md`
- [x] 5.4 Update `AGENTS.md`, the comments in `scripts/lint/livespec-plugin.ts` and `packages/adapter-bun/README.md`
- [x] 5.5 Verify: a commit with a lint error is refused and an unformatted file is fixed by the hook; `task check` is green

## 6. Ahead-of-time binary

Blocked by: 5

- [x] 6.1 Add failing tests: the web build configuration compiles ahead of time and does not load `.env`; the executable ignores a `.env` in its working directory
- [x] 6.2 Set `buildOptions: { compile: { aot: true, autoloadDotenv: false, autoloadBunfig: false }, sourcemap: "linked" }` in `apps/web/vite.config.ts` and note the `.env` change in `AGENTS.md`; replace the outdated 403 note in its telemetry section with the steps for the binary
- [x] 6.3 Run `task e2e:playwright` and `task e2e:journeys:replay` against the new binary and Bun
- [x] 6.4 Run the Rustrak telemetry smoke check on the binary built before and after 6.2 and compare the events
- [x] 6.5 Record the "after" numbers in `measurements.md`; `task check` and three `task test:unit` runs in a row are green. If 6.3 or 6.4 fails because of ahead-of-time compilation, use `{ compile: { autoloadDotenv: false }, bytecode: true }`, drop only the ahead-of-time wording and scenario from the delta, and record why
- [x] 6.6 Change 1.0.3 to 1.0.4 in the Purpose line of `openspec/specs/adapter-bun-fork/spec.md`, which a delta cannot edit
