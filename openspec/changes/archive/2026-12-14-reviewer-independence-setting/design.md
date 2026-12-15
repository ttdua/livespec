## Context

`brainstorm.md` records what is wanted and why. The pieces that exist today:

- `packages/projects`: `AppSettings` (`projectsRoot`, `limits`) in `domain/values.ts`, defaults in `domain/app-settings.ts`, the patch and stored-value validators in `domain/validate-settings.ts`, and the changed-path diff (`domain/diff.ts`) that already feeds the history and `app.settings-changed`. The stored-value validator rejects unknown keys and requires every key. `validateProjectSettings` already reads a missing `allowTierDown` as `false`, which is the precedent for adding a key without a migration.
- `packages/decider/src/rules/session.ts`: `chooseFor` passes `avoid: work.implementerModel` to `chooseModel` for every reviewer and verifier. `choose-model.ts` drops `avoid` when another candidate remains.
- `packages/decider-system-one`: `DecisionContext` (`server/types.ts`) is what the caller passes beside the request. `server/requests.ts` encodes the opaque `context` string from it (`domain/context.ts`: `targetMix`, `riskSignals`), and `domain/wire.ts` decodes that string into the System One `state`.
- `packages/session-pool/src/server/launch-decision.ts`: `decideLaunch` reads project settings through `deps.projects.settings`, builds the request, the `DecisionContext` and a rules closure over `decideSessionByRules`, and calls `deciders.decideSession`. The composition root binds `deps.projects` in `apps/web/src/lib/server/composition/wire-sessions.ts`.

## Goals / Non-Goals

**Goals:**
- Store `reviewerIndependence` with the app settings, default `false`, with no migration.
- Make the rules' avoid step conditional on it.
- Carry it to Jev in the request context, never as a filter.
- Read it at every launch decision.

**Non-Goals:**
- Changing `@livespec/contracts` (`SessionDecisionRequest.context` is already an opaque string).
- Any UI or remote function; #58 reads `AppSettingsService.get()`.
- Fix-loop, tier or effort rules.

## Decisions

1. **Top-level app setting `reviewerIndependence: boolean`.** It sits beside `projectsRoot` and `limits`, so its changed path in the history and in `app.settings-changed` is `reviewerIndependence`. The patch validator accepts it with the existing `bool` check, so a non-boolean is refused with an issue at `settings.reviewerIndependence`. Alternative: nest it under a `decider` group. Rejected because it would be a group with one key, and the issue names the path `reviewerIndependence`.

2. **A stored value without the key reads as `false`.** `validateAppSettings` treats the key as optional (the `allowTierDown` precedent). The validator still checks its type when present, and still rejects unknown keys. `defaultAppSettings` writes `false`. `ensure` keeps a stored value untouched, so a changed value is never reset. No SQL migration is needed because settings are stored as JSON text.

3. **Rules input gets a required `reviewerIndependence: boolean` on `SessionRulesInput`.** `chooseFor` passes `avoid` only when the work is a reviewer or verifier **and** the flag is on. A required field makes every caller decide explicitly. Alternative: put the flag on `ReviewerWork`/`VerifierWork`. Rejected because the work describes the session, not the app's policy, and the session's stored `work` must not freeze a setting that applies to the next decision.

4. **The decider context carries the flag; the answer is never filtered.** `DecisionContext` gains an optional `reviewerIndependence?: boolean` (absent means `false`, like `allowTierDown`). `DeciderContext` gains `reviewerIndependence: boolean`. `contextString` encodes it. `decodeDeciderContext` reads a missing or non-boolean value as `false` and keeps the other fields; that function never throws. `sessionWire` adds `reviewerIndependence` to the System One `state` beside `implementerModel`. `chooseSession` and `validateSessionDecision` are unchanged, so Jev's valid answer stays final. The flag goes in every session request, not only reviewer and verifier ones, so the context shape stays the same for every role.

5. **The session pool reads the flag through a narrow dep.** `SessionPoolDeps` gains `appSettings: { reviewerIndependence(): Promise<boolean> }`. `decideLaunch` calls it once per decision and passes the value to the rules closure and to `DecisionContext`. The composition root binds it to `AppSettingsService.get()`. The pool, not the binding, handles a failed read: `decideLaunch` catches a rejected read, logs a warning through its `Logger` and uses `false`. That is the same fallback idea as `projectSettingsOf`, but it lives where a session-pool test can reach it. Reading per decision rather than caching, and not subscribing to `app.settings-changed`, satisfies "the next decision uses the new value" with no invalidation logic. Running sessions keep their model, as the session-pool requirement "the model MUST NOT change for the life of the session" already says.

6. **Spec deltas.** Modified requirements: `project-settings` ("App settings defaults", "Changing app settings"); `decider-rules` ("Reviewer avoids the implementer's model"); `decider-system-one` ("Request context"); `session-pool` ("Session decision"). The `composition-root` text already says the session pool is built "with the rules fallback" and does not list each dep, so it needs no delta.

## Risks / Trade-offs

- [Default flips the old behaviour: reviewers may now share the implementer's model] → This is the owner's decision. The setting restores the old behaviour, and `20-agents.md` is updated so no later change assumes the rule.
- [The extra app settings read per launch adds a DB query] → One small indexed read per session launch, far below agent start-up cost.
- [Old decision records have a context without the flag] → Decoding reads it as `false`; no record is rewritten.

## Migration Plan

No data migration. Stored app settings without the key read as `false` until the next change writes it. Rollback caveat: an older build rejects the unknown key in any app settings value written by this build (fresh defaults or a later change). Rolling back after such a write needs the key removed by hand. This is accepted, as for any new app setting.

## Open Questions

None.
