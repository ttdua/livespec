# adapter-bun-fork Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/adapter-bun-fork/spec.md` and `design.md`.

**Goal:** Vendor `@sveltejs/adapter-bun` 1.0.3 as `@livespec/adapter-bun`, add an application-owned `entry`, drop the `envPrefix` rejection, and build `apps/web` into one executable served by its own entry.

**Architecture:**
- The pristine upstream files are committed first, and the fork patches follow as reviewable commits.
- The `entry` option swaps the bundled runtime input from `src/index.js` (upstream start-up) to `src/entry.js`.
- `src/entry.js` imports the app module through a virtual id that a pre-enforced Vite plugin resolves.
- `apps/web/src/main.ts` owns `Bun.serve`.

**Tech Stack:** Bun 1.4.5 (`Bun.serve`, `Bun.build` compile, `bun:test`), SvelteKit 3.5.0, Vite 8.4.1, `@sveltejs/adapter-server` 0.2.0.

**Upstream source:** `https://registry.npmjs.org/@sveltejs/adapter-bun/-/adapter-bun-1.0.3.tgz`. Its integrity is `sha512-jnrqedr/fC/iO1O0fxZ1s5akbHO1Vv88kiFqam0sZwu+LQjAVSF+q509SpLADyr4SEegi7D2/bEvfJeinlLFSg==`. Extract it into a fresh empty temp dir and copy files from there.

## Global Constraints

- Bun only (`bun`, `bunx`); exact dependency versions; every `package.json` declares `"license": "SEE LICENSE IN LICENSE.md"`.
- SvelteKit and Svelte options live only in `apps/web/vite.config.ts`; no `svelte.config.*`.
- `bun run check` (typecheck → lint → format:check → test → build) must pass at the end of every task.
- Code, comments, docs and commits are in English. Vendored files keep the upstream style (tabs, single quotes).
- Environment prefix: `LIVESPEC_`. Placeholder health route: `GET /_livespec/health` → `200 ok`. Listen line: `Listening on <server.url>`.

## Review Focus

1. **Embedded asset with no files on disk.** The e2e test runs the binary from a temp dir that holds only `server`. It asserts that a `/_app/immutable/` asset returns 200 (Task 4).
2. **Entry module importing app code.** The entry is bundled with the app, so it can import `#lib`. `main.ts` imports `parsePort` from `#lib/server/port.ts`, so the e2e build exercises this path.
3. **Port already in use.** `Bun.serve` throws, and the binary must exit non-zero rather than hang. Task 4 asserts a non-zero exit when `LIVESPEC_PORT` is occupied.
4. **Double signal during shutdown.** A second SIGINT while stopping must not leave the process hanging. `createShutdown` in `#lib/server/shutdown.ts` is unit-tested with a fake server and a fake `exit`: the second call exits with code 1.
5. **`entry` with a non-relative or absolute path.** `entry` is resolved with `path.resolve(root, entry)`, so absolute paths keep working. Task 2 covers this in an `entry plugin` test.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `AdapterOptions.entry` | new | `entry?: string`. A path to a module resolved against the Vite `root` (absolute paths are kept). When set, the adapter does not call `Bun.serve`. | yes |
| `EntryContext` | new | `interface EntryContext { handler: (request: Request, server: import('bun').Server<undefined>) => Promise<Response>; routes: import('bun').Serve.Routes<undefined, string> }`, exported from `@livespec/adapter-bun` (`index.d.ts`) | yes |
| `Entry` | new | `type Entry = (context: EntryContext) => void \| Promise<void>`; the required default export of the `entry` module | yes |
| `virtual:adapter-bun/entry` | new | A virtual module id imported by `src/entry.js` and resolved by the `adapter-bun-entry` Vite plugin to the absolute entry path | no |
| `adapter-bun-entry` Vite plugin | new | `{ name: 'adapter-bun-entry', enforce: 'pre', configResolved(config), resolveId(id) }`. `configResolved` throws `Error("adapter-bun: entry module not found: <abs path>")` when the file does not exist. | no |
| `src/env.js` start-up behaviour | modified | No longer throws on unknown `${envPrefix}*` variables; the `env`/`*_env` parsers are unchanged | yes |
| `@livespec/adapter-bun` manifest | new | `name: "@livespec/adapter-bun"`, `private: true`, `license: "SEE LICENSE IN LICENSE.md"`, `type: "module"`, upstream `exports`/`types`/`files`, `dependencies: { "@sveltejs/adapter-server": "0.2.0", "bun-types": "1.4.5" }`, `peerDependencies: { "@sveltejs/kit": "3.5.0" }` | no |
| `LIVESPEC_PORT` | new | Env var read by `apps/web/src/main.ts` through `parsePort`: an integer 0–65535; unset or empty → `0` (OS-assigned); anything else → start-up throws `Invalid LIVESPEC_PORT: "<value>"` | yes |
| `parsePort` | new | `parsePort(value: string \| undefined): number` in `apps/web/src/lib/server/port.ts` | no |
| `createShutdown` | new | `createShutdown(server: { stop(): Promise<void> }, exit: (code: number) => void): (reason: "SIGINT" \| "SIGTERM") => Promise<void>` in `apps/web/src/lib/server/shutdown.ts`. The first call stops the server, emits `sveltekit:shutdown` via `(process as NodeJS.EventEmitter).emit` and calls `exit(0)`; a call while stopping calls `exit(1)`. | no |
| `GET /_livespec/health` | new | `200`, `content-type: text/plain`, body `ok` (placeholder; `app-daemon` may replace it) | no |
| `apps/web` `build` script | modified | `bun --bun vite build`, which writes the executable `apps/web/build/server`; `@livespec/adapter-bun` is a `devDependencies` entry `workspace:*` | no |
| Root `.oxfmtrc.json` | unchanged | Upstream style comes from the nested `packages/adapter-bun/.oxfmtrc.json`; checked before planning: oxfmt 0.81 applies it to the vendored JS | no |

---

## Task 1: Vendor pristine upstream 1.0.3 — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `packages/adapter-bun/{LICENSE,README.md,index.js,index.d.ts,ambient.d.ts,package.json,.oxfmtrc.json,.oxlintrc.json}`, `packages/adapter-bun/src/{index.js,handler.js,env.js,assets.js}`
- Create: `packages/adapter-bun/test/upstream.test.ts`, `packages/adapter-bun/test/upstream-data.ts` (constants only; not a test file, so importing it does not re-run tests)
- Modify: `tsconfig.json` (`include` adds `"packages/*/test"`), `bun.lock`

**Interfaces:**
- Produces:
  - `UNCHANGED_SHA256`, the hashes of files the fork never edits; asserted against the working tree.
  - `UPSTREAM_ORIGINAL`, the hashes of every vendored source file as published in 1.0.3, used by the README's diff instructions; asserted in Task 1 only.
  - `UPSTREAM_INTEGRITY`, the tarball integrity string.

- [ ] **Step 1: Write the failing test** `packages/adapter-bun/test/upstream.test.ts`. It contains:
  - `test("unchanged upstream files match 1.0.3")`, which hashes each file with `Bun.CryptoHasher("sha256")` and expects:
    - `LICENSE` ac6ecdc526c9e6aec1db76f0e8dfe344d792380e974686476e7c512152ae2636
    - `ambient.d.ts` 9582fd112b1ade6d6412cdddc7e3a49fe4ecab8dab6f09395e6d9ca2de81eee2
    - `src/index.js` 109546a834219603afb12d317925c7753cc89802286024302709c08d9ae1d94e
    - `src/handler.js` f0a9c1b7e1421f8eddba309d5e869ae857ab1f2bed801a04b8237dd589027109
    - `src/assets.js` 42ecc9cc8a6ca1998e28103d429e0de3383fa5ec21dc24d0db40accb7aaebfeb
  - `test("manifest is the livespec fork")`, which expects `name === "@livespec/adapter-bun"`, `license === "SEE LICENSE IN LICENSE.md"`, `dependencies` equal to `{ "@sveltejs/adapter-server": "0.2.0", "bun-types": "1.4.5" }` and `peerDependencies` equal to `{ "@sveltejs/kit": "3.5.0" }`.
  - In `test/upstream-data.ts`, export `UNCHANGED_SHA256` (the five above), `UPSTREAM_ORIGINAL` (sha256 of the published 1.0.3 files: the five above plus `index.js` f2f9d0613feccb38ea16a323bb42e81eaaf498f74950d06914e99958b6851383, `index.d.ts` 88a8825c6c7fbbe8a9e6c3aad637691d155ccdf1e29ab735c4241a4b7c40f39a, `src/env.js` c34acc3e01ceaefb891007c3eca0a27895b36be2bb4ea1721b3619a47d0f594c). Also export `UPSTREAM_INTEGRITY`. In this task only, a temporary `test("baseline is pristine")` asserts all eight. Task 2 deletes that test, because `index.js`, `index.d.ts` and `src/env.js` are the patched files; `UNCHANGED_SHA256` keeps guarding the rest.
- [ ] **Step 2: Add the test dir to the root `tsconfig.json` and run the test.** Run: `bun test packages/adapter-bun`. Expected: FAIL (files missing).
- [ ] **Step 3: Copy upstream.** Download and extract the tarball into an empty temp dir, verify the integrity above, and copy `LICENSE index.js index.d.ts ambient.d.ts src/*.js` unchanged. Write a stub `README.md` (title, upstream version, "see Task 3"); the pristine upstream README is not kept because it fails the repo format check and is rewritten anyway. Write `package.json` per the manifest contract, and write the two lint and format config files:
  - `.oxfmtrc.json`: `{ "useTabs": true, "singleQuote": true, "trailingComma": "none", "printWidth": 100 }`
  - `.oxlintrc.json`: `{ "rules": { "no-unused-vars": ["warn", { "argsIgnorePattern": "^_" }] } }`

  Run `bunx oxfmt packages/adapter-bun/package.json packages/adapter-bun/.oxfmtrc.json packages/adapter-bun/.oxlintrc.json packages/adapter-bun/README.md` so the hand-written files are formatted, then run `bun install`.
- [ ] **Step 4: Verify.** Run `bun test packages/adapter-bun && bun run lint && bun run format:check && bun run typecheck`. Expected: all pass, and nothing under `packages/adapter-bun` is reported. If oxfmt reports a vendored JS file, stop and escalate; do not reformat vendored code.
- [ ] **Step 5: Commit** `chore(adapter-bun): vendor @sveltejs/adapter-bun 1.0.3`. This commit holds only the pristine baseline, config files, test and lockfile.

---

## Task 2: Application entry and env tolerance — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Modify: `packages/adapter-bun/index.js`, `packages/adapter-bun/index.d.ts`, `packages/adapter-bun/src/env.js`
- Create: `packages/adapter-bun/src/entry.js`
- Test: `packages/adapter-bun/test/adapter.test.ts`, `packages/adapter-bun/test/env.test.ts`

**Interfaces:**
- Consumes: the vendored package from Task 1.
- Produces: the contracts `AdapterOptions.entry`, `EntryContext`, `Entry`, `virtual:adapter-bun/entry` and the `adapter-bun-entry` plugin.

- [ ] **Step 1: Write failing tests** in `test/adapter.test.ts`, importing `adapter from "../index.js"`. Helper: `postPlugins(a)` returns `a.vite.plugins.post` flattened.
  - `test("without entry the runtime input is the upstream start-up")`: call `bundleRuntime`'s `config()` hook on the `vite-plugin-sveltekit-adapter-bun` plugin, in a cwd holding a `package.json`. The returned `environments.ssr.build.rolldownOptions.input["adapter-index"]` ends with `/src/index.js`. There is no `adapter-bun-entry` plugin.
  - `test("with entry the runtime input is entry.js")`: with `adapter({ entry: "src/main.ts" })`, the same input ends with `/src/entry.js`, and an `adapter-bun-entry` plugin exists with `enforce === "pre"`.
  - `test("entry plugin resolves the virtual id against the root")`: create a temp root holding `src/main.ts`, call `configResolved({ root })`, and expect `resolveId("virtual:adapter-bun/entry")` to equal `join(root, "src/main.ts")`; any other id returns `undefined`. An absolute `entry` resolves to itself.
  - `test("missing entry fails with the path")`: `configResolved({ root })` without the file throws `/adapter-bun: entry module not found: .*src\/main\.ts/`.
- [ ] **Step 2: Run** `bun test packages/adapter-bun/test/adapter.test.ts`. Expected: FAIL. Type the plugin hooks in the test with a local cast (`as Plugin` from `vite`), because `Adapter['vite']` is a union.
- [ ] **Step 3: Implement.**
  - `index.js`:
    - Read `entry` from the options.
    - Pass `input: { 'adapter-index': entry ? 'entry.js' : 'index.js' }` to `bundleRuntime`.
    - When `entry` is set, also add `entry_plugin(entry)` to `vite.plugins.post`. `entry_plugin` is a module-local function: `configResolved` stores `path.resolve(config.root, entry)` and checks it with `fs.existsSync`, and `resolveId` maps only `virtual:adapter-bun/entry`.
  - `index.d.ts`: add `entry?: string` (with a JSDoc on the contract) to `AdapterOptions`, and export `EntryContext` and `Entry`.
  - `src/entry.js`: copy the Bun ≥ 1.4 guard from `src/index.js`, then `import start from 'virtual:adapter-bun/entry'`, `import { handler } from './handler.js'` and `import { routes } from './assets.js'`, then `await start({ handler, routes });`.

  Keep upstream style, and keep every other line of `index.js` unchanged.
- [ ] **Step 4: Run** `bun test packages/adapter-bun`. Expected: PASS. `upstream.test.ts` still passes, because `src/index.js` is untouched.
- [ ] **Step 5: Write failing tests** in `test/env.test.ts`. Use `mock.module("#@sveltejs/adapter-bun", () => ({ env_prefix: "LIVESPEC_" }))` before a dynamic `import("../src/env.js")`.
  - `test("unknown prefixed variables do not abort")`: set `process.env.LIVESPEC_UNKNOWN_SETTING = "1"`; the import resolves.
  - `test("known variables are still validated")`: with `process.env.LIVESPEC_XFF_DEPTH = "0"`, `number_env("XFF_DEPTH", 1, { min: 1 })` throws `/LIVESPEC_XFF_DEPTH/`. This is the same call `src/handler.js` makes at start-up.

  Restore `process.env` in `afterEach`.
- [ ] **Step 6: Run** `bun test packages/adapter-bun/test/env.test.ts`. Expected: the first test FAILs with "You should change envPrefix".
- [ ] **Step 7: Delete** the `expected` set and the `if (env_prefix) { … }` loop from `src/env.js`, and nothing else. Delete the temporary `baseline is pristine` test.
- [ ] **Step 8: Verify** with `bun test packages/adapter-bun && bun run lint && bun run format:check && bun run typecheck`. Expected: PASS.
- [ ] **Step 9: Commit** in two parts: `feat(adapter-bun): add application-owned entry option`, then `fix(adapter-bun): ignore unknown prefixed environment variables`.

---

## Task 3: Fork documentation — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Easy
**Blocked by:** Task 2

**Files:**
- Modify: `packages/adapter-bun/README.md`
- Test: `packages/adapter-bun/test/readme.test.ts`

- [ ] **Step 1: Write the failing test** `test("readme documents the fork")`. The README contains:
  - `@sveltejs/adapter-bun` 1.0.3, `[MIT](LICENSE)` and `UPSTREAM_INTEGRITY` (imported from `test/upstream-data.ts`);
  - each of `index.js`, `index.d.ts`, `src/entry.js`, `src/env.js`, `package.json`;
  - `entry`;
  - a `## Rebasing onto upstream` heading followed by at least three `^\d+\. ` lines.
- [ ] **Step 2: Run** `bun test packages/adapter-bun/test/readme.test.ts`. Expected: FAIL.
- [ ] **Step 3: Rewrite the README** with these sections:
  - **What this is.** Upstream version and licence.
  - **Usage.** The `vite.config.ts` snippet, plus an entry example that types the default export with `Entry`.
  - **Entry contract.** Called once; the entry owns `Bun.serve`, signals and `sveltekit:shutdown`.
  - **Differences from upstream.** A table of file, change and reason.
  - **Reproducing the diff.** The primary method survives squash merges: download the tarball, check `UPSTREAM_INTEGRITY`, extract it, and `diff -r` it against `packages/adapter-bun`, excluding `test/`, `.oxfmtrc.json`, `.oxlintrc.json` and `README.md`. The `UPSTREAM_ORIGINAL` hashes identify pristine files. A secondary convenience on the change branch is `git diff <baseline-commit>`.
  - **Rebasing onto upstream.** Numbered steps: extract the new tarball; replace the pristine files in a baseline commit; re-apply the fork commits; update the hashes in `upstream.test.ts`; run `bun run check`.
- [ ] **Step 4: Run** `bun test packages/adapter-bun && bun run format:check`. Expected: PASS.
- [ ] **Step 5: Commit** `docs(adapter-bun): document the fork and rebase steps`.

---

## Task 4: Web application served through the fork — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `apps/web/src/main.ts`, `apps/web/src/lib/server/port.ts`, `apps/web/src/lib/server/shutdown.ts`, `tests/web/executable.test.ts`, `tests/web/entry-units.test.ts`
- Modify: `apps/web/vite.config.ts`, `apps/web/package.json`, `AGENTS.md`, `bun.lock`

**Interfaces:**
- Consumes: `Entry` and `EntryContext` from `@livespec/adapter-bun`, and `AdapterOptions.entry`.

- [ ] **Step 1: Write the failing e2e test** `tests/web/executable.test.ts`.
  - **Setup.** A `beforeAll` (timeout 180 s) runs `bun run --filter @livespec/web build` via `Bun.spawn` with `cwd: ROOT` and `env: { ...process.env, NODE_ENV: "production" }`, because `bun test` sets `NODE_ENV=test`. It expects exit 0, printing stdout and stderr on failure, and copies `apps/web/build/server` alone into `mkdtemp()`.
  - **Helper.** `start(env)` spawns `./server` with `cwd` = the temp dir and `env` = `{ PATH, ...env }` (no `NODE_PATH`), reads stdout until it matches `/Listening on (http:\/\/127\.0\.0\.1:(\d+)\/)/` (failing after 10 s), and returns `{ proc, url, port, output }`. `output()` waits 200 ms, then returns all stdout read so far, for line-count assertions.
  - `test("serves from an empty directory on the chosen port")`: with `LIVESPEC_PORT` set to a free port and `LIVESPEC_UNKNOWN_SETTING=1`:
    - `port` equals the chosen port, and `await output()` holds exactly one `Listening on` line;
    - `GET /` returns 200 and contains `Hello, livespec`. Use the actual `greeting()` output from `apps/web/src/lib/greeting.ts`.
  - `test("serves embedded immutable assets")`: take the first `/_app/immutable/…` URL in the `/` HTML; `GET` returns 200 with a non-empty body.
  - `test("entry adds its own route")`: `GET /_livespec/health` returns 200 with body `ok`.
  - `test("SIGTERM stops the server")`: `proc.kill("SIGTERM")`, then `await proc.exited` is `0`, and a following fetch rejects.
  - `test("picks a free port when LIVESPEC_PORT is unset")`: `port > 0`.
  - `test("fails when the port is taken")`: hold a `Bun.serve({ hostname: "127.0.0.1", port: 0 })`, start with its port, and expect a non-zero exit within 5 s.
  - `test("invalid known variable aborts start-up")`: run with `LIVESPEC_XFF_DEPTH=0`; expect a non-zero exit within 5 s and stderr matching `/LIVESPEC_XFF_DEPTH/`.
- [ ] **Step 2: Write failing unit tests** `tests/web/entry-units.test.ts`:
  - `parsePort`: `undefined` and `""` → `0`; `"4173"` → `4173`; `"abc"`, `"-1"`, `"65536"` and `"1.5"` throw `/Invalid LIVESPEC_PORT/`.
  - `createShutdown` with a fake server (its `stop` resolves on a manual trigger) and a fake `exit` that records codes:
    - the first call stops the server and records `[0]`;
    - a second call before the stop resolves records `1` first;
    - a `sveltekit:shutdown` listener receives the reason.

  Then run `bun test tests/web`. Expected: FAIL (no `build/server`, modules missing).
- [ ] **Step 3: Implement** `parsePort` and `createShutdown` per the Contracts. Then implement `apps/web/src/main.ts`, which default-exports `const start: Entry` and:
  - reads the port with `parsePort(process.env.LIVESPEC_PORT)`;
  - calls `Bun.serve({ hostname: "127.0.0.1", port, routes: { ...routes, "/_livespec/health": new Response("ok") }, fetch: handler })`;
  - logs `Listening on ${server.url}`;
  - wires SIGINT/SIGTERM to `createShutdown(server, process.exit)`.

  Then wire the adapter:
  - `vite.config.ts`: `sveltekit({ adapter: adapter({ entry: "src/main.ts", envPrefix: "LIVESPEC_", buildOptions: { compile: true } }), … })`.
  - `apps/web/package.json`: add `"@livespec/adapter-bun": "workspace:*"` to `devDependencies` and set `"build": "bun --bun vite build"`.

  Then run `bun install`.
- [ ] **Step 4: Run** `bun test tests/web`. Expected: PASS. Then run `bun run --filter @livespec/web typecheck`. Expected: PASS. `main.ts` type-checks against `Entry`, including the `Bun.serve({ routes: { ...routes, "/_livespec/health": new Response("ok") }, fetch: handler })` overload; the `Bun` global comes from the `@livespec/adapter-bun` type import through `ambient.d.ts`.
- [ ] **Step 5:** Delete the `adapter_missing` line from `AGENTS.md`, then run `bun run check`. Expected: exit 0.
- [ ] **Step 6: Commit** `feat(web): build a single executable through the adapter fork`.

---

## Scenario → test

Accepted gap: the no-`entry` path ("Without an entry the upstream server starts", and the single executable without `entry`) is tested at the config level and through the unchanged `src/index.js` hash, not by a second full build, which would add about 30 s to every `bun run check`. Upstream's own test suite covers that path.


- Package is a workspace → `tests/repo/workspace.test.ts` ("workspaces are linked", existing) + `tests/web/executable.test.ts` build succeeding with the `workspace:*` dependency
- Upstream license is kept → `upstream.test.ts` "unchanged upstream files match 1.0.3" (LICENSE hash) + `readme.test.ts`
- Vendored files pass the gate → `bun run lint` / `bun run format:check` in `bun run check` (Task 1 Step 4)
- Entry receives handler and routes → `adapter.test.ts` "with entry the runtime input is entry.js" + `executable.test.ts` "entry adds its own route"
- Entry owns the listener and extra routes → `executable.test.ts` "serves from an empty directory on the chosen port" + "entry adds its own route"
- Without an entry the upstream server starts → `adapter.test.ts` "without entry the runtime input is the upstream start-up" + `upstream.test.ts` (`src/index.js` unchanged)
- Missing entry fails the build → `adapter.test.ts` "missing entry fails with the path"
- Unknown LIVESPEC variable does not abort start-up → `env.test.ts` "unknown prefixed variables do not abort" + `executable.test.ts` (`LIVESPEC_UNKNOWN_SETTING=1`)
- Known variables are still validated → `env.test.ts` "known variables are still validated" + `executable.test.ts` "invalid known variable aborts start-up"
- Executable runs from an empty directory → `executable.test.ts` "serves from an empty directory on the chosen port"
- Embedded static assets are served → `executable.test.ts` "serves embedded immutable assets"
- README documents the fork → `readme.test.ts` "readme documents the fork"
- Upstream diff is reproducible → `upstream.test.ts` "unchanged upstream files match 1.0.3" (`UNCHANGED_SHA256`) + `readme.test.ts` (integrity string); verify step: the README's tarball `diff -r` lists only README-listed files
- App entry chooses the port → `executable.test.ts` "serves from an empty directory on the chosen port"
- App entry picks a free port by default → `executable.test.ts` "picks a free port when LIVESPEC_PORT is unset"
- Health route is served by the entry → `executable.test.ts` "entry adds its own route"
- Signal stops the server → `executable.test.ts` "SIGTERM stops the server" + `entry-units.test.ts` `createShutdown` tests (emission of `sveltekit:shutdown`, double signal)
