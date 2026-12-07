# Domain Contracts Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/domain-contracts/spec.md` and `design.md` (decisions D1–D10).

**Goal:** Ship `@livespec/contracts`: shared kernel types, nine ports with the domain event catalog, an in-memory fake per port, and a contract suite per port that the fake passes.

**Architecture:** One workspace package with four entries (root, `fakes`, `testing`, `system`), one folder per port (`port.ts`, `fake.ts`, `fake.test.ts`) and one suite per port under `testing/` (design D1). Ports return `Result` values (D2); fakes are deterministic with control hooks (D8); a repository test guards the infrastructure-free rule (D10).

**Tech Stack:** TypeScript 6 (strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`), Bun 1.4.5, `bun:test`, oxlint, oxfmt.

## Global Constraints

- No `dependencies` in `packages/contracts/package.json`; devDependencies none (root provides `@types/bun`, `typescript`).
- Every `package.json` keeps `"license": "SEE LICENSE IN LICENSE.md"`, `"private": true`, `"type": "module"`; versions exact or `workspace:*`.
- `CAPABILITY_TAGS` exactly: `investigation, specification, planning, writing, verification, backend, frontend, data, infrastructure, testing, debugging, code-review, security-review, ui-design`; `OPERATING_TRAITS` exactly: `long-context, tool-reliability, instruction-following, speed`.
- Outside `system/`: no `Date.now()`, argument-less `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` (D3 of ddd-standards). Outside `system/`, `testing/`, `*.test.ts`: only relative imports. Only `testing/` and `*.test.ts` import `bun:test`.
- Relative imports use the `.ts` extension (`allowImportingTsExtensions`), type-only imports use `import type` (`verbatimModuleSyntax`).
- Per-task gate (tasks 2–9 may run in parallel lanes): `bun run typecheck && bun run lint && bun run format:check && bun test <the task's files>`, run in the task's own worktree after `bun install`; the full `bun run check` runs at the end of Task 1 and Task 10.
- Suites never assert error messages, and never the order of records with equal timestamps.
- Code, comments and commit messages in English; commits use `feat(contracts): …` / `test(contracts): …`.

## Review Focus

- Fake behaviour that a real adapter cannot reproduce leaking into a suite (e.g. instant search, exact error messages) → suites assert codes and shapes only, never messages; forge search retries up to `subject.settleMs` (Task 4).
- Redaction of a secret split across the truncation boundary → redact the full output first, then cut the tail on a UTF-8 boundary (Task 6 `redactAndTail` tests).
- Idempotent delivery racing a turn end → the fake stores the first `DeliverResult` per input id before emitting updates (Task 8 test "repeated delivery during a running turn").
- Git merge conflict leaving partial state → the fake computes the merged tree fully before mutating; test asserts head, files and clean status after a conflict (Task 5).
- Mutable values escaping fakes (returned arrays/objects edited by callers change fake state) → fakes return copies; one test per fake mutates a returned value and re-reads (Tasks 4, 5, 9).

---

## Contracts

All shapes live in `packages/contracts/src`; all are `public` (exported from the package) unless marked otherwise. `Promise<Result<T, DomainError<C>>>` is written `Async<T, C>` below (exported alias).

| Name | new / modified | Shape | public |
|---|---|---|---|
| `packages/contracts/package.json` | new | `{ "name": "@livespec/contracts", "private": true, "license": "SEE LICENSE IN LICENSE.md", "type": "module", "exports": { ".": "./src/index.ts", "./fakes": "./src/fakes/index.ts", "./testing": "./src/testing/index.ts", "./system": "./src/system/index.ts" } }` | yes |
| root `package.json` devDependency | modified | `"@livespec/contracts": "workspace:*"` added to `devDependencies` | no |
| `Result<T, E>` | new | `{ readonly ok: true; readonly value: T } \| { readonly ok: false; readonly error: E }`; `ok<T>(value: T): Result<T, never>`; `err<E>(error: E): Result<never, E>` | yes |
| `DomainError<C extends string>` | new | `{ readonly code: C; readonly message: string; readonly details?: Readonly<Record<string, unknown>> }`; `domainError<C extends string>(code: C, message: string, details?: Record<string, unknown>): DomainError<C>` | yes |
| `Async<T, C>` | new | `Promise<Result<T, DomainError<C>>>` | yes |
| `ID_KINDS` / `IdKind` | new | `["project","shaping","change","unit","request","input","session","event","agent","doc","verify-run","usage-record"] as const` | yes |
| `Id<K>` and aliases | new | `string & { readonly [idBrand]: K }` (`declare const idBrand: unique symbol`); `ProjectId, ShapingId, ChangeId, UnitId, RequestId, InputId, SessionId, EventId, AgentId, DocId, VerifyRunId, UsageRecordId` | yes |
| `parseId` | new | `parseId<K extends IdKind>(kind: K, raw: string): Result<Id<K>, DomainError<"invalid-id">>`; valid = 1–200 chars, no `\s`, no `\p{Cc}` | yes |
| `idOf` | new | `idOf<K extends IdKind>(kind: K, raw: string): Id<K>` — `parseId` that throws `Error` on an invalid string (a defect); for fakes, suites and tests with literal ids | yes |
| value sets | new | `PHASE_KINDS, CHANGE_STATUSES, UNIT_STATUSES, PRIORITIES, REQUEST_KINDS, SESSION_ROLES, DIFFICULTIES, BUILD_MODES, PROJECT_MODES, MODEL_TIERS, EFFORTS, CAPABILITY_TAGS, OPERATING_TRAITS` as `readonly [...] as const` in the spec's order; types `PhaseKind, ChangeStatus, UnitStatus, Priority, RequestKind, SessionRole, Difficulty, BuildMode, ProjectMode, ModelTier, Effort, CapabilityTag, OperatingTrait`; `type Scored = CapabilityTag \| OperatingTrait` | yes |
| `isOneOf` | new | `isOneOf<const T extends readonly string[]>(values: T, input: unknown): input is T[number]` | yes |
| `NEED_WEIGHTS` / `TagNeed` | new | `{ core: 1, useful: 0.5 } as const`; `{ readonly tag: Scored; readonly weight: keyof typeof NEED_WEIGHTS }` | yes |
| `TokenUsage` / `addUsage` / `ZERO_USAGE` | new | `{ readonly input: number; readonly output: number; readonly cacheRead: number; readonly cacheWrite: number }`; `addUsage(a, b): TokenUsage` | yes |
| `RepoRef` | new | `{ readonly host: string; readonly owner: string; readonly name: string }` | yes |
| `ModelRef` / `sameModel` | new | `{ readonly agentId: AgentId; readonly modelId: string }`; `sameModel(a, b): boolean` | yes |
| `Clock` | new | `interface Clock { now(): Date }` | yes |
| `IdGenerator` | new | `interface IdGenerator { next<K extends IdKind>(kind: K): Id<K> }` | yes |
| `EventPayloads` | new | `"project.added": { repo: RepoRef }`; `"shaping.opened": { shapingId: ShapingId }`; `"shaping.approved": { shapingId: ShapingId; changeIds: readonly ChangeId[] }`; `"change.created": { changeId: ChangeId; name: string; shapingId?: ShapingId }`; `"change.started" \| "change.paused" \| "change.resumed" \| "change.interrupted" \| "change.abandoned": { changeId: ChangeId }`; `"change.phase-entered": { changeId: ChangeId; phaseId: string; phaseKind: PhaseKind }`; `"change.merged": { changeId: ChangeId; sha: string }`; `"request.opened": { requestId: RequestId; kind: RequestKind; changeId?: ChangeId; shapingId?: ShapingId }`; `"request.answered": { requestId: RequestId; optionId: string }`; `"verify.finished": { runId: VerifyRunId; changeId: ChangeId; unitId?: UnitId; outcome: "green" \| "red" \| "cannot-run" }`; `"input.queued": { inputId: InputId; sessionId: SessionId }`; `"session.created": { sessionId: SessionId; role: SessionRole; model: ModelRef; effort: Effort }`; `"session.ended": { sessionId: SessionId; reason: "closed" \| "exited" \| "failed" }`; `"pull-request.checks-changed": { changeId: ChangeId; number: number; state: "pending" \| "success" \| "failure" }`; `"doc.version-created": { docId: DocId; version: number }` (all fields readonly) | yes |
| `DomainEvent` / `EventOf` / `EventType` / `EVENT_TYPES` | new | `EventType = keyof EventPayloads`; `EventOf<T> = { readonly id: EventId; readonly type: T; readonly occurredAt: Date; readonly projectId: ProjectId; readonly payload: EventPayloads[T] }`; `DomainEvent = { [T in EventType]: EventOf<T> }[EventType]`; `EVENT_TYPES: readonly EventType[]` derived from a private `EVENT_TYPE_KEYS = { … } as const satisfies Record<EventType, true>` (19, catalog order of the spec) | yes |
| `EventBus` | new | `subscribe<T extends EventType>(type: T, h: EventHandler<EventOf<T>>): () => void`; `subscribe(type: "*", h: EventHandler<DomainEvent>): () => void`; `publish(events: readonly DomainEvent[]): Promise<PublishReport>`; `EventHandler<E> = (e: E) => void \| Promise<void>`; `PublishReport = { readonly delivered: number; readonly failures: readonly { readonly eventId: EventId; readonly error: unknown }[] }`, `delivered` = handler calls that completed without error | yes |
| `ForgeErrorCode` | new | `"not-found" \| "unauthorized" \| "conflict" \| "invalid" \| "rate-limited" \| "unavailable"` | yes |
| forge records | new | `ForgeRepository { repo: RepoRef; defaultBranch: string; private: boolean }`; `ForgeComment { id: string; author: string; body: string; createdAt: Date }`; `ForgeIssue { number: number; title: string; body: string; state: "open" \| "closed"; labels: readonly string[]; comments: readonly ForgeComment[]; url: string }`; `ForgeIssueSummary = Omit<ForgeIssue, "comments" \| "body">`; `NewIssue { title: string; body: string; labels?: readonly string[] }`; `ForgeLabel { name: string; color: string; description?: string }`; `PullRequest { number: number; title: string; body: string; head: string; base: string; headSha: string; state: "open" \| "closed" \| "merged"; comments: readonly ForgeComment[]; url: string }`; `NewPullRequest { title: string; body: string; head: string; base: string }`; `PullRequestPatch { title?: string; body?: string }`; `CheckRun { name: string; state: "pending" \| "success" \| "failure"; url?: string }`; `CheckSummary { state: "none" \| "pending" \| "success" \| "failure"; checks: readonly CheckRun[] }`; `MergeResult { sha: string }` (all fields readonly) | yes |
| `ForgePort` | new | `listRepositories(): Async<readonly ForgeRepository[], ForgeErrorCode>`; `listOpenIssues(repo): Async<readonly ForgeIssueSummary[], …>`; `searchIssues(repo, text: string): Async<readonly ForgeIssueSummary[], …>`; `getIssue(repo, n: number): Async<ForgeIssue, …>`; `createIssue(repo, issue: NewIssue): Async<ForgeIssue, …>`; `ensureLabel(repo, label: ForgeLabel): Async<void, …>`; `addLabels(repo, n, labels: readonly string[]): Async<void, …>`; `removeLabel(repo, n, label: string): Async<void, …>`; `comment(repo, n, body: string): Async<ForgeComment, …>` (issue or PR number; issues and PRs share one number space); `listOpenIssues` and `searchIssues` never return pull requests; `closeIssue(repo, n): Async<void, …>`; `createPullRequest(repo, pr: NewPullRequest): Async<PullRequest, …>`; `updatePullRequest(repo, n, patch: PullRequestPatch): Async<PullRequest, …>`; `getPullRequest(repo, n): Async<PullRequest, …>`; `closePullRequest(repo, n): Async<void, …>`; `getChecks(repo, n): Async<CheckSummary, …>`; `squashMerge(repo, n, opts: { expectedHeadSha: string; title: string; message: string }): Async<MergeResult, …>` | yes |
| `withMarker` | new | `withMarker(marker: string, body: string): string` → `` `${marker}\n\n${body}` `` | yes |
| `GitErrorCode` | new | `"not-found" \| "exists" \| "dirty" \| "conflict" \| "not-fast-forward" \| "rejected" \| "nothing-to-commit" \| "unauthorized" \| "failed"` | yes |
| git records | new | `GitAuth { username: string; token: string }`; `WorktreeInfo { path: string; branch: string \| null; head: string }`; `GitStatus { branch: string \| null; head: string; clean: boolean; changed: readonly string[] }`; `Trailer { key: string; value: string }`; `CommitInfo { sha: string; message: string; trailers: readonly Trailer[]; parents: readonly string[] }`; `MergeOutcome { sha: string }`; conflict error `details: { paths: string[] }` (all readonly) | yes |
| `GitPort` | new | `clone(url, dir, auth?: GitAuth): Async<void, C>`; `getConfig(repoDir, key): Async<string \| null, C>`; `setConfig(repoDir, key, value): Async<void, C>`; `addExcludes(repoDir, patterns: readonly string[]): Async<void, C>`; `fetch(repoDir, auth?): Async<void, C>`; `addWorktree(repoDir, { path, branch, from }): Async<WorktreeInfo, C>`; `listWorktrees(repoDir): Async<readonly WorktreeInfo[], C>`; `removeWorktree(repoDir, path, opts?: { force?: boolean }): Async<void, C>`; `status(dir): Async<GitStatus, C>`; `commitAll(dir, { message, trailers? }): Async<CommitInfo, C>`; `readCommit(dir, ref): Async<CommitInfo, C>`; `resolveRef(dir, ref): Async<string, C>`; `isAncestor(dir, ancestor, descendant): Async<boolean, C>`; `merge(dir, ref, { message }): Async<MergeOutcome, C>`; `fastForward(dir, ref): Async<string, C>`; `push(dir, { url, branch, auth? }): Async<void, C>` with `C = GitErrorCode` | yes |
| `VerifyRequest` | new | `{ readonly command: string; readonly cwd: string; readonly timeoutMs: number; readonly secrets: readonly string[]; readonly signal?: AbortSignal }` | yes |
| `VerifyOutcome` | new | `{ kind: "green"; exitCode: 0 } \| { kind: "red"; exitCode: number \| null; signal: string \| null } \| { kind: "cannot-run"; reason: "not-found" \| "timeout" \| "cancelled" \| "no-directory" \| "spawn-error" }`, each `& { durationMs: number; outputTail: string }` | yes |
| `VerifyPort` | new | `run(req: VerifyRequest): Promise<VerifyOutcome>` (never rejects) | yes |
| `OUTPUT_TAIL_BYTES` / `redactAndTail` | new | `8192`; `redactAndTail(output: string, secrets: readonly string[], maxBytes = OUTPUT_TAIL_BYTES): string` — replace each non-empty secret with `[redacted]`, then keep the last ≤ `maxBytes` UTF-8 bytes starting on a character boundary | yes |
| `DeciderErrorCode` | new | `"timeout" \| "unavailable" \| "invalid-answer"` | yes |
| decider records | new | Request fields come from 20-agents "Per launch: context to Jev" and "Jev decides; rules are only the fallback" (work profile, mode, frontier switch, attempt history, models tried, implementer model, candidates with tier, scores and cost, offered efforts) and 01-workflow §5 "Who builds each unit" (unit profile, main model and its fit, main context usage). `ModelCandidate { model: ModelRef; tier: ModelTier; scores: Readonly<Partial<Record<Scored, number>>>; costPerMTokens?: number }`; `SessionDecisionRequest { requestId: string; role: SessionRole; phaseKind?: PhaseKind; needs: readonly TagNeed[]; mode: ProjectMode; frontierAllowed: boolean; attempt: number; triedModels: readonly ModelRef[]; implementerModel?: ModelRef; candidates: readonly ModelCandidate[]; offeredEfforts: readonly Effort[]; context?: string }`; `SessionDecision { model: ModelRef; effort: Effort; reason: string }`; `EffortDecisionRequest { requestId: string; sessionId: SessionId; currentEffort: Effort; offeredEfforts: readonly Effort[]; context: string }`; `EffortDecision { effort: Effort; reason: string }`; `BuildModeRequest { requestId: string; unitId: UnitId; difficulty: Difficulty; tags: readonly string[]; unitCount: number; mainModel: ModelRef; mainContextUsage: number; mainFit?: number }`; `BuildModeDecision { buildMode: BuildMode; reason: string }`; `ModelScoringRequest { requestId: string; model: ModelRef; description?: string; contextWindow?: number; notes?: string; observed?: Readonly<Record<string, number>> }`; `ModelScoring { tier: ModelTier; scores: Readonly<Record<Scored, number>>; effortChangeKeepsCache: boolean \| "unknown"; reason: string }` (all readonly) | yes |
| `DeciderPort` | new | `decideSession(r): Async<SessionDecision, DeciderErrorCode>`; `decideEffort(r): Async<EffortDecision, …>`; `decideBuildMode(r): Async<BuildModeDecision, …>`; `scoreModel(r): Async<ModelScoring, …>` | yes |
| decider validators | new | `validateSessionDecision(req, answer: unknown): Result<SessionDecision, DomainError<"invalid-answer">>`; same for `validateEffortDecision`, `validateBuildModeDecision`, `validateModelScoring` — pure, used by every adapter after parsing its backend answer | yes |
| `AgentSessionErrorCode` | new | `"not-found" \| "closed" \| "unavailable" \| "failed"` | yes |
| session records | new | `McpServerSpec { name: string; url: string; headers?: Readonly<Record<string, string>> }`; `CreateSessionRequest { sessionId: SessionId; agentId: AgentId; model: ModelRef; effort: Effort; cwd: string; role: SessionRole; tools: readonly string[]; skillPaths: readonly string[]; mcpServers: readonly McpServerSpec[] }`; `SessionHandle { sessionId: SessionId; agentSessionId: string }`; `SessionState = "idle" \| "running" \| "closed"`; `InputDelivery { inputId: InputId; text: string }`; `DeliverResult = "started" \| "steered"`; `SessionUpdate = { kind: "turn-started"; inputIds: readonly InputId[] } \| { kind: "message"; text: string } \| { kind: "tool-call"; name: string; status: "started" \| "completed" \| "failed" } \| { kind: "turn-ended"; reason: "completed" \| "interrupted" \| "failed"; usage: TokenUsage } \| { kind: "warning"; message: string } \| { kind: "exited"; code: number \| null }` | yes |
| `AgentSessionPort` | new | `create(req): Async<SessionHandle, C>`; `resume(req: CreateSessionRequest & { agentSessionId: string }): Async<SessionHandle, C>`; `deliver(id: SessionId, input: InputDelivery): Async<DeliverResult, C>`; `setEffort(id, effort: Effort): Async<void, C>`; `interrupt(id): Async<void, C>`; `close(id): Async<void, C>`; `state(id): Async<SessionState, C>`; `subscribe(id, listener: (u: SessionUpdate) => void): () => void` with `C = AgentSessionErrorCode` | yes |
| `UsageRecord` | new | `{ id: UsageRecordId; at: Date; projectId: ProjectId; shapingId?: ShapingId; changeId?: ChangeId; unitId?: UnitId; sessionId?: SessionId; role: SessionRole \| "decider"; phaseKind?: PhaseKind; agentId?: AgentId; modelId: string; tier?: ModelTier; effort?: Effort; tokens: TokenUsage; durationMs: number; deciderEntry?: string }` (readonly) | yes |
| `UsageQuery` | new | `{ projectId?: ProjectId; changeId?: ChangeId; sessionId?: SessionId; from?: Date; to?: Date }` — `from` inclusive, `to` exclusive, all given filters combined with AND | yes |
| `UsagePort` | new | `record(r: UsageRecord): Async<void, "conflict">`; `list(q: UsageQuery): Promise<readonly UsageRecord[]>`; `deleteBefore(cutoff: Date): Promise<number>` | yes |
| suite subjects | new | `ClockSubject { clock: Clock }`; `IdGeneratorSubject { ids: IdGenerator }`; `EventBusSubject { bus: EventBus; event<T extends EventType>(type: T, payload: EventPayloads[T]): EventOf<T> }`; `ForgeSubject { forge: ForgePort; repo: RepoRef; marker: string; headBranch: string; baseBranch: string; settleMs: number }` (each `setup` call yields a head branch that differs from base and has no pull request; `settleMs` ≤ 4000 so a poll fits bun's 5 s test timeout); `GitSubject { git: GitPort; remoteUrl: string; auth?: GitAuth; workDir: string; writeFile(dir, path, content): Promise<void>; readFile(dir, path): Promise<string \| null> }` (`workDir` = empty dir the suite may create subdirs in; remote has `main` with one commit containing `README.md`); `VerifySubject { verify: VerifyPort; cwd: string; commands: { pass: string; exit3: string; slow: string; slowMs: number; print(text: string): string; printLong(bytes: number, lastLine: string): string } }`; `DeciderSubject { decider: DeciderPort; backend: { answerNext(kind: "session" \| "effort" \| "buildMode" \| "scoring", answer: unknown): void; stallNext(kind): void } }` (an adapter's fixture configures a decider timeout ≤ 1000 ms); `AgentSessionSubject { sessions: AgentSessionPort; request(id: string): CreateSessionRequest; finishTurn(id: SessionId, usage?: TokenUsage): Promise<void>; receivedInputs(id: SessionId): readonly InputId[] }`; `UsageSubject { usage: UsagePort }` | yes |
| suite functions | new | `describeClockContract, describeIdGeneratorContract, describeEventBusContract, describeForgeContract, describeGitContract, describeVerifyContract, describeDeciderContract, describeAgentSessionContract, describeUsageContract`, each `(label: string, setup: () => S \| Promise<S>) => void`; `describeForgeContract` also takes an optional third parameter `options?: { readonly searchTimeoutMs?: number }` (default 5000), the test timeout of the search test (apply deviation, approved by the user: the spec bounds the search retry by the fixture's settle time only, and a fixed 4000 ms cap would fail a real GitHub adapter) | yes |
| fakes | new | `ManualClock(start: Date)` + `set(d)`, `advance(ms)`; `SequentialIdGenerator()`; `InMemoryEventBus()` + `published: readonly DomainEvent[]`; `InMemoryForge({ marker, clock })` + `addRepository(r: ForgeRepository)`, `setBranchHead(repo, branch, sha)`, `setChecks(repo, prNumber, checks: CheckRun[])`, `failNext(op: keyof ForgePort, code: ForgeErrorCode)`; `InMemoryGit()` + `createRemote(url, files: Record<string,string>, auth?: GitAuth)`, `writeFile(dir, path, content)`, `readFile(dir, path)`; `ScriptedVerify()` + `addDirectory(dir)`, `define(command, { exitCode? , signal?, output?, durationMs, notFound? })`; `ScriptedDecider()` + `answerNext(kind, answer)`, `stallNext(kind)`, `failNext(kind, code)`, `requests: readonly unknown[]`; `ScriptedAgentSession()` + `finishTurn(id, usage?)`, `emit(id, update)`, `delivered(id): readonly InputDelivery[]`; `InMemoryUsage()` | yes (via `fakes`) |
| system adapters | new | `systemClock: Clock`; `systemIdGenerator: IdGenerator` (`crypto.randomUUID()`) | yes (via `system`) |

---

## Task 1: Package scaffold, shared kernel and guard — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/contracts/package.json`, `packages/contracts/src/index.ts`, `packages/contracts/src/kernel/{result,errors,ids,values,records}.ts`, `packages/contracts/src/kernel/{result,ids,values,records}.test.ts`, `tests/repo/contracts-guard.test.ts`
- Modify: `bun.lock` (via `bun install`)

**Interfaces:** Produces `Result`, `ok`, `err`, `DomainError`, `domainError`, `Async`, `IdKind`, `ID_KINDS`, `Id`, id aliases, `parseId`, `idOf`, all value sets, `isOneOf`, `NEED_WEIGHTS`, `TagNeed`, `Scored`, `TokenUsage`, `ZERO_USAGE`, `addUsage`, `RepoRef`, `ModelRef`, `sameModel` (see Contracts).

- [ ] **Step 1:** Create `packages/contracts/package.json` with the root export only (`".": "./src/index.ts"`); the other entries come in Task 10. Run `bun install`; expected: `bun.lock` lists `packages/contracts`.
- [ ] **Step 2: Failing tests** in `kernel/result.test.ts`: `ok(5)` → `{ ok: true, value: 5 }`; `err(domainError("not-found","missing"))` → `ok` false, `error.code` `not-found`, `error.message` `missing`, no `details` key.
- [ ] **Step 3:** Implement `kernel/result.ts` and `kernel/errors.ts`; run `bun test packages/contracts` → PASS.
- [ ] **Step 4: Failing tests** in `kernel/ids.test.ts`: `parseId("change","chg-42")` ok with value `chg-42`; errors with code `invalid-id` for `""`, `"a b"`, `"a\u0007b"`, `"x".repeat(201)`; `"x".repeat(200)` ok; `idOf("unit","u-1")` returns `u-1` and `idOf("unit","")` throws; a type test `// @ts-expect-error` assigning a `UnitId` to a `ChangeId` variable.
- [ ] **Step 5:** Implement `kernel/ids.ts`; tests PASS and `bun run typecheck` PASS (proves the `@ts-expect-error` is used).
- [ ] **Step 6: Failing tests** in `kernel/values.test.ts`, one per spec scenario: exact arrays for all 13 sets (`toEqual` with the literal lists from the spec), `new Set(CAPABILITY_TAGS).size === 14`, superseded tags `routing, api-design, refactoring, technical-writing` absent, `NEED_WEIGHTS` `{ core: 1, useful: 0.5 }`, `isOneOf(EFFORTS,"xhigh")` true, `isOneOf(EFFORTS,"extreme")` false, `isOneOf(EFFORTS, 3)` false.
- [ ] **Step 7:** Implement `kernel/values.ts`; PASS.
- [ ] **Step 8: Failing tests** in `kernel/records.test.ts`: the spec's `addUsage` example; `sameModel` true for equal pairs, false when `agentId` or `modelId` differs.
- [ ] **Step 9:** Implement `kernel/records.ts`; `src/index.ts` re-exports all kernel modules (`export * from "./kernel/result.ts"` …); PASS.
- [ ] **Step 10: Guard test** `tests/repo/contracts-guard.test.ts`, using `Glob` over `packages/contracts/src/**/*.ts` and regexes on source text with comments stripped first (`/*…*/`, and `//…` only at line start or after whitespace, so `"mem://x"` survives); import specifiers are matched in `import … from "x"`, `import "x"`, `export … from "x"`, `import("x")` and `require("x")`:
  - `package.json` has no `dependencies` or it is empty.
  - Files not under `system/`, `testing/` and not `*.test.ts`: every `from "…"`/`import("…")` specifier starts with `./` or `../`.
  - Files not under `testing/` and not `*.test.ts`: no `bun:test` specifier.
  - Files not under `system/` and not `*.test.ts`: no match for `/\bDate\.now\(/`, `/new Date\(\s*\)/`, `/Math\.random\(/`, `/crypto\.randomUUID\(/`, `/\bBun\./`.
  - Each violation message names the file. Add a self-test: the checker function, exported from the test module as `findViolations(files: { path: string; text: string }[]): string[]`, flags a synthetic `ports/x/port.ts` importing `"node:fs"`, one with a bare `import "bun:test"`, one with `export * from "pkg"`, and a synthetic `ports/x/fake.ts` calling `Date.now()`; it does not flag `Date.now()` inside a comment, and it still flags `const u = "mem://x"; Date.now();`.
- [ ] **Step 11:** `bun run check` → PASS. Commit `feat(contracts): add package with shared kernel and guard`.

---

## Task 2: Clock and IdGenerator — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Create: `src/ports/clock/{port,fake,fake.test}.ts`, `src/ports/id-generator/{port,fake,fake.test}.ts`, `src/testing/{clock,id-generator}.ts`, `src/system/{clock,id-generator,system.test}.ts` (all under `packages/contracts/`)

**Interfaces:** Consumes kernel ids. Produces `Clock`, `IdGenerator`, `ClockSubject`, `IdGeneratorSubject`, `describeClockContract`, `describeIdGeneratorContract`, `ManualClock`, `SequentialIdGenerator`, `systemClock`, `systemIdGenerator`.

- [ ] **Step 1:** Write the port interfaces.
- [ ] **Step 2:** Write `testing/clock.ts`: tests "time does not go backwards" (two reads, second ≥ first) and "returned dates are independent" (mutate with `setFullYear(1970)`, next read unchanged year). Write `testing/id-generator.ts`: "ids are unique and valid" (1000 `change` ids distinct and `parseId("change", id).ok`).
- [ ] **Step 3:** `ports/clock/fake.test.ts` calls `describeClockContract("ManualClock", () => ({ clock: new ManualClock(new Date("2026-01-01T00:00:00Z")) }))` plus the "manual clock moves only when told" test (`2026-01-01T00:00:00.000Z` → `advance(1500)` → `2026-01-01T00:00:01.500Z`; `set` jumps). Same pattern for `SequentialIdGenerator` plus "`change-1`, `change-2`, `unit-1`". Run → FAIL (no fakes).
- [ ] **Step 4:** Implement `ManualClock` (stores epoch ms, returns `new Date(ms)`) and `SequentialIdGenerator` (counter `Map<IdKind, number>`); PASS.
- [ ] **Step 5:** `system/system.test.ts` runs both suites against `systemClock` and `systemIdGenerator`; implement `system/clock.ts` and `system/id-generator.ts`; PASS.
- [ ] **Step 6:** Per-task gate → PASS. Commit `feat(contracts): add Clock and IdGenerator ports with fakes and suites`.

---

## Task 3: Domain events and EventBus — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `src/events/{catalog,catalog.test,port,fake,fake.test}.ts`, `src/testing/event-bus.ts`

**Interfaces:** Consumes kernel ids, `RepoRef`, `ModelRef`, value types. Produces `EventPayloads`, `EventType`, `EventOf`, `DomainEvent`, `EVENT_TYPES`, `EventBus`, `EventHandler`, `PublishReport`, `EventBusSubject`, `describeEventBusContract`, `InMemoryEventBus`.

- [ ] **Step 1: Failing test** `events/catalog.test.ts`: `EVENT_TYPES` equals the 19 types in the spec's order, no duplicates; a typed fixture `const samples: { [T in EventType]: EventPayloads[T] }` with one literal payload per type (ids via `idOf`), and a test building one `EventOf<T>` per key of `samples` whose `type` set equals `EVENT_TYPES`; a type-level test: `function assertNever(x: never)`; a `switch` over `DomainEvent["type"]` handling 18 types followed by `// @ts-expect-error` on `assertNever(e.type)` — proves exhaustiveness is checked.
- [ ] **Step 2:** Implement `events/catalog.ts` (`EVENT_TYPES = Object.keys(EVENT_TYPE_KEYS) as EventType[]`, where `EVENT_TYPE_KEYS` is `as const satisfies Record<EventType, true>`, so a missing or extra type fails typecheck); PASS.
- [ ] **Step 3:** Write `events/port.ts` and `testing/event-bus.ts` with the spec scenarios: delivery order A1,B1,A2,B2; type filter + wildcard on `change.paused`; failing handler isolated (`failures` length 1 with the event id, `delivered` counts successful calls); unsubscribed handler not called; async handler awaited before the next (handler A awaits a resolved promise and pushes after it; order still A1,B1).
- [ ] **Step 4:** `events/fake.test.ts` runs the suite against `InMemoryEventBus` (subject `event()` builds events with a local counter, `idOf("event", "event-" + n)`, and a fixed date) plus "records published events in order" and "same calls give same results"; FAIL → implement `InMemoryEventBus` (subscriptions array in insertion order; `try`/`await`/`catch` per handler) → PASS.
- [ ] **Step 5:** Per-task gate → PASS. Commit `feat(contracts): add domain event catalog and EventBus`.

---

## Task 4: ForgePort — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `src/ports/forge/{port,fake,fake.test}.ts`, `src/ports/forge/parts/{issue-store,issue-store.test,pull-store,pull-store.test}.ts`, `src/testing/forge.ts`

**Interfaces:** Consumes `Async`, `RepoRef`, `Clock`, `ManualClock` (tests). Produces `ForgePort`, forge records, `ForgeErrorCode`, `withMarker`, `ForgeSubject`, `describeForgeContract`, `InMemoryForge`.

- [ ] **Step 1:** Write `ports/forge/port.ts` (types and `withMarker`), with a unit test in `fake.test.ts`: `withMarker("M","B") === "M\n\nB"`.
- [ ] **Step 2:** Write `testing/forge.ts`, one `test` per spec scenario of "ForgePort issues", "ForgePort pull requests", "Forge marker line", "Forge failures": created issue reads back; open issues listed; labels add/remove/ensure twice; search (poll `searchIssues` every 100 ms until found or `settleMs` elapses; the unique word is `zq` + the suite label with non-letters removed + `search`, so no clock or randomness is needed); closed issue leaves list; reachable repos include `subject.repo`; PR lifecycle (`createPullRequest` from `headBranch` to `baseBranch`, update title, `headSha` non-empty); PR without checks → `none`; squash with wrong sha → `conflict` and still `open`; squash with `headSha` → `merged` with `sha`; merge again → `conflict`; close PR → `closed`; marker on issue body, issue comment, PR body create and update, PR comment (read back through `getPullRequest(...).comments`); unknown issue `999999` → `not-found`; `listOpenIssues` does not contain an open PR's number. Search tests pass `{ timeout: settleMs + 1000 }` to `test`. Assert codes, never messages.
- [ ] **Step 3:** `fake.test.ts` runs the suite against `InMemoryForge` (setup: marker `<!-- livespec -->`, `addRepository`, `setBranchHead(repo,"livespec/x","sha-1")`, `setBranchHead(repo,"main","sha-0")`, `settleMs: 0`); FAIL.
- [ ] **Step 4: Unit tests then code** for the fake's parts, each in its own file under `ports/forge/parts/`:
  - `IssueStore` (issues, labels, comments of one repository): `create`, `get`, `listOpen`, `search` (case-insensitive substring on title and body), `ensureLabel`, `addLabels`, `removeLabel`, `addComment`, `close`; takes the next number from a shared `() => number`; tests cover unknown number, adding a label not yet ensured (created implicitly, as GitHub does), close twice (idempotent).
  - `PullStore` (pull requests and checks of one repository): `create` (head sha from the branch-head map, `invalid` when the head branch is unknown), `update`, `get`, `close`, `addComment`, `setChecks`, `checks` (`none` without runs, else `failure` > `pending` > `success`), `squashMerge` (`conflict` when not open or head differs; sha `squash-<number>`); tests for each rule.
  - `InMemoryForge` (`fake.ts`) composes one `IssueStore` and `PullStore` per repository with a shared number counter, applies `withMarker` to every written body, routes `comment` by number, returns `structuredClone` copies, and consumes `failNext` before each operation. PASS.
- [ ] **Step 5:** Hook tests in `fake.test.ts`: "same calls give same results" (two fresh fakes with the same `ManualClock` start run create issue, comment, create PR, squash merge; results `toEqual`); `setChecks` with one failing check → `getChecks` state `failure` listing it (spec "Forge checks can be arranged"); `failNext("createIssue","rate-limited")` → next `createIssue` fails with `rate-limited`, the following succeeds; mutating a returned issue's `labels` array does not change the next `getIssue`. PASS.
- [ ] **Step 6:** Per-task gate → PASS. Commit `feat(contracts): add ForgePort with in-memory fake and contract suite`.

---

## Task 5: GitPort — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Very Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `src/ports/git/{port,fake,fake.test}.ts`, `src/ports/git/parts/{commit-graph,commit-graph.test,merge-trees,merge-trees.test,working-tree,working-tree.test,remotes,remotes.test}.ts`, `src/testing/git.ts`

**Interfaces:** Consumes `Async`. Produces `GitPort`, git records, `GitErrorCode`, `GitSubject`, `describeGitContract`, `InMemoryGit`. (Blocked by Task 2 only because tasks.md group 5 lists it; the fake does not use a clock.)

- [ ] **Step 1:** Write `ports/git/port.ts`.
- [ ] **Step 2:** Write `testing/git.ts`, one `test` per scenario of the four GitPort requirements. Helpers inside the suite: `cloneFresh(name)` → `${workDir}/${name}`; branches cut with `addWorktree`. Key assertions:
  - clone: `status` `{ branch: "main", clean: true }`, `head` equals `resolveRef(clone,"origin/main")`; `getConfig(clone,"remote.origin.url")` does not contain `auth.token` when `auth` is given.
  - excludes: `addExcludes(clone, [".pi/skills/"])`, `writeFile(clone, ".pi/skills/x/SKILL.md", "x")` → `status.clean` true.
  - fetch: second clone pushes branch `f` → first clone `fetch` → `resolveRef(first,"origin/f")` equals pushed sha.
  - worktree: path `${workDir}/wt-x`, branch `livespec/x` from `main` → listed; again on same branch → `exists`; at same path with another branch → `exists`.
  - commit: message `M`, trailer `Livespec-Unit: c/u` → `readCommit(dir,"HEAD")` `message` `M`, trailers `[{ key: "Livespec-Unit", value: "c/u" }]`, `parents` `[previousHead]`; clean commit → `nothing-to-commit`; dirty status lists `a.txt`.
  - ancestry both directions; unknown ref `refs/heads/nope` → `not-found`.
  - clean merge: branch `a` writes `a.txt`, branch `b` writes `b.txt` (both worktrees from `main`), merge `a` into `b`'s worktree → `readCommit` parents `[headB, headA]`, `readFile` both files.
  - conflict: both write `same.txt` differently → `conflict` with `details.paths` `["same.txt"]`; head, file content and `clean` unchanged.
  - fast-forward of the clone's `main` to a descendant branch → returns new head; to a diverged branch → `not-fast-forward`, `main` unchanged.
  - push: `livespec/x` pushed to `remoteUrl` → new clone resolves `origin/livespec/x` to the sha; diverged push → `rejected` and remote unchanged (check by fresh clone).
  - dirty worktree removal → `dirty`, then `force` → not listed.
- [ ] **Step 3:** `fake.test.ts` runs the suite against `InMemoryGit` (setup: `createRemote("mem://remote", { "README.md": "hi" }, { username: "u", token: "t" })`, `workDir: "/w"`); FAIL.
- [ ] **Step 4: Unit tests then code** for the fake's parts (design D9), each in its own file under `ports/git/parts/`:
  - `commit-graph.ts`: `CommitGraph` holding `sha → { tree: ReadonlyMap<path, content>, parents, message, trailers }` with `add(commit): sha` (sha `c<counter>` from an injected counter), `get`, `isAncestor(a, d)` (BFS over parents, a commit is its own ancestor), `mergeBase(a, b)`, `copyMissing(from, head)`; tests: linear history, diverged branches, merge commit with two parents.
  - `merge-trees.ts`: pure `mergeTrees(base, ours, theirs): { tree } | { conflicts: string[] }` per path (unchanged on one side → take the other; same change both sides → take it; different changes → conflict; delete vs modify → conflict); table-driven tests.
  - `working-tree.ts`: `WorkingTree { branch, head, files }` with `status(headTree, excludes)` (changed paths sorted, excluded prefixes ignored) and `reset(tree)`; tests for added, modified, deleted and excluded paths.
  - `remotes.ts`: `RemoteRegistry` mapping URL → bare repository and its `GitAuth`; `check(url, auth)` → `not-found` / `unauthorized`; tests: unknown URL, wrong token, remote without auth, correct token.
  - `InMemoryGit` (`fake.ts`) composes them: repositories keyed by directory, worktree directories resolve to their repository, branches shared by a repository's worktrees, `origin/<b>` refs updated by `clone`/`fetch`; merge computes the full result with `mergeTrees` before mutating anything; push refuses with `rejected` when the remote head is not an ancestor of the pushed head; returns fresh copies. PASS.
- [ ] **Step 5:** Hook tests: "same calls give same results" (two fresh fakes run clone, worktree, write, commit; shas and commit info `toEqual`); `readFile` of a missing path → `null`; mutating `listWorktrees()` result does not change the fake; push with wrong token → `unauthorized`. PASS.
- [ ] **Step 6:** Per-task gate → PASS. Commit `feat(contracts): add GitPort with snapshot fake and contract suite`.

---

## Task 6: VerifyPort — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `src/ports/verify/{port,port.test,fake,fake.test}.ts`, `src/testing/verify.ts`

**Interfaces:** Consumes nothing beyond the kernel. Produces `VerifyRequest`, `VerifyOutcome`, `VerifyPort`, `OUTPUT_TAIL_BYTES`, `redactAndTail`, `VerifySubject`, `describeVerifyContract`, `ScriptedVerify`.

- [ ] **Step 1: Failing tests** `port.test.ts` for `redactAndTail`: `("a SECRET b", ["SECRET"])` → `"a [redacted] b"`; empty secret ignored; a secret straddling byte 8192 of a 9000-byte output is redacted (no partial secret in the tail); result ≤ 8192 bytes for a 20 000-byte input and ends with the input's last line; a tail cut inside a multi-byte character (`"€".repeat(5000)`, 3 bytes each) starts on a character boundary (`TextEncoder` length ≤ 8192, no `\uFFFD`); overlapping secrets `["abc", "abcdef"]` on `"abcdef"` → `"[redacted]"` (longest first).
- [ ] **Step 2:** Implement `redactAndTail` (non-empty secrets sorted longest first, split/join each, then encode, slice, skip leading continuation bytes `0b10xxxxxx`, decode); PASS.
- [ ] **Step 3:** Write `testing/verify.ts` with the 8 spec scenarios using `subject.commands`: `pass` → green 0; `exit3` → red 3; `"livespec-no-such-command-xyz"` → `cannot-run`/`not-found`; `slow` with `timeoutMs: slowMs / 4` → `timeout`; `slow` with `timeoutMs: slowMs * 10` and an `AbortController` aborted right after `run` starts → `cancelled`; `cwd: cwd + "/missing"` → `no-directory`; `print("tok-123")` with secrets `["tok-123"]` → tail contains `[redacted]`, not `tok-123`; `printLong(20000, "LAST")` → tail ≤ 8192 bytes, ends with `LAST`. Every outcome has `durationMs >= 0`.
- [ ] **Step 4:** `fake.test.ts` runs the suite against `ScriptedVerify` (setup defines `pass`, `exit3`, `slow` with `durationMs: 1000`, and `print`/`printLong` as functions that register a command whose output is the text). FAIL → implement `ScriptedVerify`: unknown command → `not-found`; directory not added → `no-directory`; `durationMs > timeoutMs` → `timeout`; abort signal checked (already aborted or aborted before a `queueMicrotask` tick) → `cancelled`; output through `redactAndTail`; duration from the definition. PASS. Add "same calls give same results" (two fakes, same definitions and runs, outcomes `toEqual`).
- [ ] **Step 5:** Per-task gate → PASS. Commit `feat(contracts): add VerifyPort with scripted fake and contract suite`.

---

## Task 7: DeciderPort — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `src/ports/decider/{port,validate,validate.test,fake,fake.test}.ts`, `src/testing/decider.ts`

**Interfaces:** Consumes value sets, `ModelRef`, `sameModel`, `TagNeed`, `Scored`. Produces decider records, `DeciderPort`, `DeciderErrorCode`, the four validators, `DeciderSubject`, `describeDeciderContract`, `ScriptedDecider`.

- [ ] **Step 1: Failing tests** `validate.test.ts`: session answer with offered model and offered effort → ok; unoffered model → `invalid-answer`; unoffered effort → `invalid-answer`; non-object answer → `invalid-answer`; effort decision with unoffered effort → `invalid-answer`; build mode `"subagent"` ok, `"parallel"` invalid; scoring with all 18 scores in [0,1], tier `deep`, cache `"unknown"` ok; missing one score, score `1.2`, tier `"huge"`, cache `"maybe"` → each `invalid-answer`; missing `reason` (non-string) → `invalid-answer`.
- [ ] **Step 2:** Implement `validate.ts` (narrow `unknown` with `typeof` checks and `isOneOf`; candidates matched with `sameModel`); PASS.
- [ ] **Step 3:** Write `testing/decider.ts` with the spec scenarios via `subject.backend`: valid session answer; unoffered model; unoffered effort (session and effort requests); out-of-set values; incomplete scoring; stalled backend → `timeout`; build mode `subagent`; scoring answer returned. Requests built by suite helpers with two candidates and offered efforts `["low","medium","high","xhigh"]`.
- [ ] **Step 4:** `fake.test.ts` runs the suite against `ScriptedDecider` (backend = the fake's `answerNext`/`stallNext`); FAIL → implement: each `decide*` records the request, takes the next arranged item for its kind (answer → run the validator; stall → `timeout`; fail → that code; nothing arranged → `unavailable`). PASS.
- [ ] **Step 5:** Hook tests: "decider failures can be arranged": `failNext("session","unavailable")` → `unavailable`; `requests` lists requests in order; "same calls give same results". PASS.
- [ ] **Step 6:** Per-task gate → PASS. Commit `feat(contracts): add DeciderPort with validators, scripted fake and contract suite`.

---

## Task 8: AgentSessionPort — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `src/ports/agent-session/{port,fake,fake.test}.ts`, `src/testing/agent-session.ts`

**Interfaces:** Consumes ids, `ModelRef`, `Effort`, `SessionRole`, `TokenUsage`. Produces session records, `SessionUpdate`, `AgentSessionPort`, `AgentSessionErrorCode`, `AgentSessionSubject`, `describeAgentSessionContract`, `ScriptedAgentSession`.

- [ ] **Step 1:** Write `ports/agent-session/port.ts`.
- [ ] **Step 2:** Write `testing/agent-session.ts`; each test creates a session from `subject.request(...)` and collects updates via `subscribe`:
  - idle delivery → `started`, `state` `running`, updates contain `{ kind: "turn-started", inputIds: [i1] }`;
  - steer: deliver `i2` while running → `steered`; `finishTurn` → exactly one `turn-started` and one `turn-ended` `completed` with a `TokenUsage`;
  - idempotent: deliver `i1` twice → same result, `receivedInputs` lists `i1` once; repeated delivery during a running turn returns `started` again (first result);
  - interrupt → `turn-ended` `interrupted`, state `idle`;
  - close → state `closed`, update `exited`; deliver after close → `closed`; `setEffort` after close → `closed`;
  - `setEffort(id,"high")` on idle → ok;
  - resume after close with `agentSessionId` → state `idle`, handle has same `agentSessionId`;
  - deliver to never-created id → `not-found`.
- [ ] **Step 3:** `fake.test.ts` runs the suite against `ScriptedAgentSession` (subject `finishTurn` and `receivedInputs` delegate to the fake's hooks); FAIL.
- [ ] **Step 4:** Implement `ScriptedAgentSession`: per session `{ state, agentSessionId: "agent-" + sessionId, results: Map<InputId, DeliverResult>, delivered: InputDelivery[], listeners }`; store the result before emitting; `finishTurn` emits `turn-ended` with given usage or `ZERO_USAGE`; `emit` forwards a scripted update; `resume` of a closed session reopens it idle; listeners called synchronously in order. PASS.
- [ ] **Step 5:** Hook tests: "delivered Inputs are recorded": two deliveries → `delivered(id)` lists both in order once; "same calls give same results" (two fakes, same script, handles and updates `toEqual`). PASS.
- [ ] **Step 6:** Per-task gate → PASS. Commit `feat(contracts): add AgentSessionPort with scripted fake and contract suite`.

---

## Task 9: UsagePort — implements 9

**Covers:** 9.1, 9.2, 9.3
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Create: `src/ports/usage/{port,fake,fake.test}.ts`, `src/testing/usage.ts`

**Interfaces:** Consumes ids, `TokenUsage`, value types. Produces `UsageRecord`, `UsageQuery`, `UsagePort`, `UsageSubject`, `describeUsageContract`, `InMemoryUsage`.

- [ ] **Step 1:** Write `ports/usage/port.ts`.
- [ ] **Step 2:** Write `testing/usage.ts` with the spec scenarios (dates built as `new Date(Date.UTC(2026,0,day))`): time order for one change with other changes absent; filter by project; session + range `[day2, day3)` → only day-2 record of that session; same record twice → listed once; same id with different tokens → `conflict`, stored unchanged; records at day 1, 50, 100 and `deleteBefore(day 8)` → `1`, others remain.
- [ ] **Step 3:** `fake.test.ts` runs the suite against `InMemoryUsage`; FAIL → implement (`Map<UsageRecordId, UsageRecord>`; equality by a field-by-field `sameRecord` comparing dates with `getTime()` and `tokens` per field, so key order never matters; list filters with AND, sort by `at` then `id`; return clones). PASS.
- [ ] **Step 4:** Hook tests: mutating a listed record does not change the next `list`; the same record built with keys in another order records without `conflict`; "same calls give same results". PASS.
- [ ] **Step 5:** Per-task gate → PASS. Commit `feat(contracts): add UsagePort with in-memory fake and contract suite`.

---

## Task 10: Entry points and final gate — implements 10

**Covers:** 10.1, 10.2, 10.3, 10.4
**Difficulty:** Easy
**Blocked by:** Task 2, Task 3, Task 4, Task 5, Task 6, Task 7, Task 8, Task 9

**Files:**
- Create: `packages/contracts/src/fakes/index.ts`, `packages/contracts/src/testing/index.ts`, `packages/contracts/src/system/index.ts`, `tests/repo/contracts-entries.test.ts`, `tests/repo/contracts-broken-fake.test.ts`, `tests/repo/fixtures/broken-clock.fixture.ts`
- Modify: `tests/repo/contracts-guard.test.ts`
- Modify: `packages/contracts/package.json` (`exports`), `packages/contracts/src/index.ts`, root `package.json` (`devDependencies`), `bun.lock`

**Interfaces:** Consumes every export of Tasks 1–9. Produces the four entries listed in Contracts.

- [ ] **Step 1:** Root `src/index.ts` re-exports kernel, `events/catalog.ts`, `events/port.ts`, every `ports/*/port.ts`, `ports/decider/validate.ts`. `fakes/index.ts` re-exports every `fake.ts`; `testing/index.ts` every suite; `system/index.ts` both system adapters. Add the four `exports` keys.
- [ ] **Step 2:** Add `"@livespec/contracts": "workspace:*"` to root `devDependencies`; `bun install`. Expected: `node_modules/@livespec/contracts` resolves (Bun's isolated linker links a workspace only when a manifest declares it).
- [ ] **Step 3: Test** `tests/repo/contracts-entries.test.ts`: imports `CAPABILITY_TAGS` from `@livespec/contracts`, `ManualClock` from `@livespec/contracts/fakes`, `describeClockContract` from `@livespec/contracts/testing`, `systemClock` from `@livespec/contracts/system`, and calls `describeClockContract("entries", () => ({ clock: systemClock }))`; asserts `CAPABILITY_TAGS.length === 14` and `new ManualClock(new Date(0)).now().getTime() === 0`. Extend the guard test: modules reachable from the root, `fakes` and `system` entry files (walk relative imports from each entry) never import `bun:test`. Run → PASS.
- [ ] **Step 4: Broken-fake test** fixture `tests/repo/fixtures/broken-clock.fixture.ts` (not `*.test.ts`, so plain `bun test` skips it; tsc still checks it) runs `describeClockContract("broken", …)` from `@livespec/contracts/testing` against a clock returning the same shared `Date` object; `tests/repo/contracts-broken-fake.test.ts` runs it with `Bun.spawn(["bun", "test", "./tests/repo/fixtures/broken-clock.fixture.ts"], { cwd: ROOT })` and asserts a non-zero exit and that the output names "returned dates are independent". PASS.
- [ ] **Step 5:** `bun run check` → PASS (typecheck, lint, format check, all tests, web build). Commit `feat(contracts): expose root, fakes, testing and system entries`.

---

## Scenario → test

Paths are under `packages/contracts/src/` unless they start with `tests/`.

- Entry points resolve → `tests/repo/contracts-entries.test.ts` + `bun run check` (Task 10)
- No dependencies declared → `tests/repo/contracts-guard.test.ts` "no dependencies"
- Test runner stays out of production entries → `tests/repo/contracts-guard.test.ts` "entries never reach bun:test" (Task 10 Step 3)
- Foreign import is rejected → `tests/repo/contracts-guard.test.ts` "foreign imports" + `findViolations` self-test
- Ambient time or randomness is rejected → `tests/repo/contracts-guard.test.ts` "ambient time and randomness" + self-test
- Success and failure are distinguishable → `kernel/result.test.ts`
- Port failures are values → every suite's not-found test (`testing/forge.ts` "unknown issue", `testing/git.ts` "unknown ref", `testing/agent-session.ts` "unknown session")
- Valid raw id is branded → `kernel/ids.test.ts`
- Invalid raw id is rejected → `kernel/ids.test.ts`
- Kinds do not mix → `kernel/ids.test.ts` `@ts-expect-error` + `bun run typecheck`
- Unordered sets hold the approved values → `kernel/values.test.ts`
- Ordered sets keep their order → `kernel/values.test.ts`
- Change statuses follow the precedence → `kernel/values.test.ts`
- Guard accepts members only → `kernel/values.test.ts`
- Tags match the approved list → `kernel/values.test.ts`
- Traits match the approved list → `kernel/values.test.ts`
- Superseded tags are absent → `kernel/values.test.ts`
- Need weights → `kernel/values.test.ts`
- Usage adds field by field → `kernel/records.test.ts`
- Model references compare by value → `kernel/records.test.ts`
- Every port has a suite run against its fake → the nine `fake.test.ts` / `system.test.ts` files
- Subjects carry adapter fixtures → typecheck of the `*Subject` types in `testing/*.ts` (Contracts table)
- A broken fake fails its suite → `tests/repo/contracts-broken-fake.test.ts` (Task 10 Step 4)
- Time does not go backwards → `testing/clock.ts`
- Returned dates are independent → `testing/clock.ts`
- Manual clock moves only when told → `ports/clock/fake.test.ts`
- Ids are unique and valid → `testing/id-generator.ts`
- Sequential ids are predictable → `ports/id-generator/fake.test.ts`
- Catalog is closed and complete → `events/catalog.test.ts`
- Payloads carry their subjects → `events/catalog.ts` typecheck (`EventPayloads`) + `events/catalog.test.ts` building one event per type
- Handlers switch exhaustively → `events/catalog.test.ts` `@ts-expect-error`
- Delivery follows order → `testing/event-bus.ts`
- Type filter and wildcard → `testing/event-bus.ts`
- Unsubscribed handler receives nothing → `testing/event-bus.ts`
- Failing handler is isolated → `testing/event-bus.ts`
- Created issue reads back → `testing/forge.ts`
- Labels are added and removed → `testing/forge.ts`
- Search finds an issue by its title → `testing/forge.ts`
- Open issues are listed → `testing/forge.ts`
- Closed issue leaves the open list → `testing/forge.ts`
- Reachable repositories include the fixture → `testing/forge.ts`
- Pull request lifecycle → `testing/forge.ts`
- Pull request without checks → `testing/forge.ts`
- Squash merge requires the expected head → `testing/forge.ts`
- Squash merge closes the pull request → `testing/forge.ts`
- Merged pull request cannot merge again → `testing/forge.ts`
- Closed pull request → `testing/forge.ts`
- Issue body carries the marker → `testing/forge.ts`
- Comment carries the marker → `testing/forge.ts`
- Pull request body carries the marker → `testing/forge.ts`
- Pull request comment carries the marker → `testing/forge.ts`
- Unknown issue is not found → `testing/forge.ts`
- Clone checks out the default branch → `testing/git.ts`
- Config value round-trips → `testing/git.ts`
- Exclude patterns are kept → `testing/git.ts`
- Fetch sees new remote commits → `testing/git.ts`
- Worktree on a new branch → `testing/git.ts`
- Existing branch or path is refused → `testing/git.ts`
- Removing a dirty worktree needs force → `testing/git.ts`
- Commit records message and trailers → `testing/git.ts`
- Nothing to commit → `testing/git.ts`
- Dirty status lists changed paths → `testing/git.ts`
- Ancestry is reported → `testing/git.ts`
- Clean merge creates a merge commit → `testing/git.ts`
- Conflicting merge is reported → `testing/git.ts`
- Fast-forward succeeds or refuses → `testing/git.ts`
- Push publishes a branch → `testing/git.ts`
- Non-fast-forward push is rejected → `testing/git.ts`
- Unknown ref is not found → `testing/git.ts`
- Exit zero is green → `testing/verify.ts`
- Non-zero exit is red → `testing/verify.ts`
- Missing command cannot run → `testing/verify.ts`
- Timeout cannot run → `testing/verify.ts`
- Cancellation cannot run → `testing/verify.ts`
- Missing directory cannot run → `testing/verify.ts`
- Secrets are redacted → `testing/verify.ts` + `ports/verify/port.test.ts`
- Output is truncated to its tail → `testing/verify.ts` + `ports/verify/port.test.ts`
- Valid session answer is returned → `testing/decider.ts` + `ports/decider/validate.test.ts`
- Build-mode answer is returned → `testing/decider.ts`
- Scoring answer is returned → `testing/decider.ts`
- Answer naming an unoffered model is invalid → `testing/decider.ts` + `validate.test.ts`
- Answer naming an unoffered effort is invalid → `testing/decider.ts` + `validate.test.ts`
- Out-of-set values are invalid → `testing/decider.ts` + `validate.test.ts`
- Incomplete scoring is invalid → `testing/decider.ts` + `validate.test.ts`
- Timeout is a value → `testing/decider.ts`
- Interrupt ends the turn → `testing/agent-session.ts`
- Resume keeps the agent session → `testing/agent-session.ts`
- Unknown session is not found → `testing/agent-session.ts`
- Close ends the session → `testing/agent-session.ts`
- Effort can be set on an open session → `testing/agent-session.ts`
- Delivery to an idle session starts a turn → `testing/agent-session.ts`
- Delivery to a running session steers → `testing/agent-session.ts`
- Repeated delivery is idempotent → `testing/agent-session.ts`
- Closed session refuses delivery → `testing/agent-session.ts`
- Turn end carries usage → `testing/agent-session.ts`
- Records list in time order → `testing/usage.ts`
- Records filter by project → `testing/usage.ts`
- Records filter by session and time range → `testing/usage.ts`
- Recording is idempotent → `testing/usage.ts`
- Conflicting record is refused → `testing/usage.ts`
- Retention deletes old records only → `testing/usage.ts`
- Fakes are repeatable → "same calls give same results" in `ports/{forge,git,verify,decider,agent-session,usage}/fake.test.ts` and `events/fake.test.ts`
- Forge checks can be arranged → `ports/forge/fake.test.ts`
- Decider failures can be arranged → `ports/decider/fake.test.ts`
- Delivered Inputs are recorded → `ports/agent-session/fake.test.ts`
