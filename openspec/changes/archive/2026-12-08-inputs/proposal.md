## Why

Decision D18 makes the workbench non-blocking: nothing that arrives while an agent works may stop it. Today there is no place to keep what arrives (answers, user instructions, CI and Verify results, notices) or rules for when an agent session takes it. `session-pool` (#42) and `orchestrator` (#44) are blocked on this queue. Building it now lets later changes enqueue and deliver without each inventing its own, and restarts lose nothing.

## What Changes

- New package `@livespec/inputs` with its own SQLite tables and migration module `inputs`.
- Inputs of class `answer`, `instruction`, `signal` or `notice`, addressed to one agent session, stored with a producer-supplied idempotency key; a repeated key returns the stored Input.
- Per-session order and the states `queued` → `delivered` → `read` → `acknowledged` (instructions only), with every transition recorded.
- Delivery through `AgentSessionPort.deliver`: steer into a running session, wake an idle session unless only notices are queued, never deliver the same Input twice.
- Read recorded from session updates; acknowledgement of instructions.
- Transfer of unread Inputs to a replacement session.
- Routing records for chat messages: decision, reason, quoted evidence, target and redirects.
- The composition root runs the `inputs` migrations and binds the Input and routing services.

## Capabilities

### New Capabilities
- `inputs`: the per-session Input queue (classes, order, states, idempotency, delivery rules, read and acknowledgement, replacement transfer) and routing records for chat messages.

### Modified Capabilities
- `composition-root`: requirement *Composition root* also runs the `inputs` migrations and binds the Input and routing services.

## Impact

- New: `packages/inputs` (domain, store, services).
- Modified: `apps/web/src/lib/server/composition/` (`tokens.ts`, `wire.ts`, `compose.ts`), `apps/web/package.json`, `tests/web/composition/*`.
- Reused unchanged from `domain-contracts`: `InputId`, `SessionId`, `AgentSessionPort` with its `ScriptedAgentSession` fake, the `input.queued` event. From `sqlite-store`: `transact`, module migrations, `createTestStore`.
- No new runtime dependency (Kysely is already used at the pinned version).
