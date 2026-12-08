# Daemon Public Origin Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** The compiled `livespec` binary serves same-origin `POST` requests, because the daemon sets the SvelteKit handler's public origin to `http://127.0.0.1:<bound port>` (issue #77).

**Architecture:** The forked adapter's `handler.js` gains a module-level origin override, `set_origin`. `entry.js` passes it to the application entry as `setOrigin`. The daemon calls it with the loopback origin in the same step that records the bound port for the guard.

**Tech Stack:** Bun 1.4 (`bun:test`, `mock.module`), SvelteKit 3, the forked `@livespec/adapter-bun` (JS with JSDoc types), TypeScript.

## Global Constraints

- Bun only; no new dependency; exact versions unchanged.
- English for code, comments, docs and commits; `oxlint --deny-warnings` and `oxfmt` must pass.
- `packages/adapter-bun` keeps upstream style (tabs, single quotes, JSDoc); `apps/web` and `tests/web` keep repo style (2 spaces, double quotes).
- No environment reads outside `@livespec/config` (do not set `LIVESPEC_ORIGIN` from the daemon).
- TDD: each test is written and seen failing before the code.

## Review Focus

- Precedence: `paths.origin` (build) > `setOrigin` > `ORIGIN` env > per-request `https` derivation. A wrong order silently breaks deployments that set `paths.origin`.
- `setOrigin` with a trailing path or uppercase host (`HTTP://127.0.0.1:4317/x`) must store the canonical origin `http://127.0.0.1:4317`, or `normalize_request` rewrites every request.
- An invalid `setOrigin` call must leave the previous origin in place (test in Task 1).
- The daemon must not call `setOrigin` on the second-launch path or when start-up aborts before binding (tests in Task 2).
- No request may reach SvelteKit with the `https` origin after bind: `setOrigin` runs in the same synchronous step as `bound = server.port`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `set_origin` (`packages/adapter-bun/src/handler.js`) | new | `export function set_origin(value: string): void`. Throws `TypeError` whose message contains `JSON.stringify(value)` unless `new URL(value.trim())` succeeds with protocol `http:` or `https:`. When valid and the SvelteKit `paths.origin` setting is unset, stores `url.origin` (a later call replaces it); when `paths.origin` is set, validates, `console.warn`s and stores nothing. | no (internal to the fork) |
| `EntryContext` (`packages/adapter-bun/index.d.ts`) | modified | adds `setOrigin: (origin: string) => void;` with doc `/** Sets the public origin requests are rewritten onto; overrides ORIGIN, not paths.origin. */` | yes |
| `DaemonDeps` (`apps/web/src/lib/server/daemon/daemon.ts`) | modified | adds `/** Sets the public origin the application sees. */ setOrigin: (origin: string) => void;` | no (app-internal) |

---

## Task 1: Adapter run-time public origin — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/adapter-bun/test/handler.test.ts`
- Modify: `packages/adapter-bun/test/env.test.ts`, `packages/adapter-bun/test/readme.test.ts`, `packages/adapter-bun/src/handler.js`, `packages/adapter-bun/src/entry.js`, `packages/adapter-bun/index.d.ts`, `packages/adapter-bun/test/upstream-data.ts`, `packages/adapter-bun/README.md`

**Interfaces:**
- Produces: `set_origin`, `EntryContext.setOrigin` (see Contracts).

- [ ] **Step 1: Write the failing tests** in `packages/adapter-bun/test/handler.test.ts`.
  Load `../src/handler.js` through a helper `load({ origin?: string, env?: Record<string,string> })`. The helper does the following:
  - mocks `#@sveltejs/adapter-bun` with `mock.module`, using the full key set every importer needs (`env.js`, `assets.js`, `handler.js`): `env_prefix: 'LIVESPEC_'` (same as `env.test.ts`), `origin`, `server: { init: async () => {}, respond: async (r: Request) => new Response(r.url) }`, `app_dir: '_app'`, `base: ''`, `dir: '.'`, `embed: false`, `assets: []`, `redirects: []`, `server_assets: []`. Use a variable specifier for the import, as `env.test.ts` does. `mock.module` is process-wide, so also extend the mock in `env.test.ts` (`loadEnv`) to the same full key set (`server: {}` is enough there); a probe showed `bun test packages/adapter-bun` otherwise fails with `Export named 'app_dir' not found`, and passes with both mocks complete;
  - sets `process.env.LIVESPEC_*` from `env` and restores it in `afterEach`;
  - imports the module with a unique query (`../src/handler.js?case=${n}`) so the module-level origin is fresh each time.

  The probe has confirmed that `handler.js` loads under `mock.module` once the `assets.js` imports are provided. Call it with `new Request('http://127.0.0.1:4317/a?b=1', { headers: { host: '127.0.0.1:4317' } })` and a fake server `{ requestIP: () => null, timeout() {} }`. Tests (the response body is the URL SvelteKit saw):
  - `set origin is used for requests`: `set_origin('http://127.0.0.1:4317')`, request with `Host: localhost:9999` (URL `http://localhost:9999/a?b=1`) → body `http://127.0.0.1:4317/a?b=1`.
  - `a later set origin replaces an earlier one`: `set_origin('http://127.0.0.1:4317')` then `set_origin('http://127.0.0.1:4318')` → body starts with `http://127.0.0.1:4318/`.
  - `set origin is canonicalized`: `set_origin('HTTP://127.0.0.1:4317/x')` → body `http://127.0.0.1:4317/a?b=1`.
  - `set origin overrides ORIGIN`: env `{ X_ORIGIN: 'https://example.com' }`, `set_origin('http://127.0.0.1:4317')` → body starts with `http://127.0.0.1:4317/`.
  - `paths.origin stays in effect`: `origin: 'https://paths.example'`, `set_origin('http://127.0.0.1:4317')` does not throw → body `https://paths.example/a?b=1`; `set_origin('ftp://x')` still throws.
  - `invalid origins throw and keep the previous one`: after `set_origin('http://127.0.0.1:4317')`, `expect(() => set_origin('ftp://127.0.0.1')).toThrow('"ftp://127.0.0.1"')` and `toThrow('"not a url"')` for `'not a url'`; the body is still `http://127.0.0.1:4317/a?b=1`.
  - `without a set origin the upstream https derivation applies`: no call → body `https://127.0.0.1:4317/a?b=1`.
  - In `readme.test.ts`, add `src/handler.js` to the asserted file list (fork bookkeeping enforced).

- [ ] **Step 2: Run** `bun test packages/adapter-bun` (whole package, so a cross-file `mock.module` leak shows up). Expected: the new handler and README tests FAIL; `env.test.ts` and the other existing tests still pass. (Probe confirmed: each `?case=N` import re-evaluates `handler.js` against the current mock, including `origin`.)

- [ ] **Step 3: Implement `set_origin` in `src/handler.js`.**
  - Turn `public_origin` into a `let` initialised from `origin_env('ORIGIN')`.
  - `normalize_request` uses `origin || public_origin || get_origin(...)`, so `paths.origin` always wins.
  - `set_origin` validates as in Contracts first; then, when `origin` is set, it warns (a message like the existing `ORIGIN` warning) and returns; otherwise it assigns. Keep the hunk minimal and in upstream style.

- [ ] **Step 4: Wire the entry.** In `src/entry.js`, import `set_origin` and call `start({ handler, routes, setOrigin: set_origin })`. Add `setOrigin` to `EntryContext` in `index.d.ts`.

- [ ] **Step 5: Run** `bun test packages/adapter-bun`. Expected: the handler tests pass, and `unchanged upstream files match 1.0.3` fails on `src/handler.js`.

- [ ] **Step 6: Fork bookkeeping.**
  - In `test/upstream-data.ts`, move `'src/handler.js': 'f0a9c1b7…109'` out of `UNCHANGED_SHA256` into the explicit entries of `UPSTREAM_ORIGINAL`.
  - In `README.md`:
    - the entry contract bullet and the example entry snippet now use `{ handler, routes, setOrigin }`, and the contract describes the precedence;
    - the `index.d.ts` row mentions `setOrigin` on `EntryContext`;
    - the "Differences from upstream" table gets a `src/handler.js` row (adds `set_origin`, so the application owns the public origin) and the `src/entry.js` row mentions `setOrigin`;
    - the diff listing names `src/handler.js`;
    - rebase step 3 lists `src/handler.js` among the conflict files.
  - Check `packages/adapter-bun/test/readme.test.ts` and update any listing it asserts.

- [ ] **Step 7: Run** `bun test packages/adapter-bun && bun run lint && bun run format:check`. Expected: PASS.

- [ ] **Step 8: Commit** `feat(adapter-bun): let the entry set the public origin`.

---

## Task 2: Daemon sets the loopback origin — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `apps/web/src/lib/server/daemon/daemon.ts`, `apps/web/src/main.ts`, `tests/web/daemon/daemon.test.ts`, `tests/web/executable.test.ts`

**Interfaces:**
- Consumes: `EntryContext.setOrigin` (Task 1).
- Produces: `DaemonDeps.setOrigin` (see Contracts).

- [ ] **Step 1: Write the failing daemon tests** in `tests/web/daemon/daemon.test.ts`.
  - In `setup`, add `calls.origins: string[]` and a default `setOrigin: (o) => { calls.order.push("origin"); calls.origins.push(o); }`, and have `out` push `"out"` to `calls.order`.
  - `fresh start sets the loopback origin before printing`: start with `busy` on all preferred ports (so the bound port is 5555) and `open: false`. Expect `calls.origins` to equal `["http://127.0.0.1:5555"]` and `calls.order.indexOf("origin") < calls.order.indexOf("out")`.
  - `second launch does not set the origin`: reuse the setup of `running instance: no serve, open its URL, exit 0`; `calls.origins` is `[]`.
  - `serve failure does not set the origin`: reuse `serve failure for requested port → exit 1, instance released`; `calls.origins` is `[]`.

- [ ] **Step 2: Write the failing executable test** in `tests/web/executable.test.ts`, test `same-origin POST passes the application's CSRF check`.
  - `start({ args: ["--no-open"] })`, then `authed(await tokenUrl())`.
  - POST to `url` with headers `origin: http://127.0.0.1:${port}` and `content-type: application/x-www-form-urlencoded`, and body `a=1`.
  - Expect `response.status` not to be `403` and the body not to contain `Cross-site` (today `/` has no form action, so the status is 405).

- [ ] **Step 3: Run** `bun run build && bun test tests/web/daemon/daemon.test.ts tests/web/executable.test.ts`. Expected: the new daemon tests FAIL (empty `origins`) and the POST test FAILs with 403.

- [ ] **Step 4: Implement.**
  - Add `setOrigin` to `DaemonDeps`.
  - In `serveFresh`, right after `bound = server.port;`, call `deps.setOrigin(\`http://127.0.0.1:${bound}\`)`, before `instance.record`.
  - In `apps/web/src/main.ts`, destructure `setOrigin` from the entry context and pass it through.

- [ ] **Step 5: Run** `bun run build && bun test tests/web/daemon tests/web/executable.test.ts`. Expected: PASS.

- [ ] **Step 6: Full gate.** Run `bun run check`. Expected: every step passes.
  Then reproduce #77 by hand:
  1. Start the compiled binary `apps/web/build/server` (the one `executable.test.ts` uses) with `--no-open --port <free>`, a temporary `HOME`/data dir, and no `LIVESPEC_ORIGIN`.
  2. Redeem the token.
  3. POST with `Origin: http://127.0.0.1:<port>`.

  Expected: `405`, not `403`.

- [ ] **Step 7: Commit** `fix(daemon): set the loopback public origin after binding (#77)`.

---

## Scenario → test

- adapter-bun-fork / Entry receives handler and routes → `tests/web/executable.test.ts` `same-origin POST passes the application's CSRF check` (only passes when `entry.js` hands `setOrigin` to the app entry) + `serves on the requested port` (entry runs); `tsc` checks `EntryContext.setOrigin` through `main.ts`
- adapter-bun-fork / Entry owns the listener and extra routes → existing `tests/web/executable.test.ts` `health route is open`, `serves on the requested port`
- adapter-bun-fork / Entry sets the public origin → `handler.test.ts` `set origin is used for requests`
- adapter-bun-fork / Later entry origin replaces an earlier one → `handler.test.ts` `a later set origin replaces an earlier one`
- adapter-bun-fork / paths.origin stays in effect → `handler.test.ts` `paths.origin stays in effect`
- adapter-bun-fork / Entry origin overrides the ORIGIN variable → `handler.test.ts` `set origin overrides ORIGIN`
- adapter-bun-fork / Invalid entry origin is refused → `handler.test.ts` `invalid origins throw and keep the previous one`
- adapter-bun-fork / Without a set origin the upstream derivation applies → `handler.test.ts` `without a set origin the upstream https derivation applies`
- adapter-bun-fork / Without an entry the upstream server starts → existing `adapter.test.ts` `without entry the runtime input is the upstream start-up`
- adapter-bun-fork / Missing entry fails the build → existing `adapter.test.ts` `missing entry fails with the path`
- app-daemon / Foreign Origin is refused → existing `executable.test.ts` `refuses a foreign Origin`
- app-daemon / Rebound Host is refused → existing `executable.test.ts` `refuses a rebound Host`
- app-daemon / Opaque Origin is refused → existing `tests/web/daemon/guard.test.ts`
- app-daemon / Request without Origin passes → existing `executable.test.ts` `token in the URL becomes a cookie`
- app-daemon / Same-origin request passes → existing `tests/web/daemon/guard.test.ts` + new executable POST test
- app-daemon / Same-origin POST passes the application's CSRF check → `executable.test.ts` `same-origin POST passes the application's CSRF check`
- app-daemon / Application sees the loopback origin → `daemon.test.ts` `fresh start sets the loopback origin before printing`
- app-daemon / Second launch does not set an origin → `daemon.test.ts` `second launch does not set the origin`
