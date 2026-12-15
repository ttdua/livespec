# Reviewer Independence Setting Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** An app-wide boolean `reviewerIndependence` (default `false`) that turns on the rules' "reviewer avoids the implementer's model" step and is sent to Jev as context, read at each launch decision.

**Architecture:** The setting lives in the `projects` app settings (validated, versioned, announced). `decideSessionByRules` takes it as a required input. The decider list encodes it into the opaque request context and the System One state, without touching answer validation. The session pool reads it through a narrow dep per launch, and the composition root binds that dep to `AppSettingsService.get()`.

**Tech Stack:** TypeScript, Bun (`bun test`), SQLite via Kysely, SvelteKit composition root.

## Global Constraints

- Default `false`. A stored value without the key reads as `false`. No SQL migration, no change to `@livespec/contracts`, no new dependency.
- Jev's valid answer is final: `chooseSession` and `validateSessionDecision` stay unchanged.
- Changed path name is exactly `reviewerIndependence`. The validation issue path is exactly `settings.reviewerIndependence`.
- TDD; Bun only; `bun run check` must pass at the end.

## Review Focus

- A stored app settings row written before this change (no key) must still load after upgrade. Pinned by `store/repositories.test.ts` "a legacy stored app settings value without reviewerIndependence reads it as false" (Task 1).
- A patch `{ reviewerIndependence: false }` on a fresh store is a no-op with no event. Pinned by "unchanged independence publishes nothing" (Task 1).
- A verifier with independence off must not silently fall to `below-threshold`. Pinned by the rule `cut` assertion (Task 2).
- A context string from before this change (no field) must decode with its target mix intact, not to the empty context. Pinned by `context.test.ts` (Task 3).
- A settings read that rejects must not leave the session `pending`. Pinned by "Failed setting read counts as off" (Task 4).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `AppSettings` (`@livespec/projects`) | modified | `Readonly<{ projectsRoot: string; limits: Readonly<{ totalSessions: number; shapingSessions: number }>; reviewerIndependence: boolean }>` | yes |
| `AppSettingsPatch` (`@livespec/projects`) | modified | `{ projectsRoot?: string; limits?: {…}; reviewerIndependence?: boolean }` | yes |
| app settings stored JSON (`app_settings.settings`, `app_settings_versions.settings`) | modified | adds optional key `"reviewerIndependence": boolean`; absent → `false` | no |
| `SessionRulesInput` (`@livespec/decider`) | modified | adds `readonly reviewerIndependence: boolean` (required) | yes |
| `DecisionContext` (`@livespec/decider-system-one/server`) | modified | adds `readonly reviewerIndependence?: boolean` (absent → `false`) | yes |
| `DeciderContext` (`@livespec/decider-system-one`) | modified | `{ targetMix: ModeTarget; riskSignals: readonly string[]; reviewerIndependence: boolean }` | yes |
| encoded decider context string | modified | JSON `{"targetMix":…,"riskSignals":[…],"reviewerIndependence":bool}` | no |
| System One session `state` | modified | adds `reviewerIndependence: boolean` | no |
| `SessionPoolDeps.appSettings` (`@livespec/session-pool/server`) | new | `{ reviewerIndependence(): Promise<boolean> }` | yes |
| `appIndependenceOf` (`apps/web/.../wire-sessions.ts`) | new | `(settings: Pick<AppSettingsService, "get">) => SessionPoolDeps["appSettings"]` | no |
| `BedOptions.reviewerIndependence` (session-pool testbed) | new | `boolean \| (() => Promise<boolean>)`; the bed exposes `setReviewerIndependence(v: boolean): void` | no |

---

## Task 1: App setting `reviewerIndependence` — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/projects/src/domain/values.ts`, `packages/projects/src/domain/app-settings.ts`, `packages/projects/src/domain/validate-settings.ts`
- Test: `packages/projects/src/server/app-settings-service.test.ts`, `packages/projects/src/store/repositories.test.ts`, `packages/projects/src/domain/validate-settings.test.ts`, `packages/projects/src/domain/app-settings.test.ts`
- Fixtures that build a full `AppSettings` or assert the exact default: `packages/projects/src/testing/repository-contract.ts` (`APP`), `packages/projects/src/domain/app-settings.test.ts`, `packages/projects/src/domain/validate-settings.test.ts`, `tests/web/composition/compose.test.ts` ("app settings default from the home directory")

**Interfaces:** Produces `AppSettings.reviewerIndependence` and `AppSettingsPatch.reviewerIndependence` (Contracts).

- [ ] **Step 1: Write the failing tests** in `server/app-settings-service.test.ts`:
  - extend "defaults on first start" to expect `reviewerIndependence: false`;
  - "changed independence survives ensuring again": change to `true`, `ensure("/home/u")`, expect `true`;
  - "non-boolean independence is refused": `change(1, { reviewerIndependence: "yes" })` → `invalid-settings` with an issue at `settings.reviewerIndependence`;
  - "independence change is versioned and announced": `change(1, { reviewerIndependence: true })` → version 2, `history()[1].changed` equals `["reviewerIndependence"]`, one `app.settings-changed` event with version 2 and changed `["reviewerIndependence"]`;
  - "unchanged independence publishes nothing": `change(1, { reviewerIndependence: false })` keeps version 1 and publishes nothing.

  In `store/repositories.test.ts` (sqlite specifics, next to "a legacy stored value without allowTierDown reads it as false"):
  - "a legacy stored app settings value without reviewerIndependence reads it as false";
  - "a stored non-boolean reviewerIndependence makes get reject": the rejection message starts with `corrupt app settings` and contains `settings.reviewerIndependence`.
- [ ] **Step 2: Run** `bun test packages/projects` → the new tests FAIL.
- [ ] **Step 3: Update existing fixtures.** Add `reviewerIndependence: false` to every full `AppSettings` literal in the fixture files listed above, and to the expected default value in `compose.test.ts` "app settings default from the home directory".
- [ ] **Step 4: Implement.**
  - Add the field to both types.
  - `defaultAppSettings` sets `false`.
  - `changeAppSettings` merges `reviewerIndependence: patch.reviewerIndependence ?? value.reviewerIndependence`.
  - `validateAppSettingsPatch` handles key `reviewerIndependence` with the existing `bool` check at `settings.reviewerIndependence`.
  - `validateAppSettings` allows the key and keeps the unknown-key and required-key checks for the rest. The key goes through a small helper `checkIndependence(c: IssueCollector, raw: Record<string, unknown>): boolean | undefined`: absent → `false`, a boolean → itself, anything else → an issue at `settings.reviewerIndependence` and `undefined`. This keeps the already long function from growing.
- [ ] **Step 5: Run** `bun test packages/projects tests/web/composition/compose.test.ts` and `bun run typecheck` → PASS.
- [ ] **Step 6: Commit** `feat(project-settings): add the reviewerIndependence app setting`.

## Task 2: Conditional avoid step in the rules — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/decider/src/rules/session.ts`
- Test: `packages/decider/src/rules/session.test.ts`; every other caller of `decideSessionByRules` / `SessionRulesInput` that needs the new required field to compile: `packages/session-pool/src/server/launch-decision.ts` gets `reviewerIndependence: false` temporarily, and Task 4 replaces it. Find the rest with `grep -rn "recentScores:" packages apps tests`.

**Interfaces:** Produces `SessionRulesInput.reviewerIndependence: boolean`.

- [ ] **Step 1: Write the failing tests.** The `input()` helper defaults `reviewerIndependence: false`.
  - Rename the existing test to "reviewer avoids the implementer's model when independence is on" and pass `{ reviewerIndependence: true }`. It still expects `b2`.
  - Add with independence on: "verifier avoids the implementer's model even below the threshold" (`b1` fit 0.9, `b2` fit 0.4 → `b2`, rule `below-threshold`); "reviewer keeps the only model" (only `b1` → `b1`).
  - Add with independence off: "reviewer may use the implementer's model" (`b1` 0.9, `b2` 0.7 → `b1`); "verifier may use the implementer's model" (`b1` 0.9, `b2` 0.4 → `b1`, rule `cut`).
  - Add "other roles ignore the setting": an implementer unit decided with the flag `true` and with `false` gives equal `model`.
- [ ] **Step 2: Run** `bun test packages/decider` → the off-case tests FAIL.
- [ ] **Step 3: Implement.** Add the required field to `SessionRulesInput`. In `chooseFor`, `avoid` is `work.implementerModel` only when `input.reviewerIndependence` is true and the work is a reviewer or verifier. Add `reviewerIndependence: false` at the other compile-time callers.
- [ ] **Step 4: Run** `bun test packages/decider packages/session-pool` and `bun run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(decider-rules): avoid the implementer's model only when reviewerIndependence is on`.

## Task 3: Independence in the decider request context — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/decider-system-one/src/server/types.ts`, `src/server/requests.ts`, `src/domain/context.ts`, `src/domain/wire.ts`
- Test: `src/domain/context.test.ts`, `src/domain/wire.test.ts`, `src/server/session-decision.test.ts`; fix any compile errors from the now-required `DeciderContext.reviewerIndependence` in other tests (`grep -rn "encodeDeciderContext(" packages`)

**Interfaces:** Produces `DecisionContext.reviewerIndependence?` and `DeciderContext.reviewerIndependence` (Contracts). Task 4 sets `DecisionContext.reviewerIndependence`.

- [ ] **Step 1: Write the failing tests.**
  - `context.test.ts`: round-trip `{ targetMix: MODE_TARGETS.standard, riskSignals: ["auth"], reviewerIndependence: true }` → equal; `'{"targetMix":<standard>,"riskSignals":["auth"]}'` decodes to the same mix and signals with `reviewerIndependence: false`; a non-boolean `"reviewerIndependence":"yes"` decodes to `false` and keeps the mix.
  - `wire.test.ts`: "independence setting is sent as context": the session `state` holds `reviewerIndependence: true` for a context encoded with `true`, and `false` for one encoded with `false`; the questions are equal in both.
  - `domain/session-choice.test.ts` already pins the domain-level behaviour ("reviewer has no restriction by default"). Add a sibling "reviewer answer stays final with independence on": the same answer with a request whose `implementerModel` is `ref("b3")` and whose `context` is encoded with `reviewerIndependence: true` still chooses `b3`.
  - `session-decision.test.ts`: "an answer whose top model probability is the implementer's model stays final with independence on": a reviewer request whose `implementerModel` field is candidate A, two candidates of tier `broad`, ctx `reviewerIndependence: true`, a scripted answer with tier `broad` and model probabilities favouring A → the decision is A, source `decider`, and the rules closure is never called (counter stays 0); the request sent carries a context that decodes to `reviewerIndependence: true`.
- [ ] **Step 2: Run** `bun test packages/decider-system-one` → FAIL.
- [ ] **Step 3: Implement.**
  - Add the fields.
  - `contextString` passes `ctx.reviewerIndependence ?? false`.
  - `encodeDeciderContext` writes the key. `decodeDeciderContext` reads it as `top["reviewerIndependence"] === true`, and the empty context has `false`.
  - `sessionWire` adds `reviewerIndependence: context.reviewerIndependence` to `state`. `effortWire` is unchanged.
- [ ] **Step 4: Run** `bun test packages/decider-system-one` and `bun run typecheck` → PASS. The effort request context also carries the flag, because `effortRequestFor` shares `contextString`. That is harmless, and `effortWire` does not read it.
- [ ] **Step 5: Commit** `feat(decider-system-one): send reviewerIndependence to the decider as context`.

## Task 4: Read the setting at each launch decision — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2, Task 3

**Files:**
- Modify: `packages/session-pool/src/server/deps.ts`, `src/server/launch-decision.ts`, `src/testing/testbed.ts`, `apps/web/src/lib/server/composition/wire-sessions.ts`
- Overlap note: Task 2 left a temporary `reviewerIndependence: false` in `launch-decision.ts`. This task replaces it and is blocked by Task 2, so they never run at the same time. `SessionPoolDeps` is built in only two places, `poolOf` (`wire-sessions.ts`) and `createBed` (`testbed.ts`), and both are in this task.
- Test: `packages/session-pool/src/server/launch.test.ts`, `tests/web/composition/project-settings.test.ts` (holds the `projectSettingsOf` unit tests; add `appIndependenceOf` beside them), `tests/web/composition/sessions.test.ts`

**Interfaces:** Consumes `AppSettings.reviewerIndependence` (Task 1), `SessionRulesInput.reviewerIndependence` (Task 2) and `DecisionContext.reviewerIndependence` (Task 3). Produces `SessionPoolDeps.appSettings` and `appIndependenceOf`.

- [ ] **Step 1: Write the failing tests** in `launch.test.ts`, using the testbed option `reviewerIndependence` and `bed.setReviewerIndependence`. A reviewer request is `scoutRequest({ role: "reviewer", work: { kind: "reviewer", implementerModel: modelRef("model-a") } })`.
  - "Next decision uses the changed independence setting": launch reviewer 1 with off; then `setReviewerIndependence(true)`; launch reviewer 2. `bed.decider.requests` contexts decode to `false` then `true`, and session 1's stored model is unchanged after the second launch.
  - "Failed setting read counts as off": the option is a function that rejects. The session becomes idle, the request context decodes to `false`, and the bed logger holds a `warn` entry naming the read.
  - "Rules fallback honours the setting": `models: [{ id: "model-a" }, { id: "model-b" }]`, independence `true`, `bed.decider.stallNext("session")`, reviewer with implementer `model-a` → created on `model-b`. Also assert with a `sessionRules` spy that the input's `reviewerIndependence` is `[true]`.
  - In `tests/web/composition/project-settings.test.ts`: `appIndependenceOf` returns the stored value from a fake `get()`.
  - In `tests/web/composition/sessions.test.ts`: "Changed app setting reaches the next decision": change app settings to `reviewerIndependence: true` through the resolved `AppSettingsToken`, launch a reviewer, and the scripted decider's request context decodes to `true`.
- [ ] **Step 2: Run** `bun test packages/session-pool tests/web/composition` → FAIL.
- [ ] **Step 3: Implement.**
  - Add `appSettings` to `SessionPoolDeps`; the testbed provides a settable fake (default `false`).
  - In `decideLaunch`, read `deps.appSettings.reviewerIndependence()` once. On rejection, use `logger.warn("reviewer independence unavailable, using false", { error })` and `false`.
  - Fold the value into the `settings` object that `decideLaunch` already passes to `decideAmong` (`{ mode, frontier, allowTierDown, reviewerIndependence }`), so the signature does not grow. It goes to the rules closure (replacing Task 2's temporary `false`) and to `DecisionContext.reviewerIndependence`.
  - `appIndependenceOf(settings)` returns `{ reviewerIndependence: async () => (await settings.get()).value.reviewerIndependence }`.
  - Bind it in `poolOf` with `r.resolve(AppSettingsToken)`.
- [ ] **Step 4: Run** `bun test packages/session-pool tests/web/composition` and `bun run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(session-pool): read reviewerIndependence at each launch decision`.

## Task 5: Design docs — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `docs/design/workbench/20-agents.md`, `openspec/changes/reviewer-independence-setting/tasks.md` (note only)

- [ ] **Step 1:** Reword these four spots in `20-agents.md`:
  - the hard-rules paragraph (around line 849): "a reviewer or verifier never uses the model that implemented the work…" becomes "when the app setting `reviewerIndependence` is on (off by default), the rules fallback keeps a reviewer or verifier off the implementer's model when another candidate exists; Jev gets the setting as context";
  - "Choosing the model" step 3 (line 1085);
  - the "Jev decides" table cell (line 1159);
  - the bullet (line 1166) that says Mode, frontier policy and reviewer ≠ implementer reach the decider as context. Add "and the `reviewerIndependence` setting" to it.
- [ ] **Step 2:** Under group 5 in `tasks.md`, record the sync/archive follow-up: reword the `decider-rules` Purpose line to "…with reviewer and verifier independence from the implementer's model when the app setting `reviewerIndependence` is on".
- [ ] **Step 3: Run** `bun run format:check` → PASS.
- [ ] **Step 4: Commit** `docs(design): reviewer independence is an optional app setting`.

## Final check

- [ ] `bun run check` → every step passes.

---

## Scenario → test

**project-settings**
- Defaults on first start → `app-settings-service.test.ts` "defaults on first start" (extended)
- Stored settings survive a restart → `app-settings-service.test.ts` "stored settings survive a restart" (existing)
- Changed independence survives ensuring again → `app-settings-service.test.ts` "changed independence survives ensuring again"
- Stored settings from before the independence setting → `repositories.test.ts` "a legacy stored app settings value without reviewerIndependence reads it as false"
- Stored non-boolean independence fails the read → `repositories.test.ts` "a stored non-boolean reviewerIndependence makes get reject"
- Relative home is refused → existing
- Relative projects root is refused → existing
- Shaping limit above the total is refused → existing
- Non-boolean independence is refused → `app-settings-service.test.ts` "non-boolean independence is refused"
- Independence change is versioned and announced → `app-settings-service.test.ts` "independence change is versioned and announced"
- Limit change stores a new version → existing
- Stored change publishes one event → existing
- Refused change publishes nothing → existing
- Unchanged values publish nothing → existing, plus "unchanged independence publishes nothing"

**decider-rules**
- Reviewer avoids the implementer's model → `session.test.ts` "reviewer avoids the implementer's model when independence is on"
- Verifier avoids the implementer's model even below the threshold → `session.test.ts` "verifier avoids the implementer's model even below the threshold"
- Reviewer keeps the only model → `session.test.ts` "reviewer keeps the only model"
- Reviewer may use the implementer's model when independence is off → `session.test.ts` "reviewer may use the implementer's model"
- Verifier may use the implementer's model when independence is off → `session.test.ts` "verifier may use the implementer's model"
- Other roles ignore the setting → `session.test.ts` "other roles ignore the setting"
- No candidate → existing (`choose-model.test.ts` / `session.test.ts`)

**decider-system-one**
- Offered efforts end at xhigh, Candidates pass through unchanged, Three questions are asked, Probabilities are read from the answer → existing
- Independence setting is sent as context → `wire.test.ts` "independence setting is sent as context"
- Context without the setting reads as off → `context.test.ts` "context without reviewerIndependence reads it as false"
- Answer naming the implementer's model stays final → `session-decision.test.ts` "an answer whose top model probability is the implementer's model stays final with independence on", plus `session-choice.test.ts` "reviewer answer stays final with independence on"

**session-pool**
- Decider picks the model, Decision is linked to the session, Every decider fails, No candidate keeps the session pending, Effort is clamped, Unknown agent is not offered for a reviewer, Only unknown agents keep a reviewer pending, Unknown agent still serves writing roles → existing `launch.test.ts`
- Next decision uses the changed independence setting → `launch.test.ts` "Next decision uses the changed independence setting", plus `tests/web/composition/sessions.test.ts` "Changed app setting reaches the next decision"
- Failed setting read counts as off → `launch.test.ts` "Failed setting read counts as off"
- Rules fallback honours the setting → `launch.test.ts` "Rules fallback honours the setting"
