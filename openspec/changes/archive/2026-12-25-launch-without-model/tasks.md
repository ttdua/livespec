## 1. Project setting `emptyTier`

Blocked by: none

- [x] 1.1 Add `EMPTY_TIERS` and `EmptyTier` to `@livespec/contracts`
- [x] 1.2 Replace `allowTierDown` by `emptyTier` (default `up`) in the project settings and their validation
- [x] 1.3 Read older stored settings: `allowTierDown` `true` as `down`, `false` or missing as `up`
- [x] 1.4 Keep the launch settings of `apps/web` compiling until group 2 replaces them

## 2. Tier choice in both directions

Blocked by: 1

- [x] 2.1 Add the shared tier walk `reachableTier` to `@livespec/decider`
- [x] 2.2 Model choice by rules: the used tier, busy candidates, `tier-up`, the implementer's model
- [x] 2.3 Decider path: the used tier, busy tiers, `tier-up`, a busy tier recorded without the rules
- [x] 2.4 Tuning windows: one decision per session, the latest that chose a model
- [x] 2.5 Session pool and composition: pass `emptyTier` and the busy models to both paths
- [x] 2.6 Adapt the launch and launch blocked tests that relied on an empty tier

## 3. Waiting launches

Blocked by: 2

- [x] 3.1 Try the waiting launches after changes of worker models, settings and tier cut points
- [x] 3.2 Keep a `no-candidate` with the fingerprint of its inputs and ask again only when it changed
- [x] 3.3 Check a kept decision against the session's offer before it is used
- [x] 3.4 Let the scheduler run again after a failed run

## 4. Documentation and full check

Blocked by: 3

- [x] 4.1 Describe `emptyTier` in `docs/design/workbench/01-workflow.md`
- [x] 4.2 Name `emptyTier` in the Purpose of the living spec `decider-tier-scoring`, which a delta cannot change
- [x] 4.3 Check that `allowTierDown` remains only where older settings are read or refused
- [x] 4.4 Run `task check`, `task test:os` and the strict replay of both browser test groups
