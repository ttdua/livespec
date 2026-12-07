## 1. Logger and Tracer ports in domain-contracts

Blocked by: none

- [x] 1.1 Add `Logger`, `LogLevel`, `LogFields` in `packages/contracts/src/ports/logger/port.ts` and `Tracer`, `Span` in `packages/contracts/src/ports/tracer/port.ts`; export both from `packages/contracts/src/index.ts`
- [x] 1.2 Add `describeLoggerContract` and `describeTracerContract` in `packages/contracts/src/testing/{logger,tracer}.ts` and export them from `testing/index.ts` (spec: Logger port, Tracer port)
- [x] 1.3 Add `noopLogger` and `noopTracer` in `ports/{logger,tracer}/fake.ts` with `fake.test.ts` running the suites; export from `fakes/index.ts` and re-export from `system/index.ts`
- [x] 1.4 Extend `tests/repo/contracts-entries.test.ts` to import the no-ops from `system` and run both suites through the package entries; `contracts-guard.test.ts` passes unchanged; `@livespec/config` re-exports `LogLevel` from contracts instead of declaring its own

## 2. `@livespec/di` container

Blocked by: none

- [x] 2.1 Scaffold `packages/di` from `packages/sample` (`@livespec/di`, no dependencies, `src/index.ts`), run `bun install`
- [x] 2.2 Tokens and registry: `token<T>(name)`, `createRegistry()`, `bind`, `build()`, `DuplicateBindingError`, frozen after build (spec: Typed tokens and bindings)
- [x] 2.3 Lifetimes `singleton`, `scoped(level)`, `transient`, `value`; lazy factories; values created at build in bind order (spec: Lifetimes, Creation order)
- [x] 2.4 Scope levels and `createScope(level)` with `ScopeLevelError`; scoped resolution walks to the nearest ancestor of its level, else `ScopeMismatchError` (spec: Scope hierarchy)
- [x] 2.5 Resolution path tracking with `MissingBindingError`, `CycleError`, `ScopeDisposedError` exposing `path` (spec: Resolution errors name the token path)
- [x] 2.6 Disposal: owner scope records instances, children first, reverse order, awaited, `AggregateError`, idempotent, `Symbol.asyncDispose` (spec: Disposal in reverse creation order, Instance ownership)
- [x] 2.7 `packages/di/README.md` with the API and a minimal example

## 3. `@livespec/logging` file logger

Blocked by: 1

- [x] 3.1 Scaffold `packages/logging` (`@livespec/logging`, depends on `@livespec/contracts` `workspace:*`), run `bun install`
- [x] 3.2 `createFileLogger({ dir, level, clock, maxBytes?, maxFiles?, onError? })`: creates `dir` (0700) and `livespec.log` (0600) at creation (spec: Log files are created private)
- [x] 3.3 JSON-line entries with `time` from `Clock`, level filtering, child fields, `Error` serialization, unserializable values (spec: Local file logger)
- [x] 3.4 Size-based rotation with shifting, deletion beyond `maxFiles`, oversized entries, 0600 on rotated files (spec: Log rotation by size)
- [x] 3.5 Failures go to `onError` and never throw; `close()`; run `describeLoggerContract` against the file logger

## 4. Configurable store busy timeout

Blocked by: none

- [x] 4.1 `openStore(path, { busyTimeoutMs })` in `packages/store/src/connection.ts`: default 5000, `RangeError` below 5000; tests in `connection.test.ts` read `pragma busy_timeout`

## 5. Composition root

Blocked by: 1, 2, 3, 4

- [x] 5.1 Add workspace dependencies `@livespec/di`, `@livespec/contracts`, `@livespec/store`, `@livespec/logging` to `apps/web/package.json` and the test-side ones to the root `package.json`; run `bun install`
- [x] 5.2 `apps/web/src/lib/server/composition/tokens.ts`: app tokens and `AppDatabase`
- [x] 5.3 `wire.ts`: `wireApp(adapters)` binding store (first, disposer `destroy`), clock, id generator, logger (disposer `close`), tracer; tests in `tests/web/composition/wire.test.ts` with fakes and `createTestStore` (spec: Composition root › Container from fakes, Store is closed last)
- [x] 5.4 `compose.ts`: `composeApp(config)` opens and migrates the store with `busyTimeoutMs`, creates the file logger at `<dataDir>/logs` with `log.level` and a first-failure stderr reporter, closes created adapters on failure; tests in `tests/web/composition/compose.test.ts` (spec: Container from AppConfig, Settings reach the adapters, Composition failure cleanup)
- [x] 5.5 `app-holder.ts`: `installApp(scope)` and `currentApp()` on a `globalThis` symbol slot
- [x] 5.6 Bundling spike: import `composeApp` from `main.ts` and confirm `bun run build` succeeds with `bun:sqlite` left as an external import of the compiled server (the `hooks.server.ts` dynamic-import path is first built in group 8)

## 6. Daemon owns the container

Blocked by: 5

- [ ] 6.1 `shutdown.ts`: `ShutdownDeps.dispose` runs after `hooks.run` and before `sveltekit:shutdown`; failures logged; tests in `tests/web/daemon/shutdown.test.ts` (spec: Shutdown hooks)
- [ ] 6.2 `daemon.ts`: `DaemonDeps.compose`; compose after acquire and before listen, install the scope, pass its `dispose` to shutdown; on failure release, print, exit 1; never compose for a running instance; tests in `tests/web/daemon/daemon.test.ts` (spec: Application container at start-up)
- [ ] 6.3 Wire `compose: composeApp` in `apps/web/src/main.ts`

## 7. Request scope and container invariant

Blocked by: 5

- [ ] 7.1 `composition/request.ts`: `createHandle(getApp)` opening a `request` scope on `event.locals.scope`, disposing it in `finally`; tests in `tests/web/composition/request.test.ts` (spec: Request scope per HTTP request)
- [ ] 7.2 `apps/web/src/hooks.server.ts` with the dev fallback (dynamic import, compose once from `loadAppConfig(readProcessInput())` when no app is installed, cached on `globalThis`), `apps/web/src/app.d.ts` declaring `App.Locals { scope }`, and the `dev` script `bun --bun vite dev`
- [ ] 7.3 `tests/repo/di-guard.test.ts`: no import or declared dependency of `@livespec/di` under `packages/` outside `packages/di`, with violation tests for a source file and a manifest (spec: Domain packages do not import the container)

## 8. End-to-end check

Blocked by: 6, 7

- [ ] 8.1 Extend `tests/web/executable.test.ts`: a started executable creates `<data dir>/livespec.db` and `<data dir>/logs/livespec.log`; SIGTERM still exits 0 and removes the instance file; a second launch opens no container (spec: Application container at start-up, DI package › Container runs in the compiled executable)
- [ ] 8.2 Dev smoke: `bun run --filter @livespec/web dev` serves `/` and creates the database
- [ ] 8.3 Run `bun run check` and fix every failure
