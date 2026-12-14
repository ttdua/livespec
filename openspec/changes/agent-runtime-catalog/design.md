## Context

`packages/session-pool/src/domain/profiles.ts` holds four `AgentProfile` constants (`PI`, `OPENCODE`, `CLAUDE`, `DEFAULT`) and `profileFor({ command, args })`, which picks a profile through the private map `PROFILES_BY_PROGRAM` (program name → profile; `opencode` and `ocd` both map to `OPENCODE`). There is no ordered list of profiles, and no profile states how it is launched. The launch values come from what #158 verified in its smoke runs and pinned in the *Profiles by command* scenario.

## Goals / Non-Goals

**Goals:**
- One place (the profile) declares how a runtime is launched; the catalog is derived from it.
- `knownRuntimes()` usable from the composition root; types usable from client code.

**Non-Goals:**
- The settings screen and picker (#58), new profiles, any change to `profileFor` or profile behaviour.
- Checking that a launch command is installed; #58 checks a runtime when it is added.

## Decisions

**D1. `launch` is optional data on `AgentProfile`.** `launch?: { label, command, args }`, set on `PI`, `OPENCODE`, `CLAUDE`; absent on `DEFAULT`. Labels: `pi (pi-acp)` (issue), `opencode (opencode acp)`, `Claude (claude-agent-acp)` (brainstorm decision 4). Alternative: a separate catalog constant; rejected because a profile and its launch value could diverge and adding a runtime would need two edits.

**D2. Profile order comes from the selection table.** "Profile order" is the order in which profiles first appear in the existing `PROFILES_BY_PROGRAM` table (`pi`, `opencode`, `claude`), deduplicated because `OPENCODE` is mapped twice; `DEFAULT` is not in the table and has no `launch` anyway. A new profile is reachable only by adding it to that table, so the catalog picks it up with no other edit. Alternative: a separate ordered `PROFILES` list; rejected because a new profile would need a second registry entry, and `export *` from `profiles.ts` would make that list public API. `profileFor` and the table stay unchanged.

**D3. A pure derivation plus a bound `knownRuntimes()`.** `runtimesFrom(profiles: readonly AgentProfile[])` in a new `domain/runtimes.ts` maps the profiles with `launch` to `KnownRuntime`, in the given order, resolving `skillDelivery ?? "flag"` so consumers never apply the fallback. It is not re-exported from the package root; it exists so the "a launchable profile joins the catalog" scenario is tested with a fake profile, without adding a real one. `KnownRuntime` lives beside `runtimesFrom` and is re-exported from the root as a type only. `knownRuntimes()` lives in `profiles.ts` (`runtimesFrom` over the deduplicated selection-table order), which keeps the table private and reaches the root through the existing `export * from "./domain/profiles.ts"`. `runtimes.ts` imports only types from `profiles.ts` (`import type`), so there is no runtime cycle. The root is domain-only, so #58's client can import `type KnownRuntime` while the composition root calls the function.

**D4. Round-trip check as a test.** A test asserts `profileFor({ command, args }).name === entry.profile` for every entry; a launch value that no longer selects its profile fails CI rather than silently falling to `default`.

## Risks / Trade-offs

- [`opencode` and `pi-acp` are not version-pinned; the binary on `PATH` decides behaviour] → unchanged from #158; the smoke tests verify a given install, and #58 checks the runtime when added.
- [`npx` needs Node and network on first launch] → the `claude` launch value is the one #158 pinned and verified; users can edit the command in #58.
- [A profile with `launch` but no entry in the selection table would be missing from the catalog] → such a profile could never be selected either; the round-trip test (D4) covers the entries that exist.
