# decider-system-one Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Provide the global decider list (System One compatible deciders in front of the rules) that answers session, effort, build-mode and scoring decisions, validates and records them, and publishes `decider.decided`.

**Architecture:** A new package `@livespec/decider-system-one` with a pure `domain` (entries, strategy order, effort score and level, re-decision policy, wire mapping), a `server` entry (list service, System One client, SQLite store under the migration set `deciders`) and a `fakes` entry (in-memory store, scripted transport). Each entry is a `DeciderPort`; the service walks them, validates with the `@livespec/contracts` validators and calls the caller's rules thunk only for session and build-mode decisions after every entry failed.

**Tech Stack:** TypeScript on Bun (`bun test`), Kysely on the `@livespec/store` SQLite store, platform `fetch`, `@livespec/contracts` ports (`DeciderPort`, `Clock`, `IdGenerator`, `Logger`, `Tracer`, `EventBus`), `@livespec/decider` (`orRules`). No new third-party dependency.

## Global Constraints

- Bun only (`bun`, `bunx`); exact versions; English for code, docs and commits; TDD (failing test first).
- `src/domain` imports only `@livespec/contracts`, `@livespec/decider` and relative modules, and has no `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.` (enforced by a `tests/repo` guard on comment-stripped code).
- No module reads `process.env`, `Bun.env` or argv; the key value comes only from the injected `EnvReader`. `AppConfig` gets no new key.
- No decision threshold as a constant in logic: cut points and `lowerMargin` are stored parameters; the seed values exist only in `EFFORT_SEED`, which `store.seed()` writes into the `decider_effort_params` rows once; the logic reads only the stored parameters (`0.98`, `1.43`, `2.06`, `0.1` for each of `budget`, `standard`, `premium`).
- A valid decider answer is final; no risk floor, ceiling or `confidence` gate; risk is request context only.
- Transport: HTTPS or loopback only, no credentials in the URL, no redirect, no retry, body cap 262144 bytes; the key, headers and body never appear in errors, spans or logs.
- Services follow the pools pattern: serial mutations, `publishAfterCommit` for events, spans through `Tracer`, logs through `Logger`.
- Follow the `coding-standards` and `ddd-standards` skills; split by responsibility (no god function or closure holding several states).

## Review Focus

- Two entries answer the same request in a race with a round-robin cursor: the cursor and the start index must stay consistent under serial execution.
- An entry whose answer lists a model or effort not offered must never leak into the result or the record (the unoffered value is not stored as the answer).
- A key variable that is set but empty, or a key containing whitespace or newline, must make the entry `unavailable` without a request, and must not appear in any message.
- An all-zero or missing probability map must not divide by zero; the answer's own level is used.
- A `current` effort of `max` or a level the model does not offer must not crash the lowering comparison.
- The same milestone id arriving twice concurrently must produce one call and one record.
- A store write failure after a valid answer must fail the decision with an error, not publish an event.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EffortDecision` | modified | `{ effort: Effort; reason: string; probabilities?: Readonly<Partial<Record<Effort, number>>> }` in `packages/contracts/src/ports/decider/port.ts` | public |
| `validateEffortDecision` | modified | unchanged signature; when `probabilities` is present its keys MUST equal `req.offeredEfforts` and each value be finite in 0..1, else `invalid-answer`; the result copies the map | public |
| `DeciderEntry` | new | `{ id: string; url: string; model: string; keyEnv: string; timeoutMs: number; enabled: boolean; position: number }` | public |
| `DeciderStrategy` | new | `"ordered" \| "round-robin" \| "random"` | public |
| `EntryDraft` | new | `Omit<DeciderEntry, "position" \| "enabled"> & { enabled?: boolean }` | public |
| `EntryIssue` / `EntryError` | new | `{ field: "id"\|"url"\|"model"\|"keyEnv"\|"timeoutMs"; message: string }`; errors `invalid-entry` (with `issues`), `entry-exists`, `not-found` | public |
| `EffortParameters` | new | `{ mode: ProjectMode; lowMax: number; mediumMax: number; highMax: number; lowerMargin: number }`; validated: finite, cuts in 0..3 strictly increasing, margin in 0..1, else `invalid-parameters` | public |
| `EFFORT_SEED` | new | `readonly EffortParameters[]` for `budget`, `standard`, `premium`, each `0.98 / 1.43 / 2.06 / 0.1` | no |
| `effortScore` | new | `(probabilities: Partial<Record<Effort, number>> \| undefined, offered: readonly Effort[]) => number \| undefined` | no |
| `effortLevel` | new | `(input: { score: number \| undefined; answered: Effort; params: EffortParameters; offered: readonly Effort[]; current: Effort }) => { level: Effort; score?: number }` | no |
| `RedecisionInput` / `RedecisionOutcome` | new | input `{ sessionKind: "main"\|"shaping"\|"subagent"; breaksCache: boolean; milestone?: { kind: "phase"\|"gate"\|"answer"; id: string }; current: Effort; fixRound?: number; highest: Effort }`; outcome `{ action: "ask" } \| { action: "keep"; reason: string } \| { action: "fixed"; level: Effort }` | no |
| `DecisionKind` | new | `"session" \| "effort" \| "build-mode" \| "scoring"` | public |
| `DecisionRecord` | new | `{ id: string; projectId: ProjectId; changeId?: ChangeId; sessionId?: SessionId; milestoneId?: string; kind: DecisionKind; requestId: string; occurredAt: Date; entry: string; failedEntries: readonly string[]; answer: unknown; reason: string; effort?: { probabilities?: Partial<Record<Effort, number>>; score?: number; params: EffortParameters; level: Effort; noop: boolean } }` (`entry` is an entry id or `"rules"`) | public |
| `DeciderStore` | new | async port: `listEntries()`, `insertEntry(e)` (`entry-exists`), `saveEntry(e)`, `removeEntry(id)`, `reorder(ids)`, `getStrategy()`, `setStrategy(s)`, `getParameters(mode)`, `saveParameters(p)`, `seed()`, `insertDecision(r)`, `findDecisionByMilestone(sessionId, milestoneId)`, `listDecisions(changeId)`; `insertDecision` returns `Result<void, DomainError<"decision-exists">>` | no |
| `EnvReader` | new | `(name: string) => string \| undefined` | no |
| `SystemOneTransport` | new | `{ fetch(url: string, init: RequestInit): Promise<Response> }`, defaulting to the platform `fetch` with `redirect: "manual"`; replaced in tests | no |
| `createSystemOneDecider` | new | `(deps: { entry: DeciderEntry; env: EnvReader; transport: SystemOneTransport; logger: Logger }) => DeciderPort` | public |
| `validateEntry` / `validateParameters` | new | `(draft: EntryDraft) => Result<EntryDraft, EntryError>`; `(p: EffortParameters) => Result<EffortParameters, DomainError<"invalid-parameters">>` | no |
| `offerableEfforts` | new | `(supported: readonly Effort[]) => readonly Effort[]` (`low`, `medium`, `high`, `xhigh` in that order, only those supported) | no |
| `startOrder` / `walk` | new | `startOrder(entries, strategy, lastStartId, random) => { order: DeciderEntry[]; startId?: string }`; `walk(order, ask) => Promise<{ entry?: string; value?: T; failed: string[] }>` | no |
| `DeciderContext` / `encodeDeciderContext` / `decodeDeciderContext` | new | `{ targetMix: ModeTarget; riskSignals: readonly string[] }`; `(c: DeciderContext) => string` (JSON) and `(s: string \| undefined) => DeciderContext`; carried in the existing `context?: string` of the session and effort requests, so no port type changes | no |
| `decideRedecision` | new | `(input: RedecisionInput) => RedecisionOutcome` | no |
| `DecisionOutcome<T>` | new | `{ value: T; source: "decider" \| "rules" \| "kept"; entry: string; failedEntries: readonly string[]; recordId: string }` (`kept` is an effort failure that keeps the current level; `entry` is then `rules`) | public |
| `deciderStoreContract` / `memoryDeciderStore` / `sqliteDeciderStore` / `decidersMigrations` | new | `(setup) => void`; `() => DeciderStore`; `(db: Kysely<DecidersTables>) => DeciderStore`; `ModuleMigrations` for module `deciders` | no |
| `DeciderList` (service) | new | `{ decideSession(req, ctx, rules: () => SessionDecision), decideEffort(req, ctx), decideBuildMode(req, ctx, rules: () => BuildModeDecision), scoreModel(req, ctx), listDeciders(), listDecisions(changeId), addEntry, editEntry, removeEntry, setEnabled, reorderEntries, setStrategy }`; `ctx = { projectId; changeId?; sessionId?; mode: ProjectMode; riskSignals: readonly string[]; supportedEfforts: readonly Effort[]; ...RedecisionInput }` (`milestone` comes only from `RedecisionInput`; without `sessionId` the dedupe key is `milestoneId` alone); every decision method returns `Result<DecisionOutcome<…>, DomainError<"unavailable" \| "store-failed">>` (scoring and effort never call rules; session and build-mode always succeed through the thunk) | public |
| `createDeciderList` | new | `(deps: { store: DeciderStore; ports: (e: DeciderEntry) => DeciderPort; random: (n: number) => number; clock: Clock; ids: IdGenerator; bus: EventBus; logger: Logger; tracer: Tracer }) => DeciderList` | public |
| migration set `deciders` | new | tables `decider_entries`, `decider_settings`, `decider_effort_params`, `decider_decisions` with a unique index on `(session_id, milestone_id)` where `milestone_id` is not null and an index on `(change_id, occurred_at)` | no |
| `decider.decided` payload | unchanged | `{ decision; entry; failedEntries }` from `domain-contracts` | public |

---

## Task 1: Effort probabilities in domain-contracts — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify (`fake.ts` needs no change: it already clones the validated result): `packages/contracts/src/ports/decider/port.ts`, `packages/contracts/src/ports/decider/validate.ts`, `packages/contracts/src/ports/decider/validate.test.ts`, `packages/contracts/src/ports/decider/fake.test.ts`, `packages/contracts/src/testing/decider.ts`

**Interfaces:**
- Produces: `EffortDecision` and `validateEffortDecision` (Contracts).

- [ ] **Step 1:** Write failing tests in `validate.test.ts`: an effort answer with offered probabilities returns them; no probabilities returns none; probabilities missing an offered key, naming an unoffered key, or holding `1.2` or `NaN` give `invalid-answer`.
- [ ] **Step 2:** Run `bun test packages/contracts/src/ports/decider/validate.test.ts`; expect FAIL on the new cases.
- [ ] **Step 3:** Add optional `probabilities` to `EffortDecision`; in `validateEffortDecision` check keys equal `req.offeredEfforts` and values finite 0..1, and copy the map into the result.
- [ ] **Step 4:** Add a `fake.test.ts` case: arrange `answerNext("effort", { effort, reason, probabilities })`, assert the result holds the same values and mutating the arranged object afterwards does not change it. Add the same case to `describeDeciderContract` in `testing/decider.ts`.
- [ ] **Step 5:** Run `bun test packages/contracts` and `bun run typecheck`; expect PASS.
- [ ] **Step 6:** Commit `feat(contracts): carry probabilities in the effort decision`.

---

## Task 2: Package scaffold, domain values and entry validation — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/decider-system-one/package.json`, `packages/decider-system-one/src/index.ts`, `src/domain/entry.ts`, `src/domain/entry.test.ts`, `src/domain/records.ts`, `src/domain/effort-params.ts` (the `EffortParameters` type only), `src/server/index.ts`, `src/fakes/index.ts`, `src/testing/index.ts`, `tests/repo/decider-system-one-guard.test.ts`, `tests/repo/decider-system-one-entries.test.ts`
- Modify: root `package.json` and `apps/web/package.json` (workspace dependency), `bun.lock`

**Interfaces:**
- Produces: `DeciderEntry`, `EntryDraft`, `EntryIssue`, `DeciderStrategy`, `DecisionKind`, `DecisionRecord`, `EffortParameters` (type), `validateEntry(draft): Result<EntryDraft, EntryError>` (Contracts).

- [ ] **Step 1:** Copy the shape of `packages/model-pools/package.json` (exports `.`, `./server`, `./fakes`, `./testing`; dependencies `@livespec/contracts`, `@livespec/decider`, `@livespec/store`, `kysely` at the exact versions the repo uses); add the package as `workspace:*` to the root and `apps/web`; run `bun install`.
- [ ] **Step 2:** Write `tests/repo/decider-system-one-guard.test.ts` from `tests/repo/decider-guard.test.ts` (path `packages/decider-system-one/src/domain/`, allowed imports `@livespec/contracts`, `@livespec/decider` and relative); include the case that a file with `Math.random()` is reported. Write `decider-system-one-entries.test.ts` importing the four entries.
- [ ] **Step 3:** Run `bun test tests/repo/decider-system-one-*`; expect FAIL (no sources yet), then create empty entry files so imports resolve and the guard passes.
- [ ] **Step 4:** Write failing `entry.test.ts` for `validateEntry`: valid HTTPS entry; `http://decider.example.com/v1` refused with a `url` issue; `http://127.0.0.1:8080/v1`, `http://localhost:1/x` and `http://[::1]:1/x` accepted (host checked on the parsed URL); a URL with user or password refused; key variable `my key` refused (`/^[A-Za-z_][A-Za-z0-9_]*$/`); empty model and timeout `0` both reported.
- [ ] **Step 5:** Implement `validateEntry` in `src/domain/entry.ts` and the type files; run `bun test packages/decider-system-one tests/repo` and `bun run typecheck`; expect PASS.
- [ ] **Step 6:** Commit `feat(decider-system-one): scaffold the package and validate entries`.

---

## Task 3: Effort score, level mapping and re-decision policy — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `packages/decider-system-one/src/domain/effort-score.ts`, `effort-score.test.ts`, `effort-level.ts`, `effort-level.test.ts`, `effort-params.test.ts`, `redecision.ts`, `redecision.test.ts`, `offered.ts`, `offered.test.ts`
- Modify: `src/domain/effort-params.ts` (add `validateParameters` and `EFFORT_SEED` to the type created in Task 2)

**Interfaces:**
- Consumes: `EffortParameters` (type, Task 2).
- Produces: `offerableEfforts`, `effortScore`, `effortLevel`, `validateParameters`, `EFFORT_SEED`, `decideRedecision` (Contracts).

- [ ] **Step 1:** Write failing `offered.test.ts`: a model supporting `low`, `high`, `xhigh`, `max` gives `low`, `high`, `xhigh`; `max` alone gives none; the order is `low`, `medium`, `high`, `xhigh`. Implement `offerableEfforts(supported)`. Then write failing `effort-score.test.ts`: probabilities 0.1/0.2/0.5/0.2 give `1.8`; offered `low`, `high`, `xhigh` with 0.1/0.5/0.4 give `2.2`; probabilities summing to 0.8 are scaled first; `undefined` or all zero give `undefined`.
- [ ] **Step 2:** Implement `effortScore`: `RANK = { low: 0, medium: 1, high: 2, xhigh: 3 }`, keep the offered levels that have a rank, renormalise by their sum, return `Math.round(Σ rank × p̂ × 1000) / 1000`, `undefined` when the sum is not above 0.
- [ ] **Step 3:** Write failing `effort-level.test.ts` for every scenario of "Effort level from cut points" using the seed (cuts `0.98/1.43/2.06`, margin `0.1`): scores `0.5/1.2/1.8/2.5` map to `low/medium/high/xhigh`; `0.98` gives `low`; current `high` with `1.41` stays and with `1.30` becomes `medium`; current `low` with `1.44` becomes `high`; `highMax` edited to `1.9` with `2.0` gives `xhigh`; no score returns the answered level; `medium` not offered with a `medium` target gives `low`; a current of `max` is compared as `xhigh`.
- [ ] **Step 4:** Implement `effortLevel`: map by bands, replace an unoffered level by the nearest offered (lower on a tie), then compare with the current level, treating `max` or a level the request did not offer as `xhigh`: when the mapped level ranks below that current level, return it only if `score <= upperCut(mappedLevel) − lowerMargin` (`upperCut` is `lowMax` for `low`, `mediumMax` for `medium`, `highMax` for `high`), else return the current level unchanged; when the mapped level is equal or higher, return it as is. Return the score used.
- [ ] **Step 5:** Write failing `effort-params.test.ts` (cuts out of order, margin 1.5, non-finite values give `invalid-parameters`; the seed passes validation and has the three modes) and implement `validateParameters` and `EFFORT_SEED`.
- [ ] **Step 6:** Write failing `redecision.test.ts` (main/shaping on an unflagged model with each milestone kind gives `ask`; chat message, no milestone, subagent and flagged model give `keep`; fix round 5 gives `fixed` with `max` when `highest` is `max`, else `highest`) and implement `decideRedecision` as a pure function; dedupe stays in the service.
- [ ] **Step 7:** Run `bun test packages/decider-system-one tests/repo`; expect PASS. Commit `feat(decider-system-one): effort score, level mapping and re-decision policy`.

---

## Task 4: Strategy order and answer walk — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create: `packages/decider-system-one/src/domain/start-order.ts`, `start-order.test.ts`, `src/server/walk.ts`, `src/server/walk.test.ts`

**Interfaces:**
- Consumes: `DeciderEntry`, `DeciderStrategy`, `DeciderPort`, `ScriptedDecider` (`@livespec/contracts/fakes`).
- Produces: `startOrder(entries, strategy, lastStartId, random): { order: DeciderEntry[]; startId: string | undefined }`; `walk(order, ask): Promise<{ entry?: string; value?: T; failed: string[] }>`.

- [ ] **Step 1:** Write failing `start-order.test.ts`: `ordered` starts at A each time; `round-robin` over A, B, C gives A, B, C then A; `random` with source returning 1 then 2 starts at B then C; the order wraps (start B → B, C, A); disabled entries are skipped.
- [ ] **Step 2:** Implement `startOrder` with `random(n)` returning an index in `0..n−1`; the round-robin cursor is the id of the entry that started the previous request, passed in and returned as `startId`; when that entry was removed, disabled or is absent, the start is the first enabled entry. Add failing tests for removal and disabling of the last start entry and for an edit that reorders entries.
- [ ] **Step 3:** Write failing `walk.test.ts` with `ScriptedDecider` entries: timeout then answer gives the second entry and `failed ["A"]`; an unoffered model counts as failed; every entry failing returns no value and `failed` in order; a disabled entry is never asked.
- [ ] **Step 4:** Implement `walk(order, ask)` calling `ask(entry)` once per entry in order and stopping at the first `ok`.
- [ ] **Step 5:** Run `bun test packages/decider-system-one`; expect PASS. Commit `feat(decider-system-one): strategy start order and answer walk`.

---

## Task 5: System One transport — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `packages/decider-system-one/src/domain/wire.ts`, `wire.test.ts`, `src/server/system-one-client.ts`, `src/server/system-one-client.test.ts`

**Interfaces:**
- Consumes: `DeciderEntry`, `EnvReader`, `SystemOneTransport`, the request and answer types of `DeciderPort`.
- Produces: `createSystemOneDecider` (Contracts); `toQuestions(kind, request)` and `fromAnswers(kind, request, answers)` in `domain/wire.ts`.

- [ ] **Step 1:** Read pi-jev-pilot `docs/jev-contract.md` (Transport, Validation) for the wire shapes; write failing `wire.test.ts`: a session request becomes a `choice` over candidate ids and one over offered efforts; scoring becomes a tier `choice` plus one `noul` per tag and trait; answers map back to the `DeciderPort` shapes, an effort `choice` carries `probabilities` when its keys equal the options, a choice outside the options or a malformed `noul` gives `invalid-answer`.
- [ ] **Step 2:** Implement `wire.ts` (pure). `toQuestions(kind, request)` reads the work profile (role, phase kind, tag needs), mode, frontier flag, attempt, tried models, implementer model and candidates from the request, and the target mix and risk signals from the request's existing `context` string, which the service fills with `encodeDeciderContext({ targetMix, riskSignals })` (JSON) and the wire reads with `decodeDeciderContext` (a missing or malformed value gives empty context, never an error); all go into `state`; the efforts offered are exactly the request's `offeredEfforts` (already restricted by the service). Add a failing test first that `state` holds each of these fields and that risk signals change nothing but `state`; add round-trip and malformed-input tests for `encodeDeciderContext` and `decodeDeciderContext`.
- [ ] **Step 3:** Write failing client tests with a fake `SystemOneTransport`: the bearer header and model are sent in one POST; unset or empty key gives `unavailable` with zero calls; a `302` and a `500` give `unavailable` with one call; a stalled body past `timeoutMs` gives `timeout` (use an injectable timer or a short timeout); a body over 262144 bytes (by `Content-Length` and while reading) gives `unavailable`; a non-JSON body or no `answers` gives `invalid-answer`; the error message, the logger calls and thrown values never contain the key, a header or the body.
- [ ] **Step 4:** Implement `createSystemOneDecider` with `AbortController`, `redirect: "manual"`, a streamed body reader that stops at the cap, and error mapping; validate the mapped result with the `@livespec/contracts` validators.
- [ ] **Step 5:** Run `bun test packages/decider-system-one`; expect PASS. Commit `feat(decider-system-one): System One wire mapping and client`.

---

## Task 6: Store, fakes and contract tests — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3

**Files:**
- Create: `packages/decider-system-one/src/server/ports.ts`, `src/testing/store-contract.ts`, `src/fakes/memory-store.ts`, `src/fakes/memory-store.test.ts`, `src/fakes/scripted-transport.ts`, `src/store/migrations.ts`, `src/store/schema.ts`, `src/store/rows.ts`, `src/store/sqlite-store.ts`, `src/store/sqlite-store.test.ts`, `src/store/migrations.test.ts`
- Modify: `src/testing/index.ts`, `src/fakes/index.ts`, `src/server/index.ts`

**Interfaces:**
- Consumes: `EffortParameters`, `EFFORT_SEED`, `DecisionRecord`, `DeciderEntry`.
- Produces: `DeciderStore` (Contracts); `deciderStoreContract(setup)`; `memoryDeciderStore()`; `sqliteDeciderStore(db)`; `decidersMigrations`.

- [ ] **Step 1:** Define `DeciderStore` in `server/ports.ts` and write `store-contract.ts` (modelled on `packages/model-pools/src/testing/repository-contract.ts`) covering: entries insert/duplicate/save/remove/order, strategy default `ordered` and set, `seed()` creates three mode rows and does not overwrite an edited value, invalid parameters refused, decisions insert and list by change in time order (another change excluded), `findDecisionByMilestone` by `(sessionId, milestoneId)`, and a second insert for the same milestone returns `decision-exists`.
- [ ] **Step 2:** Write `memory-store.test.ts` calling the contract; run it and expect FAIL; implement `memoryDeciderStore()` and `scripted-transport.ts` (a `SystemOneTransport` with queued responses, stalls and a call counter); expect PASS.
- [ ] **Step 3:** Write the migration set `deciders` (tables and indexes of Contracts) in `migrations.ts` with a migrations test on a test store, then `schema.ts` and `rows.ts` (JSON columns for `failed_entries`, `answer`, `effort`).
- [ ] **Step 4:** Implement `sqliteDeciderStore(db)` with one query per table for the list reads and the duplicate-key mapping used by `sqlitePoolsRepository`; write `sqlite-store.test.ts` running the same contract on a test store.
- [ ] **Step 5:** Run `bun test packages/decider-system-one`; expect both stores PASS. Commit `feat(decider-system-one): decider store with in-memory and SQLite implementations`.

---

## Task 7: List service, reads, events and tracing — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Very Hard
**Blocked by:** Task 1, Task 3, Task 4, Task 5, Task 6

**Files:**
- Create: `packages/decider-system-one/src/server/decider-list.ts`, `decider-list.test.ts`, `src/server/decisions.ts`, `src/server/decisions.test.ts`, `src/server/entry-management.ts`, `src/server/entry-management.test.ts`, `src/server/decision-events.ts`, `src/server/reads.ts`, `src/server/reads.test.ts`, `src/server/decider-list.e2e.test.ts`
- Modify: `src/server/index.ts`, `src/index.ts`

**Interfaces:**
- Consumes: everything above plus `orRules` (`@livespec/decider`), `publishAfterCommit` (`@livespec/contracts/app`), `Tracer`, `Logger`, `Clock`, `IdGenerator`.
- Produces: `createDeciderList` and `DeciderList` (Contracts).

- [ ] **Step 1:** Write failing `decisions.test.ts` for the request context and the walk: the request each entry receives lists the given candidates in the same order with tier, scores and cost; the offered efforts are `offerableEfforts` of the model's supported efforts (`max` never sent); the `context` string of the request holds the target mix from `MODE_TARGETS[mode]` of `@livespec/decider` and the risk signals from `ctx.riskSignals` (through `encodeDeciderContext`). Then the rules behaviour: timeout then answer records entry `B` and failed `["A"]` with the rules thunk uncalled; all failing calls the thunk once with entry `rules`; no enabled entry; unoffered model and effort rejected; a valid answer is returned unchanged; effort decisions and scoring never call a rules thunk. Implement `decisions.ts` (one function per kind, each small) using `startOrder`, `walk` and `orRules`.
- [ ] **Step 2:** Concurrency mechanism, with a failing test first for each: (a) the start of each decision is reserved through the service's serial helper (`reserveStart()` reads entries, strategy and cursor, picks the order and stores the new cursor inside one serial step; the asking happens outside it), so two decisions started together start at different entries; (b) an in-flight map keyed `sessionId:milestoneId` makes a second concurrent call await the first and return its result; (c) `insertDecision` conflicts on the unique `(session_id, milestone_id)` index return the stored decision instead of failing. Then add failing tests for the effort path: score, level, margin and no-op recorded; a repeated milestone id returns the recorded decision with no entry call; two concurrent calls for one id make one call; failure keeps the current level and records entry `rules` with the failed entries; fix round 5 records a decision with entry `rules` and no call; `keep` outcomes make no call; scoring failure returns `unavailable` and still records and publishes. Wire `decideRedecision`, `effortScore`, `effortLevel` and the store parameters into the effort decision.
- [ ] **Step 3:** Write failing event tests: one `decider.decided` per decision after the record is stored, carrying `decision`, `entry`, `failedEntries`; entry `rules` for fallbacks; a rejecting bus does not fail the decision; a rejecting `insertDecision` fails it with an error and publishes nothing. Implement `decision-events.ts` with `publishAfterCommit`.
- [ ] **Step 4:** Write failing `entry-management.test.ts` (add, edit, disable, reorder, remove, set strategy, duplicate id, rules not removable with `not-found`) and implement it with the serial helper pattern of `packages/model-pools/src/server/serial.ts`; entries are validated with `validateEntry`.
- [ ] **Step 5:** Write failing `reads.test.ts` (`listDeciders` returns entries in position order with the strategy and no key value; `listDecisions` returns one change's decisions in time order; a counting store shows the same read count for 5 and 500 decisions) and implement `reads.ts`.
- [ ] **Step 6:** Add tracing tests (span `deciders.session` with `decider.entry` equal to the answering entry; `deciders.scoring` with `error.code` `unavailable` on failure; logs hold entry ids and outcomes only) and wrap each decision in `tracer.span`.
- [ ] **Step 7:** Write `decider-list.e2e.test.ts` on the SQLite store with `ScriptedDecider` entries, an in-memory bus, the fake tracer and a counting store: all four kinds, round-robin start rotation across requests, fallbacks, and a full restart of the service on the same store (milestone dedupe survives, the cursor starts again at the first entry).
- [ ] **Step 8:** Run `bun test packages/decider-system-one` and `bun run typecheck`; expect PASS. Commit `feat(decider-system-one): decider list service`.

---

## Task 8: Composition root — implements 8

**Covers:** 8.1
**Difficulty:** Normal
**Blocked by:** Task 7

**Files:**
- Modify: `apps/web/src/lib/server/composition/tokens.ts`, `apps/web/src/lib/server/composition/wire.ts`, `apps/web/src/lib/server/composition/compose.ts`, `tests/web/composition/wire.test.ts` (add `decidersMigrations` to `MODULES`), `tests/web/composition/compose.test.ts`
- Create: `apps/web/src/lib/server/composition/wire-deciders.ts`

**Interfaces:**
- Consumes: `createDeciderList`, `sqliteDeciderStore`, `decidersMigrations`, `createSystemOneDecider`, the container's `Clock`, `IdGenerator`, `EventBus`, `Logger`, `Tracer`.
- Produces: tokens `DeciderListToken` and `DeciderStoreToken`; the `EnvReader` is bound from the environment captured by the composition root's caller, not read by the module.

- [ ] **Step 1:** In `tests/web/composition/wire.test.ts` write a failing case: a container built from an `AppConfig` on a temporary data dir resolves `DeciderListToken`, `listDeciders()` returns no entries with strategy `ordered`, and the effort parameter seed exists for the three modes.
- [ ] **Step 2:** Add the migration set to `compose.ts` next to `poolsMigrations`, the tokens to `tokens.ts` and the binding in `wire-deciders.ts` (called from `wire.ts`), using `deps.env` (already received by `composeApp`) for the `EnvReader`, the container's `Clock` and `IdGenerator`, and `Math.random`-based index selection supplied here, in the composition root, as the `random` dependency (the only place it is allowed).
- [ ] **Step 3:** Run `bun test apps/web tests/repo/config-env.test.ts` and `bun run check`; expect PASS, with no new `process.env` read and no `AppConfig` change.
- [ ] **Step 4:** Commit `feat(web): bind the decider list in the composition root`.

---

## Scenario → test

decider-system-one:
- Stores behave alike → `src/fakes/memory-store.test.ts` and `src/store/sqlite-store.test.ts` (shared `deciderStoreContract`)
- Domain stays pure → `tests/repo/decider-system-one-guard.test.ts`
- Guard catches an impure call → `tests/repo/decider-system-one-guard.test.ts` (fixture with `Math.random()`)
- Valid entry is added → `src/server/entry-management.test.ts`
- Plain HTTP to a remote host is refused → `src/domain/entry.test.ts`
- Loopback HTTP is accepted → `src/domain/entry.test.ts`
- URL with credentials is refused → `src/domain/entry.test.ts`
- Bad key variable name is refused → `src/domain/entry.test.ts`
- Empty model and bad timeout are refused → `src/domain/entry.test.ts`
- Duplicate id is refused → `src/server/entry-management.test.ts`
- Edit, disable, reorder and remove → `src/server/entry-management.test.ts`
- Strategy is set → `src/server/entry-management.test.ts`
- Rules cannot be removed → `src/server/entry-management.test.ts`
- Ordered always starts first → `src/domain/start-order.test.ts`
- Round-robin rotates the start → `src/domain/start-order.test.ts`, `src/server/decider-list.e2e.test.ts`
- Random uses the injected source → `src/domain/start-order.test.ts`
- Wrap around after the start → `src/domain/start-order.test.ts`
- Disabled entry is skipped → `src/domain/start-order.test.ts`, `src/server/walk.test.ts`
- Timeout falls through to the next entry → `src/server/decisions.test.ts`
- All entries fail → `src/server/decisions.test.ts`
- No entry enabled → `src/server/decisions.test.ts`
- Unoffered model is rejected → `src/server/decisions.test.ts`
- Unoffered effort is rejected → `src/server/decisions.test.ts`
- No rule after a valid answer → `src/server/decisions.test.ts`
- Request carries the bearer token → `src/server/system-one-client.test.ts`
- Missing key → `src/server/system-one-client.test.ts`
- Redirect is not followed → `src/server/system-one-client.test.ts`
- Stalled body times out → `src/server/system-one-client.test.ts`
- Oversized body → `src/server/system-one-client.test.ts`
- Non-JSON body → `src/server/system-one-client.test.ts`
- Secrets never leak → `src/server/system-one-client.test.ts`
- Offered efforts end at xhigh → `src/domain/offered.test.ts`, `src/server/decisions.test.ts`
- Candidates pass through unchanged → `src/server/decisions.test.ts` (request seen by each entry), `src/domain/wire.test.ts`
- Score from probabilities → `src/domain/effort-score.test.ts`
- Probabilities are renormalised → `src/domain/effort-score.test.ts`
- No probabilities → `src/domain/effort-score.test.ts`
- Seed cut points → `src/domain/effort-level.test.ts`
- Score at a cut goes to the lower level → `src/domain/effort-level.test.ts`
- Lowering needs the margin → `src/domain/effort-level.test.ts`
- Raising has no margin → `src/domain/effort-level.test.ts`
- Edited parameters are used → `src/domain/effort-level.test.ts`
- Level without a score → `src/domain/effort-level.test.ts`
- Unoffered level is moved to the nearest → `src/domain/effort-level.test.ts`
- Seeding twice keeps edits → `src/testing/store-contract.ts` (run by both stores)
- Cuts out of order are refused → `src/domain/effort-params.test.ts`, `src/testing/store-contract.ts`
- Milestone of a main session → `src/domain/redecision.test.ts`, `src/server/decisions.test.ts`
- Chat message never asks → `src/domain/redecision.test.ts`
- Flagged model keeps its level → `src/domain/redecision.test.ts`
- Subagent keeps its level → `src/domain/redecision.test.ts`
- Dedupe on the milestone id → `src/server/decisions.test.ts`, `src/server/decider-list.e2e.test.ts`
- Same level is a no-op → `src/server/decisions.test.ts`
- Fix round five is max → `src/domain/redecision.test.ts`, `src/server/decisions.test.ts`
- Fix round five on a model without max → `src/domain/redecision.test.ts`
- Failure keeps the level → `src/server/decisions.test.ts`
- Build mode answered by an entry → `src/server/decisions.test.ts`
- Build mode falls back to rules → `src/server/decisions.test.ts`
- Scoring with all entries failed → `src/server/decisions.test.ts`
- Scoring is returned, not applied → `src/server/decisions.test.ts`
- Decision recorded and published → `src/server/decisions.test.ts`
- Rules decision is published → `src/server/decisions.test.ts`
- Effort record keeps the data for tuning → `src/server/decisions.test.ts`
- Failing bus does not fail the decision → `src/server/decisions.test.ts`
- List with strategy → `src/server/reads.test.ts`
- Decisions of a change → `src/server/reads.test.ts`
- Reads do not grow with rows → `src/server/reads.test.ts`
- Span of a decision → `src/server/decisions.test.ts`
- Failed scoring span → `src/server/decisions.test.ts`

domain-contracts (modified):
- Valid session answer is returned, Build-mode answer is returned, Scoring answer is returned, Scoring carries the cache-breaking trait → existing `packages/contracts/src/testing/decider.ts` suite (unchanged, rerun)
- Effort answer carries probabilities → `packages/contracts/src/ports/decider/validate.test.ts`
- Fake returns the probabilities → `packages/contracts/src/ports/decider/fake.test.ts` and `testing/decider.ts`
- Answer naming an unoffered model is invalid, Answer naming an unoffered effort is invalid, Out-of-set values are invalid, Incomplete scoring is invalid, Timeout is a value → existing `validate.test.ts` and the shared suite (unchanged, rerun)
- Invalid probabilities are invalid → `packages/contracts/src/ports/decider/validate.test.ts`
