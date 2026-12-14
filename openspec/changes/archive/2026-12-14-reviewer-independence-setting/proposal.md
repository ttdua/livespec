## Why

The rules fallback always steers a reviewer or verifier away from the model that implemented the work. With a small model pool, and especially with a pool per tier, this moves the reviewer to a tier the work does not need, sometimes below the implementer's tier. The owner wants the rule optional and off by default, while Jev stays the final source of every decision it answers.

## What Changes

**App settings**
- From: app settings are `projectsRoot` and `limits`.
- To: app settings also hold the boolean `reviewerIndependence`, default `false`. It is validated in the settings patch, versioned, recorded in the history and named in `app.settings-changed`. A stored value from before this change reads it as `false`. `AppSettingsService.get()` is the read the settings screen (#58) uses.
- Reason: the user decides whether a reviewer may use the implementer's model.
- Impact: non-breaking; existing data keeps working without a migration.

**Rules fallback: reviewer avoids the implementer's model**
- From: for a reviewer or verifier, the rules always remove the implementer's model when another candidate remains.
- To: this removal runs only when `reviewerIndependence` is on. When it is off, the implementer's model is an ordinary candidate, chosen by fit, tier and cost like for every other role.
- Reason: the rule distorts tier choice in small pools.
- Impact: behaviour change by default (rule off); turning the setting on restores the old behaviour.

**Decider request context**
- From: the session decision request context carries the target mix and risk signals.
- To: it also carries `reviewerIndependence`, so Jev knows whether independence is wanted. Jev's valid answer stays final in both cases; no rule filters or replaces it.
- Reason: Jev weighs the user's preference without losing its authority.
- Impact: non-breaking; older stored contexts without the field read it as `false`.

**Session launch**
- From: a launch reads only the project's settings.
- To: a launch also reads `reviewerIndependence` from the app settings at decision time and passes it to the decider list and to the rules fallback, so a change applies to the next decision. Running sessions are not touched.
- Reason: acceptance "the next decision uses the new value".
- Impact: non-breaking.

**Design docs**
- `docs/design/workbench/20-agents.md` stops calling "reviewer ≠ implementer" a hard rule and describes it as an optional setting, off by default.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `project-settings`: "App settings defaults" gains `reviewerIndependence` (default `false`, read as `false` when absent from a stored value); "Changing app settings" covers the new setting.
- `decider-rules`: "Reviewer avoids the implementer's model" applies only when independence is on; a new scenario covers the off case.
- `decider-system-one`: "Request context" carries the independence setting.
- `session-pool`: "Session decision" reads the setting from the app settings at each launch decision and passes it on. Not listed in the issue; added because the launch is where the value reaches the decider list and the rules, and the acceptance "the next decision uses the new value" is a session-pool behaviour.

## Impact

- `packages/projects`: `AppSettings`, `AppSettingsPatch`, defaults, patch and stored-value validation, `changeAppSettings`.
- `packages/decider`: `SessionRulesInput` and the reviewer/verifier branch of `decideSessionByRules`.
- `packages/decider-system-one`: `DecisionContext`, the decider context encoding and the System One wire state.
- `packages/session-pool`: `SessionPoolDeps` (a read of the app setting) and the launch decision.
- `apps/web` composition (`wire-sessions.ts`): binds that read to the app settings service.
- `docs/design/workbench/20-agents.md`: wording of the rule.
- No new dependency, no DB schema or migration change, no change to `@livespec/contracts`.
