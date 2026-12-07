## 1. Vendor pristine upstream 1.0.3

Blocked by: none

- [x] 1.1 Write the failing test `packages/adapter-bun/test/upstream.test.ts`. It pins the sha256 of the upstream files the fork leaves unchanged: `LICENSE`, `ambient.d.ts`, `src/index.js`, `src/handler.js`, `src/assets.js`. It also checks that the manifest has `name` `@livespec/adapter-bun`, `license` `SEE LICENSE IN LICENSE.md`, and exact dependency and peer dependency versions. Hashes and the tarball integrity live in `test/upstream-data.ts`.
- [x] 1.2 Copy the upstream 1.0.3 tarball source files byte for byte into `packages/adapter-bun/` (`LICENSE`, `index.js`, `index.d.ts`, `ambient.d.ts`, `src/*.js`), with a stub `README.md`. Write `package.json` with the renamed identity, `"private": true`, the exact dependencies `@sveltejs/adapter-server` 0.2.0 and `bun-types` 1.4.5, and the upstream `exports`.
- [x] 1.3 Add the per-package `.oxfmtrc.json` (upstream style) and `.oxlintrc.json` (`_`-prefixed args allowed), add `packages/*/test` to the root `tsconfig.json` `include`, then run `bun install`. `bun run lint`, `bun run format:check`, `bun run typecheck` and the tests pass.
- [x] 1.4 Commit the pristine baseline as its own commit (`chore(adapter-bun): vendor @sveltejs/adapter-bun 1.0.3`).

## 2. Application entry and env tolerance

Blocked by: 1

- [x] 2.1 Write failing unit tests in `packages/adapter-bun/test/adapter.test.ts`. With `entry` set, the `bundleRuntime` input maps `adapter-index` to `src/entry.js`; without it, the input maps to `src/index.js`. The entry plugin resolves `virtual:adapter-bun/entry` to the entry path under the Vite root, and `configResolved` throws an error naming a missing path.
- [x] 2.2 Implement the `entry` option in `index.js` and `index.d.ts`: the `EntryContext`/`Entry` types, the input switch and the `adapter-bun-entry` Vite plugin. Add the runtime `src/entry.js`, which runs the Bun version guard and then `await start({ handler, routes })`.
- [x] 2.3 Write failing tests in `packages/adapter-bun/test/env.test.ts`, mocking `#@sveltejs/adapter-bun` with `env_prefix: 'LIVESPEC_'`. Importing `src/env.js` with `LIVESPEC_UNKNOWN_SETTING` set does not throw, and `number_env('XFF_DEPTH', 1, { min: 1 })` with `LIVESPEC_XFF_DEPTH=0` throws an error naming `LIVESPEC_XFF_DEPTH`.
- [x] 2.4 Remove the `expected` set and the rejection loop from `src/env.js`. Delete the temporary baseline test; `src/index.js`, `src/handler.js` and `src/assets.js` stay pinned.

## 3. Fork documentation

Blocked by: 2

- [ ] 3.1 Write a failing test `packages/adapter-bun/test/readme.test.ts`. The README names upstream 1.0.3, the tarball integrity and the MIT `LICENSE`, lists `index.js`, `index.d.ts`, `src/entry.js`, `src/env.js` and `package.json` as changed, documents `entry`, and has a `## Rebasing onto upstream` section with numbered steps.
- [ ] 3.2 Rewrite `packages/adapter-bun/README.md`: what the fork is, usage with `entry`, the entry contract, the diff table (file → change → reason), how to reproduce the diff against the npm tarball (integrity hash), and the rebase steps.

## 4. Web application served through the fork

Blocked by: 2

- [ ] 4.1 Write the failing e2e test `tests/web/executable.test.ts`. It builds `apps/web` (`bun run --filter @livespec/web build`) and copies `apps/web/build/server` alone into a fresh temp dir. From there it runs the binary with `LIVESPEC_PORT=<free port>` and `LIVESPEC_UNKNOWN_SETTING=1`, and asserts:
  - exactly one `Listening on http://127.0.0.1:<port>/` line;
  - `/` contains the greeting;
  - one `/_app/immutable/` asset returns 200;
  - `/_livespec/health` returns `ok`;
  - SIGTERM exits 0.

  A second run without `LIVESPEC_PORT` prints a non-zero port. Unit tests for the entry helpers are in `tests/web/entry-units.test.ts` (4.2).
- [ ] 4.2 Unit-test and add `#lib/server/port.ts` (`parsePort`) and `#lib/server/shutdown.ts` (`createShutdown`). Then add `apps/web/src/main.ts`, the placeholder entry: `127.0.0.1`; `LIVESPEC_PORT` or an OS-assigned port; adapter routes plus `/_livespec/health`; `handler` as fallback; the `Listening on` line; SIGINT/SIGTERM stop the server, emit `sveltekit:shutdown` and exit 0.
- [ ] 4.3 Wire the adapter. In `apps/web/vite.config.ts`, add `adapter({ entry: 'src/main.ts', envPrefix: 'LIVESPEC_', buildOptions: { compile: true } })`. In `apps/web/package.json`, add the `@livespec/adapter-bun` `workspace:*` devDependency and set `build` to `bun --bun vite build`. Then `bun install`.
- [ ] 4.4 Drop the `adapter_missing` note from `AGENTS.md`, then run `bun run check` green.
