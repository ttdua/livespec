# decider-redecision-risk Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** An effort re-decision asks the two risk questions, and a risk answer above 0.7 floors the effort at `high`, as at session creation.

**Architecture:** The effort path reuses the creation path: the same `riskQuestions()`, `readRisks()` and `riskFloor()`. The port's `EffortDecision` carries the answers, and rubric version 5 lets the risk questions look at the timeline and the triggers. Nothing is read from earlier decisions.

**Tech Stack:** TypeScript, Bun 1.5 test runner, SvelteKit composition tests. No new dependency.

## Global Constraints

- Code, comments and commits in English. TDD: see each test fail before the code changes.
- Test code lives under `packages/*/tests` and `tests/`, never under `src/`.
- No change to `domain/risk-floor.ts`, `src/store/`, `packages/session-pool/src` or the database schema.
- The threshold stays 0.7, strictly above. The risk anchors, effort instruction and levels stay as in rubric version 4.
- A fresh worktree needs `bun install --frozen-lockfile` before any test.
- Follow the `coding-standards` and `ddd-standards` skills. Lint suppressions are not allowed.

## Review Focus

- An entry that ignores the risk questions still decides the effort (Task 3, "Effort answer without risk answers is accepted").
- Risk answers without effort probabilities are still validated: `validateEffortDecision` returns early in that case today (Task 1).
- A replayed trigger returns the risk block of its record, with its probabilities (Task 3, "a replayed answer floor keeps its probabilities").
- The floor lands on the current level: a session at `high` whose score says `medium` with a high risk answer is a no-op that records the floor (Task 3, "an answer floor back to the current level is a no-op").
- Risk rises and falls in one session through the wired app (Task 4).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `RiskProbabilities` | new | `Readonly<{ irreversible?: number; security?: number }>`, exported from `@livespec/contracts` | yes |
| `SessionDecision.riskProbabilities` | modified | `readonly riskProbabilities?: RiskProbabilities` (same shape, now the named type) | yes |
| `EffortDecision` | modified | gains `readonly riskProbabilities?: RiskProbabilities` | yes |
| `validateEffortDecision` | modified | signature unchanged; returns `riskProbabilities` when present; `invalid-answer` on a non-object, an unknown key or a value outside 0 to 1 | yes |
| `RUBRIC_VERSION` | modified | `5` | no |
| `SESSION_RUBRIC.risks[*].instructions` | modified | the texts in Task 2, Step 3 | no |
| System One `effort` request | modified | `questions` holds `effort` (from two offered levels up), `risk:irreversible`, `risk:security`; `state` unchanged | yes |

---

## Task 1: Risk probabilities on an effort answer — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/decider/port.ts`, `packages/contracts/src/ports/decider/validate.ts`
- Test: `packages/contracts/tests/ports/decider/validate.test.ts`, `packages/contracts/tests/ports/decider/fake.test.ts`

**Interfaces:**
- Produces: `RiskProbabilities`, `EffortDecision.riskProbabilities`.

- [ ] **Step 1: Write the failing tests**

In `validate.test.ts`, `describe("validateEffortDecision")`:

```ts
const answered = { effort: "high", reason: "x" };
const probabilities = { low: 0.4, high: 0.6 };

test("effort answer carries risk probabilities", () => {
  const riskProbabilities = { security: 0.9 };
  for (const answer of [
    { ...answered, riskProbabilities },
    { ...answered, probabilities, riskProbabilities },
  ]) {
    const r = validateEffortDecision(effortReq, answer);
    expect(r.ok && r.value.riskProbabilities).toEqual(riskProbabilities);
  }
  const plain = validateEffortDecision(effortReq, { ...answered, probabilities });
  expect(plain.ok).toBe(true);
  expect(plain.ok && "riskProbabilities" in plain.value).toBe(false);
});

test("invalid effort risk probabilities are invalid", () => {
  for (const riskProbabilities of [{ security: 1.4 }, { other: 0.2 }, 0.5]) {
    expect(code(validateEffortDecision(effortReq, { ...answered, riskProbabilities }))).toBe(
      "invalid-answer",
    );
    expect(
      code(validateEffortDecision(effortReq, { ...answered, probabilities, riskProbabilities })),
    ).toBe("invalid-answer");
  }
});
```

In `fake.test.ts`, next to "a returned effort decision carries probabilities as a copy":

```ts
test("fake returns the risk probabilities of an effort answer", async () => {
  const decider = new ScriptedDecider();
  const arranged = {
    effort: "high",
    reason: "x",
    riskProbabilities: { irreversible: 0.2, security: 0.9 },
  };
  decider.answerNext("effort", arranged);
  const result = await decider.decideEffort(effortReq);
  if (!result.ok) throw new Error("expected ok");
  expect(result.value.riskProbabilities).toEqual(arranged.riskProbabilities);
  expect(result.value.riskProbabilities).not.toBe(arranged.riskProbabilities);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `bun test packages/contracts/tests/ports/decider`
Expected: the three new tests FAIL (`riskProbabilities` is `undefined`; the invalid answers are accepted).

- [ ] **Step 3: Implement**

`port.ts`: add the type `RiskProbabilities` with the doc comment now on `SessionDecision.riskProbabilities`, and use it on both decisions. `validate.ts`: `validateRiskProbabilities` returns `Result<RiskProbabilities, Invalid>`; `validateEffortDecision` validates `probabilities` and `riskProbabilities` independently and includes each only when the answer has it. An answer with neither still equals `{ effort, reason }`.

- [ ] **Step 4: Run to see them pass**

Run: `bun test packages/contracts`
Expected: 0 fail.

- [ ] **Step 5: Commit**

```bash
git add packages/contracts
git commit -m "feat(domain-contracts): risk probabilities on an effort answer"
```

---

## Task 2: Rubric version 5 — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/decider-system-one/src/domain/rubric.ts`
- Test: `packages/decider-system-one/tests/domain/rubric.test.ts`

**Interfaces:**
- Produces: `RUBRIC_VERSION = 5`; the keys and types of `SESSION_RUBRIC` are unchanged.

- [ ] **Step 1: Write the failing tests**

In `rubric.test.ts`:
- Add `RUBRIC_V4`, spelled out like `RUBRIC_V3`, in this key order: `version: 4`, `tierInstruction: RUBRIC_V1.tierInstruction`, `effortInstruction` (question, inspect and focus copied verbatim from the current `rubric.ts`), then `modelInstruction`, `modePolicies`, `tags`, `tiers`, `efforts`, `riskThreshold` and `risks` from `RUBRIC_V3`. It must not reference `SESSION_RUBRIC`.
- Add to `FINGERPRINTS`: `5: "d1e6f04c965c771417a99ca1163fadf108d3b22b712231a8d19786181cd073fd"`.
- "version is 4" becomes "version is 5", with both expectations at 5.
- Replace "version 4 keeps the version 3 levels, …" with the test below; the pinned version 4 fingerprint now proves what the old one did.
- In "risk instructions name their inputs and limits", the words become `` "`work`", "`facts`", "`riskSignals`", "`timeline`", "`triggers`", "never", "low" ``.

```ts
test("version 4 fingerprint stays pinned", () => {
  expect(sha(RUBRIC_V4)).toBe(FINGERPRINTS[4] ?? "");
});

test("version 5 changes only the risk instructions", () => {
  const { version: _v, risks, ...rest } = SESSION_RUBRIC;
  const { version: _v4, risks: risksV4, ...restV4 } = RUBRIC_V4;
  expect(rest).toEqual(restV4);
  expect(risks.irreversible.criteria).toEqual(risksV4.irreversible.criteria);
  expect(risks.security.criteria).toEqual(risksV4.security.criteria);
});

test("risk instructions cover the whole work", () => {
  for (const { instructions } of Object.values(SESSION_RUBRIC.risks)) {
    expect(instructions).toContain("Judge the whole work, done or remaining");
    expect(instructions).toContain("was dropped and will not ship");
  }
});
```

- [ ] **Step 2: Run to see them fail**

Run: `bun test packages/decider-system-one/tests/domain/rubric.test.ts`
Expected: "version is 5", "risk instructions name their inputs and limits" and "risk instructions cover the whole work" FAIL. "version 4 fingerprint stays pinned" PASSES, which proves the copy is right; the other tests pass too, because the fingerprint of version 5 is only looked up once the version is raised.

- [ ] **Step 3: Implement in `rubric.ts`**

Set `RUBRIC_VERSION = 5`. Replace `RISK_LIMITS` with exactly:

```ts
const RISK_LIMITS =
  "Inspect `work`, `facts`, `riskSignals`, `timeline` and `triggers`. You see descriptions, signals and path names only, never file contents. Answer from what these fields say the work changes; answer low when no change is described. Judge the whole work, done or remaining, but leave out a part that a later event or trigger says was dropped and will not ship.";
```

The instructions become `` `Would a mistake in this work be impossible to undo by reverting the code? ${RISK_LIMITS}` `` and `` `Does this work change who can do or see what? ${RISK_LIMITS}` ``.

- [ ] **Step 4: Run to see them pass**

Run: `bun test packages/decider-system-one`
Expected: 0 fail. If the version 5 fingerprint differs, the text or key order differs from Step 3: fix `rubric.ts`, not the hash.

- [ ] **Step 5: Commit**

```bash
git add packages/decider-system-one
git commit -m "feat(decider-system-one): rubric version 5, risk questions read the timeline and triggers"
```

---

## Task 3: Effort re-decision asks, applies and records risk — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Modify: `packages/decider-system-one/src/domain/wire.ts`, `packages/decider-system-one/src/server/effort-decision.ts`
- Test: `packages/decider-system-one/tests/domain/wire.test.ts`, `packages/decider-system-one/tests/server/effort-decision.test.ts`

**Interfaces:**
- Consumes: `RiskProbabilities` and `EffortDecision.riskProbabilities` (Task 1); the version 5 risk texts (Task 2).

- [ ] **Step 1: Write the failing wire tests**

In `wire.test.ts`, replace "effort request carries the signals and only the effort question" with:

```ts
test("Effort request carries signals and the risk questions", () => {
  const w = toQuestions("effort", withContext(effort, ["migration", "payments"]));
  expect(w.state["riskSignals"]).toEqual([MEANT]);
  expect(Object.keys(w.questions)).toEqual(["effort", "risk:irreversible", "risk:security"]);
});

test("Creation and re-decision share the risk questions", () => {
  const e = toQuestions("effort", effort).questions;
  const s = toQuestions("session", session).questions;
  for (const key of ["risk:irreversible", "risk:security"]) {
    expect(e[key]).toBeDefined();
    expect(e[key]).toEqual(s[key]);
  }
});
```

In `describe("risk answers")`, which has `noulOf`:

```ts
const effortBase = () => ({ effort: score(effort.offeredEfforts, [0.1, 0.2, 0.6, 0.1]) });

test("Risk answers of an effort decision are read", () => {
  const r = fromAnswers("effort", effort, {
    ...effortBase(),
    "risk:irreversible": noulOf(0.2),
    "risk:security": noulOf(0.9),
  });
  expect(r.ok && r.value.riskProbabilities).toEqual({ irreversible: 0.2, security: 0.9 });
});

test("an effort answer without risk answers holds no probability", () => {
  const r = fromAnswers("effort", effort, effortBase());
  expect(r.ok).toBe(true);
  expect(r.ok && "riskProbabilities" in r.value).toBe(false);
});

test("an invalid risk answer makes the effort answer invalid", () => {
  for (const bad of [noulOf(1.4), pick("x", ["x"])]) {
    expect(fromAnswers("effort", effort, { ...effortBase(), "risk:security": bad }).ok).toBe(false);
  }
});
```

- [ ] **Step 2: Write the failing service tests**

In `effort-decision.test.ts`, `describe("risk floor")`. `MEDP` scores 0.85, which is past the margin from `high` (0.98 − 0.1). Add the helper:

```ts
const LOW_RISK = { irreversible: 0.05, security: 0.05 };
const riskAnswer = (k: Kit, riskProbabilities: Record<string, number>, entry = "A") =>
  k.decider(entry).answerNext("effort", {
    effort: "medium",
    reason: "r",
    probabilities: MEDP,
    riskProbabilities,
  });
const chat = (id: string, text: string) => ({ triggers: [{ kind: "chat" as const, id, text }] });
```

Change "Answer floor is not carried to re-decisions" so that it covers its scenario: first insert a `sessionRecord({ sessionId: "session-1", effortScore: 0.85 })` whose `effort` is `{ ...defined(record.effort), level: "high", risk }` (`defined` from `../testing/defined.ts`), with `risk` `{ signals: [], probabilities: { irreversible: 0.85 }, threshold: 0.7, floor: { from: "medium", cause: "answer" } }`; then answer with `riskAnswer(k, LOW_RISK)` at current `high`; expect `medium`.

New tests, each with one entry `A` unless stated:

| Test | Arrange | Expect |
|---|---|---|
| "Risk answer floors an effort re-decision" | `chat("c-1", "this turned out to touch authentication")`, current `medium`, risk `{ irreversible: 0.2, security: 0.9 }` | level `high`, `noop` false; the record's `effort.score` is 0.85 and `effort.risk` equals `{ signals: [], probabilities: { irreversible: 0.2, security: 0.9 }, threshold: 0.7, floor: { from: "medium", cause: "answer" } }` |
| "Low risk answers let a re-decision lower the effort" | current `high`, `LOW_RISK` | level `medium`; `risk.probabilities` equals `LOW_RISK`; no `floor` |
| "Threshold holds on an effort re-decision" | current `medium`, risk `{ security: 0.7 }` | level `medium`; `risk.probabilities` equals `{ security: 0.7 }`; no `floor` |
| "Floor of an earlier re-decision is not carried" | `chat("c-1", …)` at `medium` with `{ security: 0.9 }`, then `chat("c-2", …)` at `high` with `LOW_RISK` | levels `high`, then `medium` |
| "Effort answer without risk answers is accepted" | current `medium`, an answer with `MEDP` and no `riskProbabilities` | entry `A`, level `medium`, `effort.risk` equals `{ signals: [], threshold: 0.7 }` |
| "Invalid risk answer of an effort decision asks the next entry" | entries `A`, `B`; `A` with `{ security: 1.4 }`, `B` with `LOW_RISK` | entry `B`, `failedEntries` `["A"]` |
| "an answer floor back to the current level is a no-op" | current `high`, risk `{ security: 0.9 }` | level `high`, `noop` true, `floor` from `medium` with cause `answer` |
| "a replayed answer floor keeps its probabilities" | the same `chat` id decided twice, first with `{ security: 0.9 }` | second outcome `replayed` true, its `risk.probabilities` equals `{ security: 0.9 }` and `risk.floor` equals `{ from: "medium", cause: "answer" }`, one request sent |
| "Effort request carries signals and no risk question" | `signal`, `chat("c-1", "x")`, `supportedEfforts: ["high"]` | `k.decider("A").requests` has length 0 |

- [ ] **Step 3: Run to see them fail**

Run: `bun test packages/decider-system-one/tests/domain/wire.test.ts packages/decider-system-one/tests/server/effort-decision.test.ts`
Expected: FAIL for the question list, the shared questions, the read and invalid wire answers, and every service test that expects a floor or probabilities. These already pass and pin behaviour that must not change: "an effort answer without risk answers holds no probability", "Answer floor is not carried…", "Effort answer without risk answers is accepted", "Invalid risk answer… asks the next entry" (Task 1) and "…no risk question".

- [ ] **Step 4: Implement**

- `wire.ts`: `effortWire` asks `{ ...effortQuestion(r), ...riskQuestions() }`. `effortFrom` reads `readRisks(answers)`, returns its error, and passes `riskProbabilities` to `validateEffortDecision` only when at least one was answered. `sessionFrom` has the same "only when answered" expression: extract it once and use it in both. Import `RiskProbabilities` from `@livespec/contracts` and delete the local alias.
- `effort-decision.ts`: `askBatch` passes `probabilities: answer.riskProbabilities` to `riskFloor`.

- [ ] **Step 5: Run to see them pass**

Run: `bun test packages/decider-system-one packages/session-pool packages/contracts`
Expected: 0 fail.

- [ ] **Step 6: Commit**

```bash
git add packages/decider-system-one
git commit -m "feat(decider-system-one): ask the risk questions and floor the effort on re-decisions"
```

---

## Task 4: End-to-end check through the wired app — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:**
- Test: `tests/web/composition/milestones.test.ts`

**Interfaces:**
- Consumes: `systemOneAnswer({ model, effortProbabilities, risk })` from `tests/web/support/sessions.ts`; `setup`, `settled` and `hasQuestion` in the test file.

- [ ] **Step 1: Write the test** in `describe("milestones through the session pool")`, importing `systemOneAnswer`:

```ts
test("Risk found in a chat raises the effort and its removal lowers it", async () => {
  const bodies: unknown[] = [];
  let risk = 0.05;
  const { app, port, projectId, session } = await setup({
    fetch: async (_url, init) => {
      bodies.push(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
      return systemOneAnswer({ model: "unused", effortProbabilities: [0.15, 0.85, 0], risk });
    },
  });
  const effortAfterChat = async (id: string, text: string) => {
    const before = port.delivered(session).length;
    const input = { projectId, class: "instruction", text, idempotencyKey: id } as const;
    const sent = await app.resolve(SessionPoolToken).enqueue(session, input, { kind: "chat", id });
    if (!sent.ok) throw new Error(sent.error.code);
    await until(() => port.delivered(session).length > before, `${id} delivered`);
    // A chat batch is decided at the step boundary, so the turn has to end first.
    port.finishTurn(session);
    await until(() => settled(app, id), `${id} settled`);
    const row = await app
      .resolve(StoreToken)
      .selectFrom("sessions")
      .select("effort")
      .where("id", "=", session)
      .executeTakeFirstOrThrow();
    return row.effort;
  };

  expect(await effortAfterChat("chat:1", "keep going")).toBe("medium");
  risk = 0.9;
  expect(await effortAfterChat("chat:2", "this turned out to touch authentication")).toBe("high");
  risk = 0.05;
  expect(await effortAfterChat("chat:3", "leave authentication out")).toBe("medium");
  expect(bodies).toHaveLength(3);
  expect(bodies.every((b) => hasQuestion(b, "risk:security"))).toBe(true);
});
```

No per-test timeout: `tests/repo/timeout-baseline.json` allows no further one in this file, and the runner already passes `--timeout=30000`.

- [ ] **Step 2: Check that it can fail**

Task 3 already made it pass. Set `probabilities: undefined` in `askBatch` for one run.
Run: `bun test --timeout=30000 tests/web/composition/milestones.test.ts`
Expected: FAIL, `chat:2` gives `medium`. Undo the edit; `git diff --stat packages` prints nothing.

- [ ] **Step 3: Run it to see it pass**

Run: `bun test --timeout=30000 tests/web/composition/milestones.test.ts tests/repo/test-determinism.test.ts`
Expected: 0 fail.

- [ ] **Step 4: Commit**

```bash
git add tests/web/composition/milestones.test.ts
git commit -m "test(composition-root): chat risk raises and releases the session effort"
```

- [ ] **Step 5: Full gate**

Run: `task check`
Expected: exit 0. No user journey is added: the change has no user-facing screen. The real decider's judgement is not covered by any test here, because every test scripts the answers; say so in `verify.md`.

---

## Scenario → test

Paths are under `packages/decider-system-one/tests/` unless they start with `contracts/` (`packages/contracts/tests/`) or `decider/` (`packages/decider/tests/`). "Kept" means an existing test that this change does not edit.

**New or changed scenarios**

- Effort request carries signals and the risk questions → `domain/wire.test.ts`, same name
- Effort request carries signals and no risk question → `server/effort-decision.test.ts`, same name
- Effort request asks a Score question → `domain/wire.test.ts` "effort request asks the rubric Score question" (kept)
- Tier and effort are Score questions → `domain/wire.test.ts` "tier and effort are score questions under the rubric" (kept)
- Version 1 is kept in the fingerprints → `domain/rubric.test.ts` "version 1 … version 4 fingerprint stays pinned", "an edit without a version bump changes the fingerprint"
- Effort instruction names the timeline → `domain/rubric.test.ts` "instructions inspect their state fields and state their axis" (kept)
- Edit without a version bump fails; Edited tag meaning without a version bump fails → `domain/rubric.test.ts` "an edit without a version bump changes the fingerprint" (the hash covers levels and tags)
- Version 5 keeps the levels → `domain/rubric.test.ts` "version 5 changes only the risk instructions"
- Instruction names what the decider can read → `domain/rubric.test.ts` "risk instructions name their inputs and limits"
- Instruction covers the whole work → `domain/rubric.test.ts` "risk instructions cover the whole work"
- Version 5 keeps the risk anchors → `domain/rubric.test.ts` "risk criteria are the specified anchors", "version 5 changes only the risk instructions"
- Creation and re-decision share the risk questions → `domain/wire.test.ts`, same name
- Risk answers of an effort decision are read → `domain/wire.test.ts`, same name
- Effort answer without risk answers is accepted → `server/effort-decision.test.ts`, same name
- Invalid risk answer of an effort decision asks the next entry → `server/effort-decision.test.ts`, same name
- Risk answer floors an effort re-decision → `server/effort-decision.test.ts`, same name; `tests/web/composition/milestones.test.ts` "Risk found in a chat raises the effort and its removal lowers it"
- Low risk answers let a re-decision lower the effort; Threshold holds on an effort re-decision; Floor of an earlier re-decision is not carried; Answer floor is not carried to re-decisions → `server/effort-decision.test.ts`, same names
- Effort decision records its risk answers → `server/effort-decision.test.ts` "Risk answer floors an effort re-decision"
- Record keeps the rubric version and brief length → `server/session-decision.test.ts`, same name (kept; reads `RUBRIC_VERSION`)
- Effort record keeps the rubric version → `server/effort-decision.test.ts` "effort record keeps the rubric version" (kept; reads `RUBRIC_VERSION`)
- Effort answer carries risk probabilities; Invalid effort risk probabilities are invalid → `contracts/ports/decider/validate.test.ts`, same names
- Fake returns the risk probabilities of an effort answer → `contracts/ports/decider/fake.test.ts`, same name

**Unchanged scenarios copied into the deltas (all kept)**

- `domain/wire.test.ts`, same or near-same name: Candidates pass through unchanged; Candidate facts are sent; Unknown facts are sent as null; Fit does not reorder the candidates; Tag meanings are sent; Three questions are asked; Independence setting is sent as context; Probabilities are read from the answer; Brief and facts reach the entry; No brief is sent as null; Files are capped; Effort request carries the batch; Effort answer without probabilities is invalid; Model question is structured; Option describes the candidate; Unknown cost; Levels are anchored and ordered; Only offered levels are sent
- Offered efforts end at xhigh → `domain/offered.test.ts`; `server/decisions.test.ts` "offered efforts end at xhigh and context carries the target mix and risk"
- Migration brief reaches the entry with the data scores → `server/system-one-session.test.ts`
- Risk questions are asked too → `domain/wire.test.ts` "three questions are asked", "risk questions are noul questions under the rubric"
- Signals are sent with their meaning, not their paths; Unknown signal name is dropped → `domain/wire.test.ts` "matched paths are sent nowhere else in state", "an unknown signal name is dropped"
- Context without the setting reads as off → `domain/context.test.ts` "a context from before the setting keeps its mix and reads independence as off"
- Answer naming the implementer's model stays final → `server/session-decision.test.ts` "an answer whose top model probability is the implementer's model stays final with independence on"
- Fix round sent in words → `domain/wire.test.ts` fix round case
- Target mix is not sent → `domain/wire.test.ts` "target mix is not sent, risk signals are"
- Re-decision carries the creation brief; Effort request without context parts → `domain/wire.test.ts` "effort state carries brief and profile, no target mix or current effort", "absent parts are null, empty timeline"
- Timeline orders decisions and outcomes; Timeline is bounded and keeps the creation decision; Caller truncation is kept; Input text is cut; Older decisions cut by the read mark the timeline → `domain/timeline.test.ts` "orders decisions and outcomes", "bounded and keeps the creation decision", "caller truncation is kept", "input text is cut", "decided truncation marks the timeline"
- Failed record read does not block; Trigger text and count are bounded; Records keep mode, role and trigger kinds; Floor on an effort re-decision → `server/effort-decision.test.ts`, same names
- Creation and re-decision share the effort question → `domain/wire.test.ts` "effort request asks the rubric Score question", "session state holds an empty timeline and no triggers"
- Policy follows the mode → `domain/rubric.test.ts` "mode policies"; `domain/wire.test.ts` "Model question is structured"
- Rubric version 1 anchors; Version 2 keeps the levels; Version 4 keeps the levels; Rubric version 2 risk anchors → `domain/rubric.test.ts` "level what texts are the specified ones", "versions 2 and 3 keep the version 1 levels", "version 4 fingerprint stays pinned", "risk criteria are the specified anchors"
- Risk answers are read; Absent risk answer is accepted → `domain/wire.test.ts` "are read into riskProbabilities", "absent answers are accepted with no probability"
- Risk answer out of range is invalid; Copy fix stays low; Record keeps the risk data; Record without a brief; Rules after an empty tier hold no risk block → `server/session-decision.test.ts`, same names
- Signal floors a low answer; Confident risk answer floors; Answer at the threshold does not floor; Higher level is kept; High not offered; Floor cause from both; Block without a floor → `domain/risk-floor.test.ts`, same names
- Retired signal name is dropped on read → `decider/rules/risk.test.ts` "knownSignals" covers the function the read uses; no test reads such a stored row (existing gap, code not touched here)
- Decision recorded and published; Rules decision is published; Failing bus does not fail the decision; Event without a tier move → `server/decision-events.test.ts`; `server/session-decision.test.ts` "an event without a tier move carries no tier and logs no warning"
- Effort record keeps the data for tuning → `server/effort-decision.test.ts` "score, level, margin and no-op are recorded"
- Records keep mode, role and milestone kind; Older records read without risk data → `server/decisions.test.ts` "records keep mode, role and triggers"; `testing/store-contract.ts` "a risk block with and without a floor round trips and its absence stays absent"
- Stored milestone becomes a trigger → `store/migrations.test.ts` "the triggers migration turns stored milestones into triggers"
- Decisions of a mode in one query; Records of a session in fixed queries → `store/sqlite-store.test.ts` "three queries regardless of rows", "records of a session use the same query count for 3 and 300 efforts"
- `domain-contracts`: Valid session answer is returned; Build-mode answer is returned; Scoring answer is returned; Scoring carries the cache-breaking trait; Effort answer carries probabilities; Answer naming an unoffered model is invalid; Answer naming an unoffered effort is invalid; Out-of-set values are invalid; Incomplete scoring is invalid; Timeout is a value → `contracts/testing/decider.ts`
- `domain-contracts`: Fake returns the probabilities; Fake returns the session probabilities; Fake returns the risk probabilities; Fake keeps the brief of a session request → `contracts/ports/decider/fake.test.ts`
- `domain-contracts`: Session answer carries probabilities; Session answer carries risk probabilities; Invalid probabilities are invalid; Invalid session probabilities are invalid → `contracts/ports/decider/validate.test.ts`
