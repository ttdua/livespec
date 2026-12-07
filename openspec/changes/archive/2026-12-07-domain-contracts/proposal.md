## Why

Twelve wave-2 changes of the livespec workbench must build and test in parallel, but they all touch infrastructure that other changes own: the forge, git, Verify runs, the decider, agent sessions, usage records, time, ids and domain events. Without one shared vocabulary and one set of seams, each change would invent its own types and wait for real adapters. Defining the ports, fakes and contract suites first lets every later change build against stable shapes now and lets each real adapter prove it honours the same contract.

## What Changes

- New workspace package `@livespec/contracts` at `packages/contracts`, with three entry points: the contracts (root), the in-memory fakes (`fakes`) and the contract test suites (`testing`), plus a `system` entry with the standard-library `Clock` and `IdGenerator`.
- Shared kernel: branded ids, `Result`, domain errors, and the shared value types (phase kinds, change and unit statuses, priority, request kinds, session roles, difficulty, build mode, project mode, model tier, effort, the 14 capability tags and 4 operating traits, token usage, repository references).
- Ports: `ForgePort`, `GitPort`, `VerifyPort`, `DeciderPort`, `AgentSessionPort`, `UsagePort`, `Clock`, `IdGenerator`, and `EventBus` with the domain event catalog.
- One in-memory fake per port and one exported contract test suite per port; every fake passes its suite.
- No runtime dependency beyond the Bun runtime and its standard library; no infrastructure inside the contracts.

## Capabilities

### New Capabilities

- `domain-contracts`: the shared kernel types, the infrastructure ports with their behavioural contracts, the domain event catalog, the in-memory fakes and the contract test suites that real adapters must pass.

### Modified Capabilities

None.

## Impact

- New code: `packages/contracts/**`; `bun.lock` gains the workspace entry only.
- No change to `apps/web`, the check gate, CI or existing packages.
- Later changes depend on `@livespec/contracts` (`workspace:` reference): project-settings, durable-docs, inputs, references-search, repo-workspace, forge-accounts, model-pools, mcp-server, role-prompts, usage-metrics, workflow-packs, skill-library; adapters (forge-github, forge-gitea, repo-workspace, verify-runner, decider-rules, decider-system-one, session-pool, usage-metrics) must pass the matching contract suite.
