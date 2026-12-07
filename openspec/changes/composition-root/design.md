## Context

- `@livespec/config` yields one frozen `AppConfig` (`dataDir`, `storage.databasePath`,
  `storage.busyTimeoutMs`, `log.level`, `telemetry.*`); `readProcessInput` also lives there, so the
  dev-mode compose in D10 reads no environment itself. `apps/web/src/main.ts` loads it and passes it
  to `runDaemon` (`apps/web/src/lib/server/daemon/daemon.ts`), which acquires the single-instance
  lock, then serves.
- `@livespec/store` exposes `openStore(path)` (busy timeout hardcoded to 5000 ms), `migrateToLatest`
  and `storeMigrations`; nothing opens the real database yet.
- `@livespec/contracts` holds the ports (`Clock`, `IdGenerator`, …), their fakes (`fakes` entry),
  contract suites (`testing` entry) and the standard-library adapters `systemClock` and
  `systemIdGenerator` (`system` entry). Its guard test (`tests/repo/contracts-guard.test.ts`) forbids
  foreign imports and ambient time or randomness outside `system/`.
- `apps/web/src/lib/server/daemon/shutdown.ts` runs hooks in registration order, then emits
  `sveltekit:shutdown`, then runs `cleanup` (instance-file removal).
- There is no `hooks.server.ts` and no `App.Locals` declaration yet; the only remote function is
  `routes/greeting.remote.ts`.

## Goals / Non-Goals

**Goals:**
- A dependency-free, decorator-free DI container whose resolve calls are fully typed.
- One composition root that is the only place adapters are constructed from `AppConfig`.
- Deterministic disposal: request scopes after their response, the app container after the
  shutdown hooks, the store last.
- Tests wire the same container from fakes without touching the file system or clock.

**Non-Goals:**
- Sentry, remote telemetry, a real `Tracer` adapter (`observability` #73).
- Opening `project` and `change` scopes from routes (later changes do it; the container supports
  them now).
- Hot reload of the container when `config.toml` changes (D29: restart to apply).

## Decisions

### D1. Tokens are typed objects created by `token<T>(name)`
A token is a frozen object `{ name }` with a phantom type parameter; identity is by reference, the
name is only for messages. *Why over string keys or classes:* strings collide and lose the type;
class keys force adapters to be classes and lead toward decorators. A `Token<T>` makes
`resolve(token)` return `T` with no casts at the call site.

### D2. Bindings are collected in a registry, then frozen into a container
`createRegistry()` returns `bind(token, binding)`; a second `bind` of the same token throws
`DuplicateBindingError`. `registry.build()` returns the app root `Scope`; the registry cannot be
changed afterwards. *Why:* "last bind wins" silently hides wiring mistakes between thirteen later
changes; freezing before use makes the graph inspectable and errors deterministic. Tests replace
adapters by passing different adapters to the wiring function (D8), not by rebinding.

### D3. Three lifetimes; `scoped` names its scope level
- `singleton`: one instance per container, owned by the app scope, created on first resolve.
- `scoped(level)`: one instance per scope of `level` (`app`, `project`, `change`, `request`). A
  resolve from a deeper scope walks up to the nearest ancestor of that level; when no such ancestor
  exists the resolve fails with `ScopeMismatchError` naming the token path and the level.
- `transient`: a new instance on every resolve, owned by the resolving scope.
- `value(v)`: a pre-built instance owned by the app scope, recorded as created when the container
  is built, in bind order, before any factory runs.

A factory receives the resolver of the scope that owns the new instance (the app scope for a
singleton, the level's scope for `scoped`, the resolving scope for `transient`), so a longer-lived
service can never capture a shorter-lived one: a singleton that depends on a `request`-scoped token
fails with `ScopeMismatchError`.

`singleton` is kept distinct from `scoped("app")` in the API for readability; they behave the same.
*Why level-named scopes over anonymous nesting:* a project-scoped repository resolved inside a
request must get the project's instance, not a per-request one; naming the level makes that
explicit and checkable.

### D4. Scope hierarchy: a child must be strictly deeper
Levels are ordered `app` < `project` < `change` < `request`. `scope.createScope(level)` requires a
deeper level than the parent; skipping levels is allowed (the HTTP request scope is a child of the
app scope until project routes exist). A shallower or equal level throws `ScopeLevelError`.

### D5. Resolution is synchronous
Factories receive a `Resolver` and return the instance synchronously. Async set-up (opening and
migrating the store, creating the log directory) happens in the composition root before
`build()`, and the result is bound with `value`. *Why:* remote functions and `handle` resolve
services on every request; a sync `resolve` keeps call sites simple, keeps lazy creation free of
races (two concurrent async resolves of one singleton), and matches what the current adapters need.
If a later adapter genuinely needs async start-up, it is created before `build()` the same way.

### D6. Errors carry the token path
The resolver keeps the stack of tokens being resolved. `MissingBindingError` and `CycleError`
expose `path: readonly string[]` and format it as `"A" → "B" → "C"`; a cycle repeats the first
token at the end. `ScopeMismatchError` uses the same path. Resolving from a disposed scope throws
`ScopeDisposedError`. All extend `DiError`.

### D7. Disposal
A binding may declare `dispose(instance)` (sync or async). Each scope records instances in creation
order. `scope.dispose()` first disposes its live child scopes (newest first), then its own
instances in reverse creation order, awaiting each. A failing disposer does not stop the others;
after all ran, the errors are thrown together as an `AggregateError`. `dispose()` is idempotent
(a second call returns the first call's promise) and scopes implement `Symbol.asyncDispose`.
Because the store is bound with `value` first, it is the oldest instance and closes last.

### D8. Composition root split into adapter creation and pure wiring
In `apps/web/src/lib/server/composition/`:
- `tokens.ts`: the app tokens (`StoreToken`, `ClockToken`, `IdGeneratorToken`, `LoggerToken`,
  `TracerToken`) and the composed `AppDatabase` type (`OutboxTables` for now; later changes extend
  it and the migration list).
- `wire.ts`: `wireApp(adapters: AppAdapters): Scope` binds already-built adapters and returns the app
  scope; no I/O, no `AppConfig`.
- `compose.ts`: `composeApp(config: AppConfig): Promise<Scope>` creates the real adapters from
  `config` (open the store at `storage.databasePath` with `storage.busyTimeoutMs`, run migrations,
  create the file logger at `<dataDir>/logs` with `log.level`, `systemClock`, `systemIdGenerator`,
  the no-op tracer) and calls `wireApp`. If any step fails, adapters already created are closed and
  the error is rethrown.
- `request.ts`: `createHandle(getApp)`, the `Handle` that opens a request scope.
- `app-holder.ts`: `installApp(scope)` / `currentApp()`, the slot `handle` reads. The slot is
  `globalThis[Symbol.for("livespec.app")]`, not a module variable, because the adapter bundles the
  entry (`main.ts`) and the SvelteKit server separately, so the module may exist twice.

Tests call `wireApp` with `ManualClock`, `SequentialIdGenerator`, `noopLogger`, `noopTracer` and
`createTestStore`. *Why the split:* the wiring is the part later changes extend and the part worth
testing quickly; I/O stays in one small function.

### D9. Daemon owns the app container's lifetime
`DaemonDeps` gains `compose(config): Promise<Scope>`. `serveFresh` composes after the instance is
acquired and before listening, installs the scope for `handle`, and gives `createShutdown` a
late-bound dispose that awaits the pending compose: `dispose: async () => (await composing)?.dispose()`
(shutdown and signal handlers exist before compose runs). A signal during compose therefore lets
shutdown wait for the scope and dispose it; `serveFresh` then just returns without releasing the
instance a second time. A failure of `listen` or `record` after compose disposes the scope before
releasing the instance. A compose failure releases the instance, prints the error and exits 1; no port is
bound. `createShutdown` gets a `dispose` step that runs after `hooks.run` and before
`sveltekit:shutdown`; a failing dispose is logged and shutdown continues to exit 0. A second
invocation that finds a running instance never composes, so it never opens the database.
*Why not a shutdown hook:* see brainstorm Alternative C.

### D10. Request scope in `handle`, read from `event.locals`
`apps/web/src/hooks.server.ts` exports `handle = createHandle(appOrDev)`. For each request it
creates `app.createScope("request")`, sets `event.locals.scope`, awaits `resolve(event)` and
disposes the scope in `finally`. `app.d.ts` declares `App.Locals { scope: Scope }`. Remote functions
call `getRequestEvent().locals.scope.resolve(Token)`. Under `vite dev` the daemon entry does not
run, so when `dev` (`$app/env` in SvelteKit 3.5) is true and no app is installed, `handle` composes once
from `loadAppConfig({ ...readProcessInput(), argv: [] })` on the first request (the dev server's
own argv, such as `dev`, is not livespec's) and caches the promise (no instance
lock, no disposal on exit). The promise is cached on `globalThis` next to the app slot, so a hot
reload of `hooks.server.ts` does not open a second database. `composeApp` is loaded with a dynamic
`import()` inside that branch, and the dev script becomes `bun --bun vite dev` because the store
needs `bun:sqlite`. Outside dev, a missing app is a wiring bug: `handle` throws, and
SvelteKit answers 500. *Caveat:* a streamed body
outlives `resolve(event)`; request-scoped services must not be used from a stream after the handler
returns (none exist yet).

### D11. `Logger` and `Tracer` ports
In `@livespec/contracts` (plain types, no imports beyond the package):
- `LogLevel = "debug" | "info" | "warn" | "error"` (`@livespec/config` re-exports this type instead
  of declaring its own); `LogFields = Readonly<Record<string, unknown>>`.
- `Logger`: `debug|info|warn|error(message, fields?)` and `child(fields): Logger` (fields merged into
  every entry). Logging never throws to the caller.
- `Tracer`: `span(name, fn, attributes?)` runs `fn(span)` and returns its result (sync or promise),
  ending the span when `fn` returns or settles; errors are recorded and rethrown. `Span` has
  `setAttribute(key, value)` and `recordError(error)`.
- `noopLogger` and `noopTracer` in `ports/*/fake.ts`, exported from `fakes` and re-exported from
  `system` (the production default until `observability` binds a real tracer, so the composition
  root never imports `fakes`).
- `describeLoggerContract` and `describeTracerContract` in `testing`: logging at every level with
  arbitrary fields (including errors and cycles) does not throw; `child` returns a logger; `span`
  returns sync and async results, rethrows sync errors and rejects with async errors.

### D12. `@livespec/logging` file logger
New package `packages/logging`: `createFileLogger({ dir, level, clock, maxBytes?, maxFiles?,
onError? }): FileLogger` where `FileLogger extends Logger` adds `close()`.
- Creating the logger creates `<dir>` (0700) and an empty `livespec.log` (0600) when missing, so the
  file exists from start-up whatever the level.
- Writes to `<dir>/livespec.log`, one JSON object per line:
  `{"time": ISO-8601, "level", "msg", ...childFields, ...fields}`; `Error` values become
  `{ name, message, stack }`; values that cannot be serialized become `"[unserializable]"`.
- Entries below `level` are dropped.
- Synchronous appends (`appendFileSync`): low volume, and a crash never loses written lines.
- Rotation by size: before a write that would exceed `maxBytes` (default 10 MiB), rename
  `livespec.log` → `livespec.1.log`, shifting older files up to `maxFiles` (default 5) and deleting
  the oldest. An entry larger than `maxBytes` is written alone to a freshly rotated file.
- Directory created with mode 0700, files with mode 0600 (log lines may hold paths and ids).
- A write or rotation failure calls `onError` on every failure and is otherwise swallowed: logging
  never throws. The composition root passes a reporter that prints the first failure to stderr and
  ignores the rest.
- Time comes from the injected `Clock`.
*Why a package over a file under `apps/web`:* it is an adapter with its own tests and will be reused
by `observability` alongside the Sentry sink.

### D13. `openStore` takes options
`openStore(path, { busyTimeoutMs } = {})`; omitted → 5000. Values below 5000 throw a `RangeError`
(the `sqlite-store` requirement keeps "at least 5000 ms"). Existing callers keep compiling.

### D14. Invariant: only the app imports `@livespec/di`
A repository test scans `packages/*/src` and every `packages/*/package.json`: outside `packages/di`
no module imports `@livespec/di` and no package declares it. `apps/web` may. Domain and adapter
packages therefore never see the container; the guard mirrors `contracts-guard.test.ts`.

### D15. Package conventions
`packages/di` follows `packages/sample` (exact name `@livespec/di`, `src/index.ts`, license field,
no dependencies). `apps/web/package.json` adds workspace dependencies on `@livespec/di`,
`@livespec/contracts`, `@livespec/store`, `@livespec/logging`. No third-party dependency is added.
The `bun build --compile` executable test (`tests/web/executable.test.ts`) already exercises the
compiled path; it gains an assertion that a started executable creates `<data dir>/livespec.db` and
`<data dir>/logs/livespec.log`.

## Risks / Trade-offs

- [Sync resolution blocks async factories] → async set-up happens before `build()` (D5); revisit
  only if an adapter cannot be built eagerly.
- [Module-level app holder is global state] → only `handle` reads it, the daemon writes it once;
  tests use `createHandle(getApp)` with an explicit getter.
- [Dev mode composes without the instance lock and never disposes] → acceptable for development;
  documented in D10. Two dev servers on one data dir can contend for the SQLite file.
- [Streaming responses outlive the request scope] → documented in D10; no request-scoped service
  exists yet.
- [Sync log appends add latency] → volume is low; rotation and size are bounded; the async path can
  replace it behind the same port later.
- [Container disposal failure at shutdown] → logged; the process still removes the instance file
  and exits 0, matching how hook failures are handled.

- [The `domain-contracts` Purpose line lists ports without `Logger`/`Tracer`] → update it when the
  deltas are synced at archive.

## Migration Plan

No data migration. The first start after this change creates `livespec.db` (with the outbox
migration) and `logs/` in the data directory. Rollback is reverting the change; the created files
are harmless to older builds.

## Open Questions

None.
