## Why

The pools settings screen (`ui-settings-pools` #58) lets the user add an agent runtime by picking it from a list. How a runtime is launched belongs to the agent profiles in `session-pool` (`agent-profiles` #158). A list kept in the web app would duplicate that knowledge and need a UI change for every new runtime. `session-pool` should publish the runtimes it knows, derived from its profiles.

## What Changes

- Agent profiles that livespec can launch by default declare a launch value (label, command, arguments): `pi` (`pi (pi-acp)`, `pi-acp`, no arguments), `opencode` (`opencode acp`) and `claude` (`npx -y @agentclientprotocol/claude-agent-acp@0.117.1`). The `default` profile declares none.
- New `knownRuntimes()` on the `@livespec/session-pool` root: one entry per profile that declares a launch value, in profile order, with profile name, label, command, arguments and skill delivery (the profile's, or `flag` when it declares none).
- Every entry selects its own profile again through `profileFor`.
- No change to `profileFor`, to existing profile values, or to profile behaviour.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `session-pool`: *Agent profile contents* gains the optional launch value per profile; a new requirement *Known agent runtimes* defines the catalog.

## Impact

- `packages/session-pool/src/domain/profiles.ts` (type, profile data and `knownRuntimes()`), re-exported by the package root as today.
- Additive public API of `@livespec/session-pool`; no consumer changes in this change. `ui-settings-pools` #58 consumes it later.
- No dependency, schema or migration change.
