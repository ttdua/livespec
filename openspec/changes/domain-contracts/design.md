## Context

`repo-scaffold` left a Bun workspace with one sample package (`packages/sample`: `src/index.ts`, colocated `*.test.ts`, `exports` pointing at TypeScript source, no build step) and a root `tsconfig.json` that type-checks `packages/*/src` strictly with `noUncheckedIndexedAccess` and `verbatimModuleSyntax`. `bun run check` runs typecheck, oxlint, oxfmt, `bun test` and the web build. There is no domain code yet. brainstorm.md fixes the approach (one package, separate entry points, suites parameterised by a factory); this document records how the package is built.

## Goals / Non-Goals

**Goals:**
- Port shapes that cover what the wave-2 and wave-3 briefs ask of each port, named in domain terms.
- Fakes with enough behaviour (state, failures, control hooks) to drive application-layer tests.
- One behavioural suite per port, runnable unchanged against a real adapter.

**Non-Goals:**
- Real adapters, except the standard-library `Clock` and `IdGenerator`, which have no other owner and are one line each.
- Aggregates, derived-status rules, decider rules, persistence, outbox, retries.

## Decisions

### D1. Layout: one folder per port

```text
packages/contracts/src/
  kernel/            result.ts, errors.ts, ids.ts, values.ts, records.ts
  ports/<port>/      port.ts (types + interface), fake.ts, fake.test.ts
  events/            catalog.ts (event types), port.ts (EventBus), fake.ts, fake.test.ts
  testing/<port>.ts  contract suite of one port (the only non-test modules importing bun:test)
  system/            clock.ts, id-generator.ts, system.test.ts
  index.ts           root entry: kernel, ports, events (types and pure helpers only)
  fakes/index.ts     entry `@livespec/contracts/fakes`
  testing/index.ts   entry `@livespec/contracts/testing`
  system/index.ts    entry `@livespec/contracts/system`
```

Why: a port and its fake change together, so they live together; each port is an independent unit of work. Suites live under `testing/` so that one folder holds every module allowed to import `bun:test`, which keeps the guard (D10) a path rule. The entry files are thin re-exports written last, so the per-port work does not touch shared files. Alternative (folders by kind: `ports/`, `fakes/`, `testing/`) spreads one port change across three folders.

### D2. Result and errors as plain values

`Result<T, E>` is a discriminated union on `ok`; every port method whose failure a valid caller can cause returns `Promise<Result<T, DomainError<Code>>>` with a per-port closed `Code` union. Only defects (a broken invariant inside an adapter) throw. Why: ddd-standards D5, and the orchestrator must branch on outcomes such as `conflict` or `rate-limited` without `try`/`catch`. Alternative (error classes and exceptions) hides the failure set from the type checker.

### D3. Ids are branded strings with a kind parameter

`Id<K>` is `string & { readonly [idBrand]: K }`; named aliases (`ChangeId = Id<"change">`) are exported. `parseId(kind, raw)` is the only way to brand an external string; it accepts 1–200 characters without whitespace or control characters (a defensive bound for ids that arrive through URLs, MCP arguments and forge text, not a business rule); `IdGenerator.next(kind)` brands generated ones. Why: no runtime cost, ids stay storable as TEXT, and mixing a `UnitId` into a `ChangeId` slot is a type error. Alternative (wrapper objects) needs mapping at every SQLite and JSON boundary.

### D4. Value types are `as const` arrays plus derived unions

Each value set is exported as a readonly array (ordered where order means something: `EFFORTS` low → max, `MODEL_TIERS` basic → frontier, `PRIORITIES` urgent → low) and a union type derived from it, with one generic guard `isOneOf(values, input)`. Why: the arrays give later changes iteration and validation at trust boundaries for free, and a test can compare the tag list to the approved list exactly.

### D5. Ports are vendor-neutral; adapters own translation

- `ForgePort` speaks of repositories, issues, labels, comments, pull requests, checks and squash merges. A repository is addressed by `RepoRef { host, owner, name }`; the adapter instance is already bound to one forge account, so the port does not carry tokens. The marker line is given to the adapter at construction and prepended to every body it writes (issue, comment, pull request), so no caller can forget it.
- `GitPort` speaks of clones, worktrees, branches, commits with trailers, merges, fast-forwards and pushes. Credentials are passed per call (`GitAuth`) and never persisted; `remoteUrl` never returns a token.
- `VerifyPort.run` takes a shell command line, a directory, a timeout, the secrets to redact and an optional `AbortSignal`, and resolves with one of `green`, `red` or `cannot-run`. Exit 127 is the shell's "command not found" and maps to `cannot-run`/`not-found`, so a missing tool never looks like a red test; a signal the port did not send counts as `red` (the command ran and failed). Background scheduling and memoisation stay in `verify-runner`.
- `DeciderPort` covers the four decisions the design names: session (model and effort), effort re-decision, build mode per unit, model scoring. Requests carry the eligible candidates and offered efforts; a successful answer always names an offered one.
- `AgentSessionPort` is a session-level view of ACP: create, resume, deliver an Input, set effort, interrupt, close, subscribe to updates. `deliver` steers a running turn or starts a turn on an idle session, and is idempotent per `InputId`.
- `UsagePort` stores and lists per-step usage records and deletes by cutoff; prices, aggregates and metrics belong to `usage-metrics`.
- `Clock.now()` returns a fresh `Date`; `IdGenerator.next(kind)` returns a unique id.

Why: the briefs of forge-github/gitea, repo-workspace, verify-runner, decider-system-one, session-pool and usage-metrics each list these operations; a port that mirrored a vendor API would force those changes to edit the port. Exact signatures are in the plan's Contracts section.

### D6. Domain events: one closed catalog, one envelope

Every event is `{ id: EventId, type, occurredAt: Date, projectId, payload }`, discriminated by `type`; `DomainEvent` is the union over the catalog and `EventOf<T>` picks one. The initial catalog holds only facts the approved design states (project added; Shaping opened and approved; change created, started, paused, resumed, interrupted, phase entered, abandoned, merged; request opened and answered; Verify finished; Input queued; session created and ended; checks changed on a pull request; durable doc version created). A change that needs another event adds it to the catalog in this package and to this capability's spec. `EventBus.publish(events)` delivers in order, awaiting each handler, and reports handler failures as a value without stopping delivery. Why: references-search, inputs and the UI SSE feed subscribe by type and need exhaustive `switch` checks. Alternative (open string types, or module augmentation) loses exhaustiveness and hides the catalog.

### D7. Contract suites are functions that register `bun:test` cases

`describe<Port>Contract(label, setup)` registers a `describe` block; `setup` is called before each test and returns a fresh subject: the port instance plus the fixtures that port needs (a seeded remote for git, commands with known behaviour for Verify, a writable repository and marker for the forge, a script hook for agent sessions). Why: real adapters differ only in how they create the subject; recorded-fixture adapters (forge-github, forge-gitea) and real-process adapters (git, Verify) can both supply it. `bun:test` ships with the runtime, so the "standard library only" criterion holds; only the `testing` entry imports it.

### D8. Fakes are deterministic and controllable

Fakes keep state in memory, generate ids with a counter (`<kind>-1`, `<kind>-2`, …) and take a `Clock` where they need time. Each fake exposes control hooks named after the situation they simulate (for example `InMemoryForge.setChecks`, `InMemoryGit.writeFile`, `ScriptedVerify.define`, `ScriptedAgentSession.finishTurn`, `ScriptedDecider.answerNext`, `ManualClock.advance`). Turns of the agent session fake stay running until `finishTurn`, so tests can steer them. The larger fakes (forge, git) are composed of small stores and pure helpers with their own tests. Why: application tests need to reach failure paths (conflict, red, timeout, invalid answer) without real infrastructure.

### D9. The fake git models snapshots, not a real object store

Each commit is an immutable map of path → content plus parents and message; branches belong to a clone and are shared by its worktrees, as in git; remotes are other in-memory repositories addressed by URL, and `fetch` updates remote-tracking refs `origin/<branch>`. Merge is three-way per path against the merge base: a path changed on both sides to different contents is a conflict, and the merge leaves the worktree unchanged. Why: the fake must reproduce the outcomes repo-workspace and units-and-evidence rely on (clean or dirty status, trailers, conflicts, fast-forward refusal) without shelling out. Line-level merging is not modelled; the contract suite only uses conflicts on whole files, which real git reports the same way.

### D10. Infrastructure-free guard as a repository test

A test under `tests/repo/` scans `packages/contracts/src` and fails when a file outside `system/`, `testing/` and `*.test.ts` imports anything but relative modules, when a module reachable from the root, `fakes` or `system` entry imports `bun:test`, or when any non-test file calls `Date.now`, `new Date()` without arguments, `Math.random`, `crypto.randomUUID` or `Bun.` outside `system/`; it also asserts the package declares no `dependencies`. Why: keeps the acceptance criterion enforced by `bun run check` instead of by review.

## Risks / Trade-offs

- [Port shapes miss an operation a later change needs] → the later change modifies this capability's spec and the port in the same change; contract suites catch regressions in existing adapters.
- [Fake diverges from real behaviour] → every behaviour a fake offers is covered by the shared suite, which the real adapter must pass; behaviour outside the suite (line-level merges, rate-limit timing) is documented as not modelled.
- [The event catalog grows by edits from many changes] → accepted: a closed catalog keeps exhaustive handling; each addition is a small, reviewed spec delta.
- [The `testing` entry imports `bun:test`] → adapter packages import it only from `*.test.ts`; the repository guard (D10) keeps it out of the root, `fakes` and `system` entries.

## Migration Plan

None: a new package with no consumers yet.

## Open Questions

None.
