## 1. App setting `reviewerIndependence` (project-settings)

Blocked by: none

- [x] 1.1 Add `reviewerIndependence: boolean` to `AppSettings` and `AppSettingsPatch` (`packages/projects/src/domain/values.ts`); default `false` in `defaultAppSettings`; merge it in `changeAppSettings` (`domain/app-settings.ts`)
- [x] 1.2 Accept it in `validateAppSettingsPatch` with the boolean check (issue at `settings.reviewerIndependence`), and in `validateAppSettings` as an optional key that reads as `false` when absent and is type-checked when present (`domain/validate-settings.ts`)
- [x] 1.3 Tests first for the delta scenarios: defaults, ensure-again keeps `true`, stored value without the key, stored non-boolean throws `corrupt app settings`, non-boolean patch refused, change versioned with history and `app.settings-changed` naming `reviewerIndependence` (`domain/*.test.ts`, `server/app-settings-service.test.ts`, `store/repositories.test.ts`)

## 2. Conditional avoid step in the rules (decider-rules)

Blocked by: none

- [x] 2.1 Add required `reviewerIndependence: boolean` to `SessionRulesInput`; `chooseFor` passes `avoid` only for a reviewer or verifier with the flag on (`packages/decider/src/rules/session.ts`)
- [x] 2.2 Tests first: the three existing reviewer/verifier scenarios with the flag on, the two "independence is off" scenarios (rule `cut` for the verifier) and "Other roles ignore the setting" (`rules/session.test.ts`); update every other `decideSessionByRules` call in tests to pass the flag

## 3. Independence in the decider request context (decider-system-one)

Blocked by: none

- [x] 3.1 Add optional `reviewerIndependence?: boolean` to `DecisionContext` (`server/types.ts`) and `reviewerIndependence: boolean` to `DeciderContext`; encode it in `contextString` (`server/requests.ts`, `domain/context.ts`); decode a missing or non-boolean value as `false` without dropping the other fields
- [x] 3.2 Add `reviewerIndependence` to the System One session `state` beside `implementerModel` (`domain/wire.ts`); leave `chooseSession` and answer validation unchanged
- [x] 3.3 Tests first: context round-trip and old-context decode (`domain/context.test.ts`), wire state on and off (`domain/wire.test.ts`), a valid answer whose top model probability is the implementer's model stays final with the flag on and the rules not asked (`server/session-decision.test.ts`)

## 4. Read the setting at each launch decision (session-pool and composition)

Blocked by: 1, 2, 3

- [x] 4.1 Add `appSettings: { reviewerIndependence(): Promise<boolean> }` to `SessionPoolDeps` (`packages/session-pool/src/server/deps.ts`) and a settable fake in the testbed (`src/testing/testbed.ts`)
- [x] 4.2 In `decideLaunch`/`decideAmong` read it once per decision (a rejected read → `false` and a `logger.warn`), pass it to the rules closure and to `DecisionContext` (`server/launch-decision.ts`)
- [x] 4.3 Tests first in `server/launch.test.ts`: the next decision uses the changed setting and the first session keeps its model; a failed read counts as off with a warning; the rules fallback honours the setting
- [x] 4.4 Bind `appSettings.reviewerIndependence` to `AppSettingsService.get()` in `apps/web/src/lib/server/composition/wire-sessions.ts`, with a composition test that a changed app setting reaches the next decision (`tests/web/composition/`)

## 5. Design docs

Blocked by: none

- [x] 5.1 Reword "reviewer ≠ implementer" in `docs/design/workbench/20-agents.md` (hard-rules paragraph, "Choosing the model" step 3, the "Jev decides" table and its bullet) to: optional app setting `reviewerIndependence`, off by default; rules fallback only; Jev gets it as context
- [x] 5.2 Note in `tasks.md`/`apply.md` for sync and archive: reword the `decider-rules` Purpose line ("with reviewer and verifier independence from the implementer's model" → "… when the app setting `reviewerIndependence` is on")

Follow-up for sync/archive: reword the `decider-rules` Purpose line to "…with reviewer and verifier independence from the implementer's model when the app setting `reviewerIndependence` is on".
