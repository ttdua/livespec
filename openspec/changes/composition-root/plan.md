# Composition Root Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`composition-root`, `app-daemon`, `domain-contracts`) and `design.md` (decisions D1–D15).

**Goal:** A typed DI container (`@livespec/di`) and one composition root in `apps/web` that wires the store, clock, id generator, logger and tracer from `AppConfig`, with a request scope per HTTP request and container disposal after the shutdown hooks.

**Architecture:** `@livespec/di` is a dependency-free registry → frozen app `Scope` with level-named child scopes and reverse-order disposal. `@livespec/contracts` gains `Logger`/`Tracer` ports and no-ops; `@livespec/logging` is the JSON-lines file adapter. The composition root splits pure wiring (`wireApp`) from adapter creation (`composeApp`); the daemon composes after the instance lock and disposes after the hooks; `hooks.server.ts` opens a request scope per request.

**Tech Stack:** Bun 1.4 (`bun test`, `bun:sqlite`), TypeScript strict, Kysely, SvelteKit 3 (`handle`, remote functions), oxlint/oxfmt.

## Global Constraints

- Bun only; dependencies pinned exactly; workspace deps as `workspace:*`; every `package.json` has `"license": "SEE LICENSE IN LICENSE.md"`, `"private": true`, `"type": "module"`.
- No new third-party dependency. `@livespec/di` and `@livespec/contracts` declare no `dependencies`.
- No decorators, no `reflect-metadata`.
- `@livespec/contracts` non-test modules outside `system/` import only package-relative modules and never read time/randomness (`tests/repo/contracts-guard.test.ts`).
- Outside `packages/config`, no shipped module reads `process.env`/`argv` (`tests/repo/config-env.test.ts`).
- Use `#lib/...` imports in `apps/web` (not `$lib`).
- English for code, comments, commits; Conventional Commits (`feat(di): …`).
- Each task ends green on `bun run typecheck && bun run lint && bun run format:check && bun test <its tests>`; Task 8 runs the full `bun run check`.

## Review Focus

1. **Longer-lived service capturing a request-scoped one**: a singleton depending on a `request` token must fail, not silently hold a disposed object. Task 2 adds `singleton depending on a request-scoped token fails`.
2. **Concurrent requests sharing app singletons**: two requests resolving a lazy singleton at the same time must get one instance. Resolution is synchronous (D5), so this holds by construction; Task 2 adds `singleton created once across many request scopes`.
3. **Dispose while a request is still open at shutdown**: app disposal must dispose the open request scope first, not crash. Task 2 adds `app dispose disposes open child scopes first`.
4. **Store path in a missing directory or unwritable data dir**: compose must reject with the SQLite error and leave no open handles. Task 5 adds `compose rejects when databasePath directory is missing`.
5. **Log entry with a huge or circular field**: the logger must still write one line and not throw. Task 3 adds `circular field written as [unserializable]`.
6. **A handler that throws inside `handle`**: the request scope must still be disposed and the error must reach SvelteKit unchanged. Task 7 adds `disposes the scope when resolve throws`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `Token<T>` | new | `interface Token<T> { readonly name: string; readonly __type?: T }` (phantom; compared by identity) | public (`@livespec/di`) |
| `token` | new | `function token<T>(name: string): Token<T>` (returns a frozen object) | public |
| `ScopeLevel` | new | `type ScopeLevel = "app" \| "project" \| "change" \| "request"`; order `app < project < change < request` | public |
| `Resolver` | new | `interface Resolver { resolve<T>(token: Token<T>): T }` | public |
| `Disposer<T>` | new | `type Disposer<T> = (instance: T) => void \| Promise<void>` | public |
| `Binding<T>` | new | `{ kind: "singleton"; factory: (r: Resolver) => T; dispose?: Disposer<T> } \| { kind: "scoped"; level: ScopeLevel; factory: (r: Resolver) => T; dispose?: Disposer<T> } \| { kind: "transient"; factory: (r: Resolver) => T; dispose?: Disposer<T> } \| { kind: "value"; value: T; dispose?: Disposer<T> }` | public |
| binding helpers | new | `singleton<T>(factory, opts?: { dispose?: Disposer<T> }): Binding<T>`; `scoped<T>(level, factory, opts?)`; `transient<T>(factory, opts?)`; `value<T>(v, opts?)` | public |
| `Registry` | new | `interface Registry { bind<T>(token: Token<T>, binding: Binding<T>): Registry; build(): Scope }`; `function createRegistry(): Registry`; `bind` after `build` throws `RegistryFrozenError` | public |
| `Scope` | new | `interface Scope extends Resolver, AsyncDisposable { readonly level: ScopeLevel; createScope(level: ScopeLevel): Scope; dispose(): Promise<void> }` | public |
| DI errors | new | `class DiError extends Error`; subclasses `DuplicateBindingError(token)`, `RegistryFrozenError`, `MissingBindingError`, `CycleError`, `ScopeMismatchError` (each `readonly path: readonly string[]`, message `` `… ${path.map(n => `"${n}"`).join(" → ")}` ``; mismatch also `level`), `ScopeLevelError(parent, child)`, `ScopeDisposedError(level)` | public |
| `LogLevel` (contracts) | new | `type LogLevel = "debug" \| "info" \| "warn" \| "error"` | public (`@livespec/contracts`) |
| `LogLevel` (config) | modified | `export type { LogLevel } from "@livespec/contracts"` replaces the local declaration in `packages/config/src/app-config.ts` (same union) | public (`@livespec/config`) |
| `LogFields` | new | `type LogFields = Readonly<Record<string, unknown>>` | public |
| `Logger` | new | `interface Logger { debug(msg: string, fields?: LogFields): void; info(…): void; warn(…): void; error(…): void; child(fields: LogFields): Logger }` | public |
| `Span` | new | `interface Span { setAttribute(key: string, value: string \| number \| boolean): void; recordError(error: unknown): void }` | public |
| `SpanAttributes` | new | `type SpanAttributes = Readonly<Record<string, string \| number \| boolean>>` | public |
| `Tracer` | new | `interface Tracer { span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T }` (when `T` is a promise, the span ends on settle; the same promise is returned) | public |
| `noopLogger`, `noopTracer` | new | `const noopLogger: Logger`; `const noopTracer: Tracer`; in `fakes`, re-exported by `system` | public |
| `describeLoggerContract`, `describeTracerContract` | new | `(label: string, setup: () => { logger: Logger } \| Promise<{ logger: Logger }>)`; tracer: `{ tracer: Tracer }` | public (`testing`) |
| `FileLoggerOptions` | new | `{ dir: string; level: LogLevel; clock: Clock; maxBytes?: number /* 10 * 1024 * 1024 */; maxFiles?: number /* 5 */; onError?: (error: unknown) => void }` | public (`@livespec/logging`) |
| `FileLogger`, `createFileLogger` | new | `interface FileLogger extends Logger { close(): void }`; `function createFileLogger(o: FileLoggerOptions): FileLogger` (sync; throws if `dir` cannot be created) | public |
| Log line format | new | one JSON object per line in `<dir>/livespec.log`: `{"time": ISO-8601, "level": LogLevel, "msg": string, ...childFields, ...fields}`; `Error` → `{ name, message, stack }`; unserializable value → `"[unserializable]"`; rotated files `livespec.<n>.log`, n = 1..maxFiles | public (file format) |
| `openStore` | modified | `function openStore<DB>(path: string, options?: { busyTimeoutMs?: number }): Kysely<DB>`; default 5000, `< 5000` → `RangeError` | public (`@livespec/store`) |
| `AppDatabase` | new | `type AppDatabase = OutboxTables` (`composition/tokens.ts`) | internal |
| App tokens | new | `Store = ReturnType<typeof openStore<AppDatabase>>` (structurally `Kysely<AppDatabase>`; alias keeps `apps/web` free of a direct `kysely` dependency, see apply.md Contract deviations); `StoreToken: Token<Store>`, `ClockToken: Token<Clock>`, `IdGeneratorToken: Token<IdGenerator>`, `LoggerToken: Token<Logger>`, `TracerToken: Token<Tracer>` | internal (apps/web) |
| `AppAdapters`, `wireApp` | new | `interface AppAdapters { store: Store; clock: Clock; ids: IdGenerator; logger: Logger & { close?(): void }; tracer: Tracer }`; `function wireApp(a: AppAdapters): Scope` | internal |
| `composeApp` | new | `function composeApp(config: AppConfig, deps?: { err?: (m: string) => void }): Promise<Scope>` | internal |
| `RequestEventLike` | new | `interface RequestEventLike { locals: { scope?: Scope } }` (`composition/request.ts`; keeps the file independent of `App.Locals` under root `tsc`) | internal |
| app holder | new | `installApp(scope: Scope): void`; `currentApp(): Scope \| undefined`; stored at `globalThis[Symbol.for("livespec.app")]` | internal |
| `createHandle` | new | `function createHandle(getApp: () => Scope \| Promise<Scope>): <E extends RequestEventLike, R>(input: { event: E; resolve: (event: E) => R \| Promise<R> }) => Promise<R>`; `hooks.server.ts` exports it as kit's `Handle` | internal |
| `App.Locals` | new | `declare global { namespace App { interface Locals { scope: import("@livespec/di").Scope } } } export {};` in `apps/web/src/app.d.ts` | internal |
| SvelteKit imports | deviation | `dev` from `$app/env` and `Handle` from `@sveltejs/kit/hooks` (SvelteKit 3.5 has no `$app/environment` and no `Handle` export from `@sveltejs/kit`; verified in `@sveltejs/kit@3.5.0` `types/index.d.ts` and `package.json` exports) | internal |
| web `dev` script | modified | `"dev": "bun --bun vite dev"` in `apps/web/package.json` | internal |
| `ShutdownDeps.dispose` | modified | `dispose?: () => Promise<void>`; runs after hooks, before `sveltekit:shutdown` | internal |
| `DaemonDeps.compose` | modified | `compose: (config: AppConfig) => Promise<Scope>`; required | internal |

---

## Task 1: Logger and Tracer ports — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `packages/contracts/src/ports/logger/{port.ts,fake.ts,fake.test.ts}`, `packages/contracts/src/ports/tracer/{port.ts,fake.ts,fake.test.ts}`, `packages/contracts/src/testing/{logger.ts,tracer.ts}`
- Modify: `packages/contracts/src/index.ts`, `packages/contracts/src/fakes/index.ts`, `packages/contracts/src/testing/index.ts`, `packages/contracts/src/system/index.ts`, `tests/repo/contracts-entries.test.ts`, `packages/config/src/app-config.ts` (re-export `LogLevel`)

**Interfaces:** Produces `Logger`, `LogLevel`, `LogFields`, `Tracer`, `Span`, `SpanAttributes`, `noopLogger`, `noopTracer`, `describeLoggerContract`, `describeTracerContract` (see Contracts).

- [ ] **Step 1: Write the suites** in `testing/logger.ts`: `describe("Logger contract: <label>")` with tests `logging never throws` (calls `debug/info/warn/error` with `{ err: new Error("x"), u: undefined, self }` where `self.self = self`, `expect(() => …).not.toThrow()`), and `child logger never throws` (same on `logger.child({ module: "x" })`). `testing/tracer.ts`: `span returns a sync result` (`expect(tracer.span("a", () => 1)).toBe(1)`), `span resolves an async result` (`await expect(tracer.span("b", async () => 2)).resolves.toBe(2)`), `span rethrows a sync error` (same `Error` instance via `toThrow(e)`), `span rejects with an async error` (`rejects.toBe(e)`), `span exposes setAttribute and recordError` (calling them inside `fn` does not throw).
- [ ] **Step 2: Write `fake.test.ts`** for each port calling the suite with `noopLogger` / `noopTracer`. Run `bun test packages/contracts/src/ports/logger packages/contracts/src/ports/tracer`; expect FAIL (modules missing).
- [ ] **Step 3: Implement ports and no-ops** per Contracts; `noopTracer.span` calls `fn(noopSpan)` and returns its result unchanged. Export from `index.ts`, `fakes/index.ts`, `testing/index.ts`; `system/index.ts` adds `export { noopLogger } from "../ports/logger/fake.ts"` and the same for the tracer.
- [ ] **Step 4: Extend `tests/repo/contracts-entries.test.ts`**: import `noopLogger`, `noopTracer` from `@livespec/contracts/system` and run `describeLoggerContract("entries", …)`, `describeTracerContract("entries", …)`.
- [ ] **Step 4b: Single `LogLevel`**: in `packages/config/src/app-config.ts` replace the local `LogLevel` declaration with `import type { LogLevel } from "@livespec/contracts"` plus `export type { LogLevel }`; `packages/config/src/index.ts` keeps exporting it.
- [ ] **Step 5: Run** `bun test packages/contracts packages/config tests/repo/contracts-guard.test.ts tests/repo/contracts-entries.test.ts`; expect PASS. Run `bun run typecheck && bun run lint && bun run format:check`.
- [ ] **Step 6: Commit** `feat(contracts): add Logger and Tracer ports with no-op fakes`.

---

## Task 2: `@livespec/di` — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `packages/di/package.json`, `packages/di/README.md`, `packages/di/src/index.ts`, `packages/di/src/token.ts`, `packages/di/src/binding.ts`, `packages/di/src/errors.ts`, `packages/di/src/registry.ts`, `packages/di/src/scope.ts`, `packages/di/src/disposal.ts`, tests `packages/di/src/{registry,lifetimes,scopes,errors,disposal}.test.ts`

**Interfaces:** Produces every `@livespec/di` entry in Contracts. One responsibility per file: `token.ts` (tokens), `binding.ts` (binding helpers), `errors.ts`, `registry.ts` (collect and freeze), `scope.ts` (resolution, caches, scope tree), `disposal.ts` (owned-instance ledger: record in creation order, dispose in reverse, aggregate failures, idempotent promise).

- [ ] **Step 1: Scaffold** `packages/di` from `packages/sample` (name `@livespec/di`, `exports: { ".": "./src/index.ts" }`, no dependencies); delete the sample `add` code; `bun install`.
- [ ] **Step 2: Failing tests `registry.test.ts`**: `resolve returns the bound value with its type` (`const Greeting = token<string>("Greeting")`; bind `value("hi")`; `const s: string = app.resolve(Greeting)`; `toBe("hi")`); `duplicate binding is rejected` (second `bind(Clock, …)` throws `DuplicateBindingError` with message containing `"Clock"`); `built container accepts no bindings` (after `build()`, `bind` throws `RegistryFrozenError`).
- [ ] **Step 3: Failing tests `lifetimes.test.ts`**: `singleton is shared` (app + two request scopes → same instance, factory called once); `singleton created once across many request scopes` (50 scopes, counter 1); `scoped service is one instance per scope` (request A twice same, B different); `scoped service is shared by descendants` (`project` scoped, two `request` children of the same project → same); `transient is new every time`; `singleton depending on a request-scoped token fails` (`ScopeMismatchError` when resolved from a request scope); `factories are lazy` (built, never resolved → factory count 0); `values are created at build in bind order` (checked through disposal order in Step 6).
- [ ] **Step 4: Failing tests `scopes.test.ts` and `errors.test.ts`**: `request directly under the app` resolves app singletons; `invalid child level is rejected` (`change` → `createScope("project")` throws `ScopeLevelError`, message contains `change` and `project`); `scoped service outside its level fails` (`change`-scoped from `app.createScope("request")` throws `ScopeMismatchError`, `level === "change"`, `path` includes the token name); `unbound token deep in the graph` (`Service→Repo→Store`, `path` `["Service","Repo","Store"]`, message contains `"Service" → "Repo" → "Store"`); `cycle is reported with its path` (`A→B→A`, `path` `["A","B","A"]`, `CycleError`); `disposed scope refuses to resolve` (`ScopeDisposedError`).
- [ ] **Step 5: Run** `bun test packages/di`; expect FAIL.
- [ ] **Step 6: Failing tests `disposal.test.ts`**: `reverse order` (`a,b,c` with async disposers that record start/end; order `c,b,a`, each end before next start); `values are disposed after lazily created instances`; `owner scope disposes a scoped instance` (project-scoped resolved via request; request dispose → not disposed; project dispose → disposed); `children before parent` and `app dispose disposes open child scopes first`; `a failing disposer does not stop the others` (b throws; a still runs; rejects with `AggregateError` whose `errors` contains b's error); `idempotent disposal` (two `dispose()` calls, each disposer once, same promise); `await using` works through `Symbol.asyncDispose`.
- [ ] **Step 7: Implement** per Contracts and design D1–D7. `scope.ts` keeps a per-scope `Map<Token, unknown>` cache and a `DisposalLedger` from `disposal.ts`; each factory gets the owning scope's resolver (sharing the current path stack); resolution carries a `path: Token[]` stack (cycle when the token is already on it). Singletons/values cache and own in the root; `scoped(level)` walks `parent` links to the nearest scope with that level; transients own in the resolving scope. Children register in the parent's `children` set and remove themselves on dispose.
- [ ] **Step 8: Run** `bun test packages/di`; expect PASS. Typecheck, lint, format.
- [ ] **Step 9: README** `packages/di/README.md`: purpose, the API table from Contracts (names only), a 15-line example (registry → build → request scope → dispose), and the rule "only `apps/web` imports this package".
- [ ] **Step 10: Commit** `feat(di): typed DI container with scopes and reverse-order disposal`.

---

## Task 3: `@livespec/logging` file logger — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/logging/package.json`, `packages/logging/README.md`, `packages/logging/src/index.ts`, `packages/logging/src/file-logger.ts`, `packages/logging/src/format.ts` (entry → JSON line), `packages/logging/src/rotation.ts` (size check and shifting), tests `packages/logging/src/{file-logger,format,rotation}.test.ts`

**Interfaces:** Consumes `Logger`, `LogLevel`, `LogFields`, `Clock`, `describeLoggerContract`, `ManualClock`. Produces `createFileLogger`, `FileLogger`, `FileLoggerOptions`.

- [ ] **Step 1: Scaffold** `packages/logging` (`@livespec/logging`, `dependencies: { "@livespec/contracts": "workspace:*" }`); `bun install`.
- [ ] **Step 2: Failing tests `format.test.ts`**: `JSON line with fields` (time `2026-01-01T00:00:00Z`, child `{ module: "store" }`, `info("opened", { path: "/x" })` → `JSON.parse` equals `{ time: "2026-01-01T00:00:00.000Z", level: "info", msg: "opened", module: "store", path: "/x" }`); `error values keep name, message and stack`; `circular field written as [unserializable]`.
- [ ] **Step 3: Failing tests `file-logger.test.ts`** (temp dir via `mkdtemp`): `files created on start with private modes` (`stat(dir).mode & 0o777 === 0o700`, `livespec.log` empty and `0o600`); `level filtering` (level `warn`: `info` dropped, `error` written); `write failure does not throw` (after creation, `rm livespec.log` and `mkdir livespec.log` so the append fails with `EISDIR` even as root; log returns; `onError` called with an `Error`); `close stops writing`; `describeLoggerContract("file logger", …)`.
- [ ] **Step 4: Failing tests `rotation.test.ts`**: `size-based rotation` (`maxBytes: 1024`, `maxFiles: 2`, write > 3 KiB → `livespec.log`, `.1.log`, `.2.log` exist, no `.3.log`, all ≤ 1024 bytes); `oversized entry` (one small entry, then a 2 KiB entry → `.1.log` holds the small entry, `livespec.log` holds only the 2 KiB line, both `0o600`); `empty file is not rotated for an oversized entry`.
- [ ] **Step 5: Run** `bun test packages/logging`; expect FAIL.
- [ ] **Step 6: Implement**: `mkdirSync(dir, { recursive: true, mode: 0o700 })` + `chmodSync`; open/append with `appendFileSync(path, line, { mode: 0o600 })`; track current size from `statSync` at start; before append, if `size > 0 && size + bytes > maxBytes` rotate (`unlink` `.maxFiles`, rename `.n` → `.n+1` descending, `livespec.log` → `.1.log`, create new file 0600). Wrap write+rotate in try/catch → `onError?.(error)`. Levels ordered `debug < info < warn < error`.
- [ ] **Step 7: Run** `bun test packages/logging`; expect PASS. Typecheck, lint, format.
- [ ] **Step 8: README** with options, defaults (10 MiB, 5 files), line format.
- [ ] **Step 9: Commit** `feat(logging): JSON-lines file logger with size rotation`.

---

## Task 4: Configurable busy timeout — implements 4

**Covers:** 4.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/store/src/connection.ts`, `packages/store/src/connection.test.ts`

**Interfaces:** Produces modified `openStore` (Contracts).

- [ ] **Step 1: Failing tests** in `connection.test.ts`: `busy timeout from options` (`openStore(path, { busyTimeoutMs: 7000 })` → `pragma busy_timeout` returns 7000); `busy timeout defaults to 5000`; `busy timeout below 5000 is rejected` (`4999` → throws `RangeError`, no file handle left open).
- [ ] **Step 2: Run** `bun test packages/store/src/connection.test.ts`; expect FAIL.
- [ ] **Step 3: Implement** the options parameter; validate before `new Database`; use `` `pragma busy_timeout = ${ms}` `` (integer checked).
- [ ] **Step 4: Run** `bun test packages/store`; expect PASS. Typecheck, lint, format.
- [ ] **Step 5: Commit** `feat(store): take the busy timeout from the caller`.

---

## Task 5: Composition root — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5, 5.6
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2, Task 3, Task 4

**Files:**
- Create: `apps/web/src/lib/server/composition/{tokens.ts,wire.ts,compose.ts,app-holder.ts}`, `tests/web/composition/{wire.test.ts,compose.test.ts}`
- Modify: `apps/web/package.json`, `bun.lock`, root `package.json` (test devDependencies), `apps/web/src/main.ts` (temporary spike import, replaced in Task 6), possibly `apps/web/vite.config.ts` (only if the spike needs `bun:*` externalized)

**Interfaces:** Consumes Tasks 1–4. Produces `AppDatabase`, app tokens, `AppAdapters`, `wireApp`, `composeApp`, `installApp`, `currentApp`.

- [ ] **Step 1: Dependencies**: add `@livespec/di`, `@livespec/contracts`, `@livespec/store`, `@livespec/logging` as `workspace:*` to `apps/web/package.json` `devDependencies` (matching how `@livespec/config` is declared); add `@livespec/di`, `@livespec/store`, `@livespec/logging` as `workspace:*` to the root `devDependencies` (tests under `tests/` import them); `bun install`.
- [ ] **Step 2: Failing tests `wire.test.ts`** (with `createTestStore<AppDatabase>()`, `ManualClock`, `SequentialIdGenerator`, `noopLogger`, `noopTracer`): `container from fakes` (`resolve(ClockToken)` is the `ManualClock`; `resolve(IdGeneratorToken).next("change") === "change-1"`); `store is closed last` (logger stub with `close` recording `"logger"`, store wrapper recording `"store"` on `destroy`; after `app.dispose()` order is `["logger", "store"]`, and `selectFrom("store_effects")` rejects).
- [ ] **Step 3: Failing tests `compose.test.ts`** (temp data dir, `testAppConfig({ dataDir, storage: { databasePath: join(dataDir, "livespec.db") } })`): `container from AppConfig` (`livespec.db` exists, `store_effects` table exists, all five tokens resolve, `logs/livespec.log` exists); `settings reach the adapters` (`busyTimeoutMs: 7000`, `log.level: "warn"` → `pragma busy_timeout` = 7000; resolved `Logger` writes `warn` and not `info`); `failed build closes what was opened` (`logs` created as a regular file → `composeApp` rejects with the logger's error; `livespec.db` exists and `livespec.db-wal` and `livespec.db-shm` do not, because closing the last WAL connection removes them); `compose rejects when databasePath directory is missing`; `first log failure is printed once` (`deps.err` collects; two failing writes → one message).
- [ ] **Step 4: Run** `bun test tests/web/composition`; expect FAIL.
- [ ] **Step 5: Implement** `tokens.ts`, `wire.ts` (bind store first as `value(store, { dispose: (db) => db.destroy() })`, then clock, ids, logger `value(logger, { dispose: (l) => l.close?.() })`, tracer; `build()`), `compose.ts` (`openStore` → `migrateToLatest(db, [storeMigrations])` → `createFileLogger({ dir: join(config.dataDir, "logs"), level: config.log.level, clock: systemClock, onError })` → `wireApp`; on error `await store?.destroy()` and rethrow), `app-holder.ts` (Contracts).
- [ ] **Step 6: Run** `bun test tests/web/composition`; expect PASS. `bun run typecheck` (includes svelte-check), lint, format.
- [ ] **Step 6b: Bundling spike**: add `import { composeApp } from "#lib/server/composition/compose.ts"` and `void composeApp;` to `main.ts`, run `bun run build`; expect success with `bun:sqlite` left as an external import of the compiled server. If Rolldown cannot resolve `bun:*`, externalize it in `apps/web/vite.config.ts` (`ssr.external` / `build.rollupOptions.external`) and say so in the commit message.
- [ ] **Step 7: Commit** `feat(web): composition root wiring ports to adapters from AppConfig`.

---

## Task 6: Daemon owns the container — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Normal
**Blocked by:** Task 5

**Files:**
- Modify: `apps/web/src/lib/server/daemon/shutdown.ts`, `apps/web/src/lib/server/daemon/daemon.ts`, `apps/web/src/main.ts`, `tests/web/daemon/shutdown.test.ts`, `tests/web/daemon/daemon.test.ts`

**Interfaces:** Consumes `composeApp`, `installApp`, `Scope`. Produces `ShutdownDeps.dispose`, `DaemonDeps.compose`.

- [ ] **Step 1: Failing tests `shutdown.test.ts`**: `container is disposed after the hooks` (hooks `a`,`b` log; `dispose` logs `"dispose"`; a `sveltekit:shutdown` listener logs `"emit"`; order `…end:b, dispose, emit, cleanup`); `a failing disposal does not stop shutdown` (`dispose` rejects → `log:` line containing the message, `emit` and `cleanup` still run, exit code `0`). Existing tests unchanged.
- [ ] **Step 2: Failing tests `daemon.test.ts`** (`setup` gains `compose` default returning a fake scope that records `dispose`): `composes after acquire and before serve` (`calls.order` has `compose` before `serve`, instance file exists when compose runs); `second launch does not compose` (running instance → compose never called, exit 0); `compose failure → exit 1, instance released, no serve` (stderr contains the message, instance file removed, `calls.serve` empty); `SIGTERM disposes the container after hooks` (registered hook logs before dispose; exit 0); `signal during compose disposes the new container` (compose resolves after a signal → dispose recorded once, no serve, instance file removed, exit 0); `listen failure after compose disposes the container` (busy requested port → dispose recorded, instance released, exit 1).
- [ ] **Step 3: Run** `bun test tests/web/daemon`; expect FAIL.
- [ ] **Step 4: Implement**: `createShutdown` awaits `deps.dispose?.()` in try/catch after `hooks.run`. In `serveFresh`: declare `let composing: Promise<Scope> | undefined` before `createShutdown` and pass `dispose: async () => { await (await composing?.catch(() => undefined))?.dispose() }`; inside the existing `try`, first `composing = deps.compose(config)`, `const app = await composing`; if `stopping`, `return` (shutdown awaits `composing`, disposes it and releases the instance once); then `installApp(app)` and continue to `listen`. In the `catch`, dispose the composed scope (if any, ignoring its error) before `instance.release()`. `main.ts` replaces the Task 5 spike with `compose: composeApp`.
- [ ] **Step 5: Run** `bun test tests/web/daemon`; expect PASS. Typecheck, lint, format.
- [ ] **Step 6: Commit** `feat(app-daemon): build the app container at start and dispose it after the hooks`.

---

## Task 7: Request scope and container invariant — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Normal
**Blocked by:** Task 5

**Files:**
- Create: `apps/web/src/lib/server/composition/request.ts`, `apps/web/src/hooks.server.ts`, `apps/web/src/app.d.ts`, `tests/web/composition/request.test.ts`, `tests/repo/di-guard.test.ts`
- Modify: `apps/web/package.json` (`dev` script)

**Interfaces:** Consumes `Scope`, `currentApp`, `composeApp`, `loadAppConfig`, `readProcessInput`. Produces `createHandle`, `App.Locals`.

- [ ] **Step 1: Failing tests `request.test.ts`** (app scope from `createRegistry()` with a `scoped("request", …)` binding that has a recording disposer; fake `event = { locals: {} }`): `request service resolves through locals` (inside `resolve`, `event.locals.scope.resolve(T)` returns an instance created for that request); `request scope disposed after the response`; `disposes the scope when resolve throws` (rejects with the same error, disposer ran); `scopes are not shared between requests`.
- [ ] **Step 2: Failing tests `di-guard.test.ts`** mirroring `contracts-guard.test.ts` (reuse `stripComments`, `ROOT`): `findDiViolations(files, manifests)`; `invariant holds on the repository`; `a violation is reported` (`packages/store/src/x.ts` importing `@livespec/di` → reports its path); `a declared dependency is reported` (`packages/store/package.json` with `@livespec/di` → reports the manifest path); `packages/di itself and apps/web are allowed`; `packages/di declares no dependencies` (manifest has no `dependencies` entries and name `@livespec/di`).
- [ ] **Step 3: Run** `bun test tests/web/composition/request.test.ts tests/repo/di-guard.test.ts`; expect FAIL.
- [ ] **Step 4: Implement** `createHandle` per design D10 and Contracts, typed on `RequestEventLike` so `request.ts` needs no `App.Locals` under root `tsc`: `const scope = (await getApp()).createScope("request"); event.locals.scope = scope; try { return await resolve(event) } finally { await scope.dispose() }`. `hooks.server.ts`: `export const handle: Handle = createHandle(appOrDev)`; `appOrDev()` returns `currentApp()`; if undefined and `dev` (`$app/env`; was `$app/environment`, which SvelteKit 3.5 does not provide), it keeps one pending promise at `globalThis[Symbol.for("livespec.app.dev")]` that runs `const { composeApp } = await import("#lib/server/composition/compose.ts")` and composes from `loadAppConfig({ ...readProcessInput(), argv: [] })` (the dev server's own argv such as `dev` would fail strict parsing); otherwise it throws `Error("App container is not installed")`. `app.d.ts` per Contracts. Change the `dev` script to `bun --bun vite dev`. `di-guard.test.ts` scans `packages/*/src/**/*.ts` (static, `import type`, side-effect, dynamic and `require` specifiers, as in `contracts-guard.test.ts`) and the `dependencies`, `devDependencies`, `peerDependencies` and `optionalDependencies` of every `packages/*/package.json`.
- [ ] **Step 5: Run** the two test files plus `tests/repo/config-env.test.ts`; expect PASS. `bun run typecheck`, lint, format.
- [ ] **Step 6: Commit** `feat(web): request scope per HTTP request and @livespec/di import guard`.

---

## Task 8: End-to-end check — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Normal
**Blocked by:** Task 6, Task 7

**Files:**
- Modify: `tests/web/executable.test.ts`

**Interfaces:** Consumes the built executable.

- [ ] **Step 1: Failing tests** in `executable.test.ts`: `first start creates the database and log` (after `start()`, `<data>/livespec.db` and `<data>/logs/livespec.log` exist); `container failure stops start-up` (`LIVESPEC_STORAGE_DATABASE_PATH=<data>/missing/dir/x.db` → exit 1, stderr non-empty, no `instance.json`, nothing listening); `second launch does not open the database` (with the first instance running, a second `--no-open` launch with `LIVESPEC_STORAGE_DATABASE_PATH=<data>/missing/x.db` exits 0 within 5 s with empty stderr; composing would have failed with exit 1); existing `SIGTERM` test still passes.
- [ ] **Step 2: Run** `bun test tests/web/executable.test.ts`; expect FAIL, then PASS once Tasks 6–7 are merged (they are, by Blocked by); fix any wiring gap found.
- [ ] **Step 2b: Dev smoke**: run `bun run --filter @livespec/web dev` with `LIVESPEC_DATA_DIR=<tmp>`, request `/`, expect 200 and `<tmp>/livespec.db` created; stop the server.
- [ ] **Step 3: Run** `bun run check`; expect every step green.
- [ ] **Step 4: Commit** `test(web): executable builds the app container`.

---

## Scenario → test

**composition-root**
- Package has no dependencies → `tests/repo/di-guard.test.ts` › `packages/di declares no dependencies` (added in Task 7 Step 2)
- Container runs in the compiled executable → `tests/web/executable.test.ts` › `first start creates the database and log`
- Resolve returns the bound value with its type → `packages/di/src/registry.test.ts` › `resolve returns the bound value with its type` (plus `bun run typecheck`)
- Built container accepts no bindings → `registry.test.ts` › `built container accepts no bindings`
- Duplicate binding is rejected → `registry.test.ts` › `duplicate binding is rejected`
- Singleton is shared → `lifetimes.test.ts` › `singleton is shared`
- Scoped service is one instance per scope → `lifetimes.test.ts` › `scoped service is one instance per scope`
- Scoped service is shared by descendants → `lifetimes.test.ts` › `scoped service is shared by descendants`
- Transient is new every time → `lifetimes.test.ts` › `transient is new every time`
- Factories are lazy → `lifetimes.test.ts` › `factories are lazy`
- Request directly under the app → `scopes.test.ts` › `request directly under the app`
- Invalid child level is rejected → `scopes.test.ts` › `invalid child level is rejected`
- Scoped service outside its level fails → `scopes.test.ts` › `scoped service outside its level fails`
- Unbound token deep in the graph → `errors.test.ts` › `unbound token deep in the graph`
- Cycle is reported with its path → `errors.test.ts` › `cycle is reported with its path`
- Disposed scope refuses to resolve → `errors.test.ts` › `disposed scope refuses to resolve`
- Reverse order → `disposal.test.ts` › `reverse order`
- Values are disposed after lazily created instances → `disposal.test.ts` › `values are disposed after lazily created instances`
- Children before parent → `disposal.test.ts` › `children before parent`
- A failing disposer does not stop the others → `disposal.test.ts` › `a failing disposer does not stop the others`
- Idempotent disposal → `disposal.test.ts` › `idempotent disposal`
- Owner scope disposes a scoped instance → `disposal.test.ts` › `owner scope disposes a scoped instance`
- Container from AppConfig → `tests/web/composition/compose.test.ts` › `container from AppConfig`
- Settings reach the adapters → `compose.test.ts` › `settings reach the adapters`
- Store is closed last → `tests/web/composition/wire.test.ts` › `store is closed last`
- Container from fakes → `wire.test.ts` › `container from fakes`
- Failed build closes what was opened → `compose.test.ts` › `failed build closes what was opened`
- Request service resolves in a remote function → `tests/web/composition/request.test.ts` › `request service resolves through locals`
- Request scope disposed after the response → `request.test.ts` › `request scope disposed after the response` and `disposes the scope when resolve throws`
- Scopes are not shared between requests → `request.test.ts` › `scopes are not shared between requests`
- JSON line with fields → `packages/logging/src/format.test.ts` › `JSON line with fields`
- Level filtering → `file-logger.test.ts` › `level filtering`
- Write failure does not throw → `file-logger.test.ts` › `write failure does not throw`
- Files created on start with private modes → `file-logger.test.ts` › `files created on start with private modes`
- Size-based rotation → `rotation.test.ts` › `size-based rotation`
- Oversized entry → `rotation.test.ts` › `oversized entry`
- Invariant holds on the repository → `tests/repo/di-guard.test.ts` › `invariant holds on the repository`
- A violation is reported → `di-guard.test.ts` › `a violation is reported`
- A declared dependency is reported → `di-guard.test.ts` › `a declared dependency is reported`

**app-daemon**
- First start creates the database and log → `tests/web/executable.test.ts` › `first start creates the database and log`
- Second launch does not open the database → `tests/web/daemon/daemon.test.ts` › `second launch does not compose`; `executable.test.ts` › `second launch does not open the database`
- Container failure stops start-up → `daemon.test.ts` › `compose failure → exit 1, instance released, no serve`; `executable.test.ts` › `container failure stops start-up`
- Hooks run in registration order → existing `tests/web/daemon/shutdown.test.ts` test
- A failing hook does not stop the others → existing `shutdown.test.ts` test
- Container is disposed after the hooks → `shutdown.test.ts` › `container is disposed after the hooks`; `daemon.test.ts` › `SIGTERM disposes the container after hooks`; store-last via `wire.test.ts` › `store is closed last`
- A failing disposal does not stop shutdown → `shutdown.test.ts` › `a failing disposal does not stop shutdown`
- Second signal forces exit → existing `shutdown.test.ts` test
- Late registration fails → existing `shutdown.test.ts` test
- Signal stops the executable → existing `executable.test.ts` SIGTERM test

**domain-contracts**
- Logging never throws → `testing/logger.ts` › `logging never throws` (run by `ports/logger/fake.test.ts`, `contracts-entries.test.ts`, `file-logger.test.ts`)
- Child logger never throws → `testing/logger.ts` › `child logger never throws`
- Span returns sync and async results → `testing/tracer.ts` › `span returns a sync result`, `span resolves an async result`
- Errors pass through → `testing/tracer.ts` › `span rethrows a sync error`, `span rejects with an async error`
- Entry points resolve → `tests/repo/contracts-entries.test.ts` (extended in Task 1) and `bun run check`
- Every port has a suite run against its fake → `ports/logger/fake.test.ts`, `ports/tracer/fake.test.ts` plus existing suites
- Subjects carry adapter fixtures → existing contracts tests (unchanged; logger/tracer subjects need no fixtures)
- A broken fake fails its suite → existing `tests/repo/contracts-broken-fake.test.ts` (unchanged)
