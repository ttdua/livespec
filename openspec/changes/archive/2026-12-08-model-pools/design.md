## Context

The workbench already has the shared contracts (`@livespec/contracts`: `ModelRef`, `AgentId`,
`ModelTier`, `Scored`, `Effort`, `ModelCandidate`, `DeciderPort`), the SQLite store with module
migrations and `transact`, the DI composition root, and the `projects` package. That package owns
app settings (`limits.totalSessions`, `limits.shapingSessions`) and `orchestratorModel: ModelRef`.
`pi-acp` advertises a `model` option (category `model`, values `provider/id`) and a `thinkingLevel`
option (category `thought_level`) on `session/new`, and `session/set_config_option` returns the
refreshed options.

Recon on pi-ai 1.8.0 (`@earendil-works/pi-ai/providers/all`): the built-in catalog has 1666 chat
models. `compat.supportsMidConvoEffort` is either `true` or absent; no model has an explicit `false`.

## Goals / Non-Goals

**Goals:**
- Persist both pools and every per-model attribute, and keep the user's edits across rediscovery.
- Run the ACP start check and discover models and thinking levels through a port, tested against a
  fake ACP agent process.
- Seed `effort-change-breaks-cache` from pi's registry.
- Enforce slot limits in-process and list eligible candidates for the decider.
- Align `DeciderPort.scoreModel` with the inverted trait.

**Non-Goals:**
- Calling the decider (who asks Jev to score a model and when: #36). This change only applies a
  scoring that the caller passes in.
- Spawning working sessions, effort-change timing, milestone detection (#42).
- Skill materialisation (`skill-library`). Agents store only their delivery method here.
- The pools settings UI (#57). Domain events for pool edits (no consumer yet).
- Push isolation for agent processes (`session-pool`).

## Decisions

**D1. One package, layered like `projects`.** `packages/model-pools` with `domain/` (pure values,
validation and decisions), `store/` (`pools` migrations and SQLite repository), `server/` (service,
slot ledger), `adapters/` (ACP probe, pi registry), `fakes/` and `testing/` (repository contract,
probe and registry fakes). Domain code imports neither Kysely, the SDK nor pi-ai.
*Alternative:* putting the probe in `session-pool`. Rejected in the brainstorm.

**D2. Three ports owned by this package.**
- `AgentProbe.check(agent): Async<ProbeReport, "start-failed" | "timeout" | "protocol-error">`.
  It runs `initialize`, then `session/new`, then reads the options. For each value of the
  `model`-category option it calls `set_config_option` and reads the `thought_level` options.
  Finally it closes the session and kills the process.
- `ModelRegistry`: a read-only lookup of pi-ai models by `provider/id`, returning cost,
  context window, reasoning flag and `supportsMidConvoEffort`.
- `PoolsRepository`: persistence. A SQLite and an in-memory version pass one contract suite, as in
  `projects`.

The real `AgentProbe` uses `@agentclientprotocol/sdk` 2.13.0 (`client()`, `ClientApp.connect`,
`ndJsonStream`, `connection.agent.request(...)`) over `Bun.spawn` stdio. It advertises no file system, terminal or elicitation
capability, runs in a fresh empty temporary directory and has a default overall timeout of 30 s
(a dependency, not `AppConfig`, since no user setting was asked for). The child inherits the
daemon's environment through `Bun.spawn`, so no module reads `process.env`. The real
`ModelRegistry` reads pi-ai's static built-in catalog (`getBuiltinProviders`/`getBuiltinModels`):
no network, no credentials.
*Alternative:* `createModels().getAvailable()`. It needs auth and network, and its results vary per
machine.

The adapters (probe, registry) and the service sit behind a `./server` entry, so the root entry stays
free of the SDK and pi-ai's catalog, as `@livespec/references/server` does. The service is split by
area (orchestrator pool, agents, model edits, candidates) behind a thin `createModelPools`, and its
mutating commands run one at a time through one promise chain. That way a check that probes for
up to 30 s cannot overwrite an edit made meanwhile: the check reads the stored models after the
probe returns.

**D3. Identity.** A worker model is `ModelRef { agentId, modelId }`, with `modelId` set to the value
the agent advertises. Agent ids are user-chosen slugs that pass `parseId("agent", …)`. The agent id
`pi-ai` is reserved for the orchestrator pool, whose `modelId` is `provider/id`. That keeps
`project-settings`' `orchestratorModel: ModelRef` unchanged, and adding a worker agent with id
`pi-ai` is refused.

**D4. Per-field provenance instead of versions.** Tier and scores record their source (`decider`
or `user`). The cache trait records one of `seed`, `decider`, `measured` or `user`. The rules:
- A decider scoring never overwrites a user value.
- A seed never overwrites a non-seed value.
- A measured cache loss always sets the flag (`measured`), and the user can clear it again.

Discovery creates a model as disabled, with no tier and no scores, and seeds the trait and cost
from the registry. Rediscovery adds new models and updates thinking levels. A model that is no
longer advertised is marked `unavailable` and keeps every edit; it is never deleted.
*Alternative:* optimistic versions per model, as for settings. This adds conflict handling to every
write for no consumer that needs it yet.

**D5. Cache-trait seeding rule.** For a model whose `provider/id` is in pi's registry:
- if `supportsMidConvoEffort` is `true`, the flag is false;
- otherwise, if the provider is in the fixed known-losing list (`anthropic`, `openai`,
  `openai-codex`, `google`, `google-vertex`, `github-copilot`), the flag is true;
- otherwise the flag stays unset.

Models not in the registry stay unset, which means "keeps the cache" by the owner's default. The
list is a domain constant, so correcting it is a one-line change.

**D6. Cost.** Cost is stored per million tokens (input, output, cache read, cache write) when the
registry knows the model, and the user can edit it. `ModelCandidate.costPerMTokens` is the blended
price `(3 × input + output) / 4`, the usual 3:1 input-to-output blend. It is absent when there is
no input or output price.

**D7. Efforts offered.** Each model stores the agent's raw thinking levels. Its offered efforts are
the levels whose names are in `EFFORTS`, in `EFFORTS` order. Mapping other names, such as `off` or
`minimal`, is left to `session-pool`.

**D8. Slot ledger in memory.** A singleton `SlotLedger` holds one slot per `SessionId` with the
session's model and role. `acquire` checks, in order:
1. the agent limit;
2. the model limit, if one is set;
3. the shaping limit, for role `shaping`;
4. the total limit.

The total limit comes from app settings. A request with purpose `user-wake` may use one slot above
`totalSessions` ("one extra reserved for waking a session for the user"). Orchestrator sessions run
in the app (pi-durable), take no worker slot and are not accepted. `acquire` is idempotent per
session id and refuses with `no-free-slot`, naming the full limit. `release` is idempotent.

After a restart the ledger starts empty, and `session-pool` re-acquires slots for the sessions it
resumes (its scope). The app limits are read through a narrow `SessionLimits` function that the
composition root backs with `AppSettingsService.get()`, so `model-pools` does not import
`@livespec/projects`.
*Alternative:* persisting slots. A crash would leave stale rows, and recovering them is
`session-pool`'s job anyway.

**D9. Candidate listing.** `candidates({ role, frontierAllowed })` returns a `ModelCandidate` for each
model that meets all of these:
- its agent is enabled and its last start check succeeded;
- the model is enabled, available and has a tier;
- the tier is allowed (`frontier` only when allowed);
- the ledger has a free slot for it.

Effort ceilings and tier mix stay with the deciders.

**D10. Contract change in `domain-contracts`.** `ModelScoring.effortChangeKeepsCache:
boolean | "unknown"` becomes `effortChangeBreaksCache?: boolean`. `validateModelScoring` accepts an
absent value or a boolean and rejects anything else. The scripted decider and the contract suite
follow. No caller exists outside `packages/contracts`.

**D11. Composition.** `compose.ts` adds `poolsMigrations`. `wire.ts` binds `ModelPoolsToken` to a
singleton service built from the store, the real probe, the pi registry, the ledger, the `Clock`,
the `Logger` and the `Tracer`, plus `SessionLimits` from `AppSettingsToken`. Service commands run in
spans named `pools.<command>`, using the `traced` pattern from `projects`.

## Risks / Trade-offs

- [The known-losing provider list goes stale as pi adds models] → The decider, the user and a
  measured loss correct each model. The list is one constant with a test pinned to the owner's
  examples.
- [An agent hangs during the probe] → An overall timeout kills the agent process, and the check is
  recorded as failed with `timeout`. Grandchildren of an agent are its own responsibility (pi-acp
  kills its pi child on EOF).
- [Probing many models runs one `set_config_option` per model] → It happens on one probe session,
  only when an agent is added or refreshed, never per launch.
- [The in-memory ledger is lost on restart] → This is intended: `session-pool` rebuilds it from the
  sessions it resumes.
- [`@agentclientprotocol/sdk` changes its API] → The pin is exact, and only the probe adapter
  imports it.
- [Changing a shipped contract] → No consumer exists yet, and the change is covered by the existing
  contract suite.

## Migration Plan

This adds the `pools` migration set (`<timestamp>_pools_create_tables`), so existing databases gain
empty tables and nothing else changes. Rollback: revert the change. The tables stay unused, because
the store has no down migrations.

## Open Questions

- None.
