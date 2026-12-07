## Context

Upstream 1.0.3 (`@sveltejs/adapter-bun`, MIT) has three parts:
- `index.js`: the adapter factory and build step.
- `src/*.js`: runtime modules bundled into the app's SSR build by `@sveltejs/adapter-server`'s `bundleRuntime` plugin.
  - `index.js` is the server start-up, and it calls `Bun.serve`.
  - `handler.js` exports `handler`.
  - `assets.js` exports `routes`.
  - `env.js` holds the `envPrefix` guard.
- A generated hand-off module `#@sveltejs/adapter-bun`, which holds build-time values.

`bundleRuntime` takes an `input` map (`{ 'adapter-index': 'index.js' }`). The `compile` path then runs `Bun.build` on the bundled `adapter-index.js`. Today `apps/web` has no adapter and builds with the `adapter_missing` warning.

## Goals / Non-Goals

**Goals:** a minimal, rebaseable diff that adds an application entry and drops the env guard. Keep `compile`. Make `apps/web` build to one runnable executable.

**Non-Goals:** daemon behaviour (#16); any other change to upstream behaviour; publishing the package.

## Decisions

1. **Vendor verbatim, then patch in a separate commit.** Upstream source files are copied byte for byte, and a first commit holds the pristine 1.0.3 files. Because PRs are squash-merged, the lasting record is different: tests pin the upstream sha256 of every file the fork leaves unchanged, and the README diffs against the npm tarball identified by its integrity hash. The upstream README is replaced, because it fails the repo format check. A per-package `.oxfmtrc.json` uses the upstream style (tabs, single quotes, no trailing commas, width 100), and a per-package `.oxlintrc.json` allows `_`-prefixed unused arguments. With both, the vendored files pass the repo gate unchanged. *Rejected:* reformatting to repo style, which would bury the real diff in noise.
2. **Package identity.** `package.json` is renamed `@livespec/adapter-bun` with `"license": "SEE LICENSE IN LICENSE.md"` (repo invariant). The upstream `LICENSE` (MIT) file is kept, and the README names it as the licence of the vendored code. The adapter's `name` and its hand-off id `#@sveltejs/adapter-bun` stay upstream to keep the diff small.
3. **Entry mechanism.**
   - A new runtime module `src/entry.js` imports `handler` and `routes` and calls `await start({ handler, routes })`.
   - `start` is the default export of a virtual id `virtual:adapter-bun/entry`.
   - With `entry` set, the factory passes `input: { 'adapter-index': 'entry.js' }` to `bundleRuntime`.
   - A small Vite plugin, also in `vite.plugins.post`, resolves that virtual id to the entry path, resolved against Vite's `root`. It is `enforce: 'pre'` so it resolves the id before Vite's own resolvers, and its `configResolved` throws a clear error when the file is missing.
   - The entry is bundled with the app's server code, so it can import `#lib` and share modules with it. Both `compile` and non-`compile` outputs keep working, because they consume `adapter-index.js` as before.
   - *Rejected:* `instrumentation.server.ts` (the adapter still serves); a runtime `import()` of an external file (breaks the single binary).
4. **No entry → upstream start-up.** `src/index.js` stays unchanged and remains the default input.
4a. **Env split with `entry`.** With `entry` set, upstream `src/index.js` is not bundled, so its variables (`SOCKET_PATH`, `HOST`, `PORT`, `REUSE_PORT`, `IPV6_ONLY`, `CONNECTION_IDLE_TIMEOUT`, `BODY_SIZE_LIMIT`, `SHUTDOWN_TIMEOUT`, `DEVELOPMENT`) and `serverOptions` are not read by the adapter; the entry owns them. Request-handling variables parsed in `src/handler.js` (`ORIGIN`, `XFF_DEPTH`, `*_HEADER`) keep working.
4b. **Manifest versions.** Upstream ranges become exact: `@sveltejs/adapter-server` 0.2.0, `bun-types` 1.4.5 (same as the root `@types/bun`), peer `@sveltejs/kit` 3.5.0.
5. **Bun version guard in `entry.js`.** The five-line guard is duplicated in the new file rather than extracted, so `src/index.js` stays untouched.
6. **Env guard removal.** The `expected` set and the loop in `src/env.js` are deleted. Every other env parsing stays.
7. **Placeholder app entry `apps/web/src/main.ts`.** Port parsing (`#lib/server/port.ts`) and the shutdown state (`#lib/server/shutdown.ts`) are small, unit-tested modules, and `main.ts` only wires them.
   - It calls `Bun.serve` on `127.0.0.1`, on the port in `LIVESPEC_PORT`, or on an OS-assigned port when that is unset. An invalid value fails start-up.
   - Its routes are the adapter's `routes` plus `GET /_livespec/health`, and requests fall through to `handler`.
   - It prints `Listening on <url>`.
   - On SIGINT/SIGTERM it stops the server, emits `sveltekit:shutdown` and exits 0.
   - The health route exists to prove that extra routes work; `app-daemon` may replace it.
8. **Web config.**
   - `adapter({ entry: 'src/main.ts', envPrefix: 'LIVESPEC_', buildOptions: { compile: true } })` goes in `vite.config.ts`, the only config file allowed.
   - The web `build` script becomes `bun --bun vite build`, because the adapter requires a Bun runtime. The fork is a `devDependencies` entry, because it is build-time only.
9. **Verification by a real build.** One end-to-end test builds `apps/web` and copies `build/server` into an empty temporary directory. It runs the binary there with an unknown `LIVESPEC_*` variable and checks start-up, the page, an embedded asset, the extra route and SIGTERM. The adapter-level logic (input switch, entry resolution, env tolerance) gets unit tests.

## Risks / Trade-offs

- [Upstream releases drift from the fork] → The README lists the patched files and rebase steps, and the diff is reproduced against the npm tarball identified by its integrity hash, so it survives squash merges.
- [Building the executable slows `bun run check` and CI by a few seconds and ~90 MB of disk] → Accepted (D9). The output stays under the git-ignored `build/`.
- [The e2e test and the `build` step both build the app] → The test builds into the same `build/` directory. The duplicate is accepted for a test that runs the real artifact.
- [The default `compile: true` builds for the host only] → Cross-target builds are out of scope. CI runs on Linux, and developers run on macOS or Linux.
- [Removing the guard hides typos in known variable names such as `LIVESPEC_PROT`] → Accepted. The app owns its namespace, and `app-daemon` validates its own settings.
