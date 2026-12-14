## Design Summary

The pools settings screen (`ui-settings-pools` #58) lets the user add an agent runtime by picking it from a list. The knowledge of how each runtime is launched belongs to the agent profiles in `session-pool` (`agent-profiles` #158), so `session-pool` publishes that list itself:

- Each agent profile that livespec can launch by default declares a launch value: a human label, a command and its arguments. `pi`, `opencode` and `claude` declare one; `default` declares none.
- `session-pool` exposes the list of known runtimes, built from the profiles that declare a launch value, in profile order. Each entry carries the profile name, label, command, arguments and the skill delivery method (the profile's, or `flag` when the profile declares none).
- Each entry, launched as listed, selects its own profile again through the existing selection function, so the catalog can never offer a runtime the pool would treat as a different agent.
- The web app holds no runtime knowledge: its client imports only the types, and the composition root resolves the value.

Living requirements involved (`openspec/specs/session-pool/spec.md`):

- *Agent profile selection*: unchanged; the catalog relies on it (pi `pi-acp`, opencode `opencode acp`, claude `npx -y @agentclientprotocol/claude-agent-acp@0.117.1` are the values this requirement already pins in *Profiles by command*).
- *Agent profile contents*: extended. Profiles additionally declare an optional launch value; no existing value changes.
- New requirement: the known runtimes catalog.

## Alternatives Considered

### Alternative A: Runtime list in the web app
- **Approach**: `ui-settings-pools` keeps its own list of runtimes and launch commands.
- **Pros**: no change to `session-pool`.
- **Cons**: duplicates launch knowledge owned by the profiles (SRP/DRY); every new runtime needs a UI change (OCP); the list can drift from `profileFor`.
- **Why not chosen**: the reason this change was split out of #58.

### Alternative B: Separate catalog table beside the profiles
- **Approach**: a standalone `KNOWN_RUNTIMES` constant in `session-pool`, independent of `AgentProfile`.
- **Pros**: no change to the profile type.
- **Cons**: adding a profile needs a second edit; the profile and its launch value can diverge.
- **Why not chosen**: fails the criterion "adding a profile with `launch` adds it to `knownRuntimes()` with no other change".

## Agreed Approach

The approved scope of issue #170: an optional `launch` on `AgentProfile`, and `knownRuntimes()` derived from the profiles that declare it, in profile order, checked against `profileFor`. It keeps launch knowledge next to the rest of each profile and needs no consumer change when a runtime is added.

## Key Decisions

1. (Issue, approved) `AgentProfile.launch?: { label, command, args }`; `pi` launches as `pi-acp` with no arguments and label `pi (pi-acp)`; `opencode` and `claude` use the command and arguments #158 pins; `default` has none.
2. (Issue, approved) `knownRuntimes()` is exported from the `@livespec/session-pool` root; `KnownRuntime = { profile, label, command, args, skillDelivery }`; `skillDelivery` falls back to `flag` here, not in consumers.
3. (Issue, approved) A test checks that every entry selects its own profile through `profileFor({ command, args })`.
4. (Assumption, same label format as pi) Labels: `opencode (opencode acp)` and `Claude (claude-agent-acp)`.
5. Out of scope (issue): the settings screen and picker, new profiles, any change to `profileFor` or profile behaviour.

## Open Questions

None. The issue lists no open question; the design is confirmed as approved.
