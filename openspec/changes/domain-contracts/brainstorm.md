## Design Summary

**Intent.** Wave 2 has twelve changes (project-settings, durable-docs, inputs, references-search, repo-workspace, forge-accounts, model-pools, mcp-server, role-prompts, usage-metrics, workflow-packs, skill-library) that must build and test in parallel. They need one shared vocabulary and one set of seams to infrastructure that does not exist yet. `domain-contracts` provides that vocabulary, the port interfaces, an in-memory fake for every port, and a contract test suite per port. Later adapters (forge-github, forge-gitea, repo-workspace, verify-runner, decider-rules, decider-system-one, session-pool, usage-metrics) prove they honour the same contract by passing the same suite.

**Scope (settled by issue #18, not reopened).**

- A new workspace package `packages/contracts` (`@livespec/contracts`) with:
  - branded ids, `Result` and domain errors;
  - shared value types: phase kinds, change and unit statuses, priority, model tier `basic | broad | deep | frontier`, effort `low | medium | high | xhigh | max`, the 14 capability tags and the 4 operating traits;
  - the ports `ForgePort`, `GitPort`, `VerifyPort`, `DeciderPort`, `AgentSessionPort`, `UsagePort`, `Clock`, `IdGenerator`, `EventBus`, and the domain event catalog the `EventBus` carries;
  - an in-memory fake per port;
  - an exported contract test suite per port, which the fake passes and every real adapter must also pass.
- The domain stays free of infrastructure (ddd-standards): no IO, no clock reads, no id generation inside domain code; those arrive through `Clock` and `IdGenerator`.

**Acceptance (settled).** Every port has a fake that passes its exported contract suite; no runtime dependency beyond the standard library; the capability tags match the approved list exactly.

**Design references honoured.**

- Principles 1–4 (01-workflow §3): code decides, agents judge; nobody waits inside a call; state is derived from recorded facts; store first, act after. Ports return outcomes as values and never block on a human; the event catalog records facts, not typed-in states.
- Sessions and models (01-workflow §10, 20-agents "Capability tags, revised"): a model is chosen only when a session is created; the decider picks model and effort from offered candidates and offered efforts; tier rates models, effort rates work.
- Forge v1 (01-workflow §12): issues (search, create, label, comment, close), PR (create, CI status, squash merge, close); every write starts with the application's marker line. The forge-github brief makes this an adapter acceptance criterion, so a forge port is given the marker when it is constructed and prepends it to every body it writes.

**Living specs touched.** None. The only living specs are `repo-scaffold` and `pi-acp`; this change adds a package under the existing workspace layout and follows the existing requirements (exact versions, strict TypeScript, `bun test`, license field). No specified requirement changes.

**Goals.** Stable, small port shapes that later changes can depend on without edits; fakes good enough to drive every wave-2 test; contract suites that make "the fake behaves like the real thing" checkable.

**Non-goals.** Real adapters for forge, git, verify, decider, agent session and usage (owned by their changes); persistence, outbox and retries (sqlite-store); aggregates and business rules (workflow-core changes).

**Anti-goals.** A contracts package that grows business rules or infrastructure imports; fakes so permissive that tests pass against them and fail against real adapters; port shapes that leak a specific vendor (GitHub, ACP wire format, git CLI flags).

## Alternatives Considered

### Alternative A: One package with separate entry points for contracts, fakes and contract suites
- **Approach**: `@livespec/contracts` exposes the types and ports from its root, the fakes from a `fakes` entry and the contract suites from a `testing` entry.
- **Pros**: one dependency for every consumer; production code imports only the root; fakes and suites ship next to the contract they mirror, so a port change and its fake change land in one commit.
- **Cons**: test-only code lives in a production package (kept out of production imports by the entry points).
- **Why chosen**: see Agreed Approach.

### Alternative B: Separate packages for contracts, fakes and suites
- **Approach**: `@livespec/contracts`, `@livespec/contracts-fakes`, `@livespec/contracts-testing`.
- **Pros**: the strictest separation of test code.
- **Cons**: three manifests to version together; every port change touches three packages; no real benefit while everything is a private workspace package.
- **Why not chosen**: costs coordination without protecting anything Alternative A does not already protect through entry points.

### Alternative C: Each owning change defines its own port
- **Approach**: forge-accounts defines `ForgePort`, repo-workspace defines `GitPort`, and so on.
- **Pros**: the port lives next to its real adapter.
- **Cons**: wave-2 consumers would wait for wave-2/3 owners; contradicts the issue's approved scope.
- **Why not chosen**: excluded by the settled scope.

## Agreed Approach

Alternative A: one package, three entry points (contracts, fakes, contract suites). Each contract suite is a function that takes a factory for the subject under test and the fixtures that subject needs, so the same suite runs against the fake in this change and against each real adapter in its own change.

## Key Decisions

- The package is `@livespec/contracts` at `packages/contracts`, following the repo-scaffold package conventions.
- Capability tags are exactly the 14 of "Capability tags, revised for per-session choice": `investigation`, `specification`, `planning`, `writing`, `verification`, `backend`, `frontend`, `data`, `infrastructure`, `testing`, `debugging`, `code-review`, `security-review`, `ui-design`; operating traits exactly `long-context`, `tool-reliability`, `instruction-following`, `speed`.
- Expected failures at a port (not found, conflict, unauthorized, timeout, invalid decider answer) are returned as values; only defects throw.
- Ports name domain concepts, not vendors: a forge issue, not a GitHub issue; a session update, not an ACP message.
- Contract suites run on `bun:test`, which ships with the Bun runtime, so the "standard library only" criterion holds.
- Shapes the design leaves unsettled (for example Shaping status values) are not invented here; they are added by the change that settles them.

## Open Questions

None. The issue lists none, and the settled design answers everything this change needs.
