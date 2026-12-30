# Verification Report

**Change**: `define-agent-tools`
**Verified at**: `2026-12-30 22:35`
**Iteration**: `1`
**Verifier**: `superspec.verifier`, two passes: (1) requirements and scenarios of `mcp-tools-change`, `change-lifecycle`, `durable-docs` and `requests`; (2) those of the other capabilities, the contracts and the design. The parent ran checks 1, 2 and 6 and every test suite, confirmed W1 in the code, and checked by script that every requirement and every new or changed scenario is listed and that every cited file and line exists.

---

## 1. Structural Validation (`openspec validate define-agent-tools`)

- [x] The command passes for this change

**Result**:

```text
Change 'define-agent-tools' is valid
```

Exit 0. Nine warnings, all about requirement texts longer than 500 characters.

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 27 of 27

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: 47 of 47 have implementation evidence (27 ADDED, 20 MODIFIED); one with a warning (W1)
- REMOVED, RENAMED: `Not applicable`, there are none

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Main agent tool set (mcp-tools-change) | ADDED | Pass | `packages/mcp/src/tools/main-agent.ts:10`, `apps/web/src/lib/server/composition/wire-mcp.ts:77`, `tests/repo/mcp-guard.test.ts` |
| Change state check (mcp-tools-change) | ADDED | Pass | `packages/mcp/src/tools/change-state.ts:14`, `packages/mcp/src/domain/change-tools.ts:63` |
| States that allow a main agent tool (mcp-tools-change) | ADDED | Pass | `packages/mcp/src/domain/change-tools.ts:51`, `packages/mcp/src/domain/change-tools.ts:63`, `packages/mcp/src/domain/change-tools.ts:78` |
| Change document tool (mcp-tools-change) | ADDED | Pass | `packages/mcp/src/tools/change-drafts.ts:21`, `apps/web/src/lib/server/composition/change-agent/delta.ts:130` |
| Spec delta tool (mcp-tools-change) | ADDED | Pass | `packages/mcp/src/tools/change-drafts.ts:86`, `apps/web/src/lib/server/composition/change-agent/delta.ts:49`, `apps/web/src/lib/server/composition/change-agent/delta.ts:91` |
| Draft writes check the change in their transaction (mcp-tools-change) | ADDED | Pass | `apps/web/src/lib/server/composition/change-agent/delta.ts:99-111`, `packages/changes/src/server/document.ts:21` |
| Drafts as references (mcp-tools-change) | ADDED | Pass | `apps/web/src/lib/server/composition/change-agent/draft-references.ts:76`, `apps/web/src/lib/server/composition/change-agent/draft-references.ts:115`, `apps/web/src/lib/server/composition/wire.ts:644` |
| Gate request tool (mcp-tools-change) | ADDED | Pass, see W1 | `apps/web/src/lib/server/composition/change-agent/gate.ts:57-86`, packages/mcp/src/tools/port-errors.ts:17-20 (see W1) |
| Change question tool (mcp-tools-change) | ADDED | Pass | `packages/mcp/src/tools/change-requests.ts:73`, `apps/web/src/lib/server/composition/change-agent/question.ts:10` |
| Reply tool (mcp-tools-change) | ADDED | Pass | `packages/mcp/src/tools/reply.ts:15`, `packages/requests/src/server/commands.ts:94`, `packages/requests/src/server/recipient.ts:18` |
| Message tools of the main agent (mcp-tools-change) | ADDED | Pass | `packages/mcp/src/tools/change-messages.ts:62`, `apps/web/src/lib/server/composition/change-agent/messages.ts:17-27` |
| Status of a change (mcp-tools-change) | ADDED | Pass | `apps/web/src/lib/server/composition/change-agent/change-status.ts:111` |
| Status of a Shaping (mcp-tools-change) | ADDED | Pass | `apps/web/src/lib/server/composition/change-agent/shaping-status.ts:41` |
| Allowed actions and requested changes in a status (mcp-tools-change) | ADDED | Pass | `apps/web/src/lib/server/composition/change-agent/role-actions.ts:9`, `apps/web/src/lib/server/composition/change-agent/open-requests.ts:13` |
| Main agent tools in the app (mcp-tools-change) | ADDED | Pass | `apps/web/src/lib/server/composition/change-agent/index.ts:11`, `apps/web/src/lib/server/composition/wire-mcp.ts:77` |
| Change document (change-lifecycle) | ADDED | Pass | `packages/changes/src/domain/document.ts:31`, `packages/changes/src/server/document.ts:9` |
| Authoring a spec (change-lifecycle) | ADDED | Pass | `packages/changes/src/domain/authoring.ts:12`, `packages/changes/src/server/in-unit.ts:88` |
| Define gate conditions (change-lifecycle) | ADDED | Pass | `packages/changes/src/domain/define-gate.ts:20`, `packages/changes/src/domain/define-gate.ts:38` |
| Agent progress on a change (change-lifecycle) | ADDED | Pass | `packages/changes/src/domain/lifecycle.ts:119` |
| Phase gate read (change-lifecycle) | ADDED | Pass | `packages/changes/src/server/phase-gate.ts:10`, `packages/changes/src/server/reads.ts:115` |
| Timeline (change-lifecycle) | MODIFIED | Pass | `packages/changes/src/domain/document.ts:57-67`, `packages/changes/src/domain/lifecycle.ts:119` |
| Spec phase without a spec delta (change-lifecycle) | MODIFIED | Pass | `packages/changes/src/server/phases.ts:40`, `apps/web/src/lib/server/composition/change-units.ts:117` |
| Draft delta revision (durable-docs) | ADDED | Pass | `packages/durable-docs/src/services/write-delta.ts:99`, `packages/durable-docs/src/services/apply.ts:120`, `packages/durable-docs/src/services/durable-docs.ts:85` |
| Delta writes inside a caller's transaction (durable-docs) | ADDED | Pass | `packages/durable-docs/src/services/in-unit.ts:53` |
| Content schemas without storage (durable-docs) | ADDED | Pass | `packages/durable-docs/src/content/index.ts:16` |
| Durable docs storage (durable-docs) | MODIFIED | Pass | `packages/durable-docs/src/store/schema.ts:114`, `packages/durable-docs/src/store/docs-repository.ts:251` |
| Gate state read (requests) | ADDED | Pass | `packages/requests/src/server/queries.ts:34`, `packages/requests/src/server/in-unit.ts:45` |
| Opening a request (requests) | MODIFIED | Pass | `packages/requests/src/server/insert.ts:21`, `packages/requests/src/server/insert.ts:54` |
| Answering a request (requests) | MODIFIED | Pass | `packages/requests/src/domain/answer.ts:83-110`, `packages/requests/src/user/answers.ts:38` |
| Discussion does not answer (requests) | MODIFIED | Pass | `packages/requests/src/domain/thread.ts:22`, `packages/requests/src/domain/thread.ts:44`, `packages/requests/src/server/commands.ts:94` |
| App container composition, status reader sentence (composition-root) | MODIFIED | Pass | `apps/web/src/lib/server/composition/wire-mcp.ts:39-63`, `apps/web/src/lib/server/composition/orchestrator-adapters.ts:196` |
| Domain event catalog (domain-contracts) | MODIFIED | Pass | `packages/contracts/src/events/catalog.ts:75-83`, `packages/contracts/src/events/catalog.ts:262`, `packages/contracts/tests/events/catalog.test.ts:182-238` |
| Acknowledge an instruction (inputs) | MODIFIED | Pass | `packages/inputs/src/server/acknowledge.ts:37-60`, `packages/inputs/src/store/input-repository.ts:88`, `packages/inputs/src/store/input-repository.ts:204`, `packages/inputs/src/domain/rules.ts:13-40` |
| MCP package (mcp-server) | MODIFIED | Pass | `packages/mcp/src/index.ts:1-18`, `packages/mcp/src/change-ports.ts:14-92`, `packages/mcp/tests/testing/index.ts:1-7` |
| Registration checks (mcp-server) | MODIFIED | Pass | `packages/mcp/src/services/registry.ts:47`, `packages/mcp/src/services/registry.ts:63` |
| Status tool (mcp-server) | MODIFIED | Pass | `packages/mcp/src/tools/shared-read.ts:15`, `apps/web/src/lib/server/composition/change-agent/change-status.ts:111`, `apps/web/src/lib/server/composition/change-agent/shaping-status.ts:41` |
| Shaping agent tool set (mcp-tools-shaping) | MODIFIED | Pass | `packages/mcp/src/tools/shaping-agent.ts:17`, `packages/mcp/src/tools/shaping-agent.ts:215`, `packages/mcp/src/domain/shaping-tools.ts:3` |
| Shaping agent ports (mcp-tools-shaping) | MODIFIED | Pass | `packages/mcp/src/shaping-ports.ts:121`, `packages/mcp/tests/testing/shaping-ports.ts`, `tests/repo/mcp-guard.test.ts:33-55` |
| Shaping state check (mcp-tools-shaping) | MODIFIED | Pass | `packages/mcp/src/tools/shaping-state.ts:13`, `packages/mcp/src/domain/shaping-tools.ts:26` |
| Tools while the brief is in review (mcp-tools-shaping) | MODIFIED | Pass | `packages/mcp/src/domain/shaping-tools.ts:15-39`, `apps/web/src/lib/server/composition/change-agent/shaping-status.ts:62` |
| Shaping agent tools in the app (mcp-tools-shaping) | MODIFIED | Pass | `apps/web/src/lib/server/composition/wire-mcp.ts:71`, `apps/web/src/lib/server/composition/shaping-agent-adapters.ts:181`, `apps/web/src/lib/server/composition/wire-shapings.ts:64` |
| Hand-back from a named change (orchestrator) | ADDED | Pass | `packages/orchestrator/src/server/hand-back.ts:33`, `packages/orchestrator/src/server/hand-back.ts:54`, `packages/orchestrator/src/domain/attempt.ts:27` |
| Prompt set version (role-prompts) | MODIFIED | Pass | `packages/prompts/src/version.ts:4`, `packages/prompts/tests/fingerprint.test.ts:25`, `packages/prompts/tests/fingerprint.test.ts:125` |
| Core livespec skills (role-prompts) | MODIFIED | Pass | `packages/prompts/src/core-skills/working.ts:27-28`, `packages/prompts/src/core-skills/working.ts:52-56`, `packages/prompts/src/core-skills/working.ts:80`, `packages/prompts/src/core-skills/shaping.ts:17`, `packages/prompts/tests/core-skills/core-skills.test.ts:113-189` |
| Define gate that cannot be approved (ui-request-frame) | ADDED | Pass | `apps/web/src/lib/features/requests/domain/refusal.ts:17`, `apps/web/src/lib/features/requests/domain/refusal.ts:36`, `apps/web/src/lib/features/requests/remote/requests.remote.ts:39-45`, `packages/requests/src/domain/answer.ts:105` |
| Changed content blocks the answer (ui-request-frame) | MODIFIED | Pass | `apps/web/src/lib/features/requests/domain/request-version.ts:7-8`, `apps/web/src/lib/features/requests/server/request-item-source.ts:25`, `apps/web/src/lib/server/composition/change-agent/draft-references.ts:115` |
| Agent progress rows (ui-timelines) | ADDED | Pass | `apps/web/src/lib/features/timelines/domain/change-rows.ts:28-49` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 101 new or changed ones below; the 143 unchanged scenarios of modified requirements keep their tests
- [x] The project test command was run fresh in this step

All runs on `1c7baf74`, started 2026-12-30 22:05, one after the other under `caffeinate`.

| Command | Exit | Result |
|---|---|---|
| `task check` | 0 | 13825 pass, 0 fail, 4 skip (opt-in agent smoke tests) |
| `task test:os` | 0 | 35 pass, 0 fail, 2 skip |
| `task e2e:journeys:replay` | 0 | 305 passed, 406 cache entries replayed |
| `task e2e:technical:replay` | 0 | 330 passed, 419 cache entries replayed |

| Scenario | Test |
|---|---|
| Main sessions list their tools (mcp-tools-change) | `packages/mcp/tests/tools/main-agent.test.ts:12` |
| Each role calls its own tool of a shared name (mcp-tools-change) | `packages/mcp/tests/tools/main-agent.test.ts:20` |
| No main agent tool takes a decision (mcp-tools-change) | `packages/mcp/tests/tools/main-agent.test.ts:28` |
| Every main agent tool refused on a closed change (mcp-tools-change) | `packages/mcp/tests/tools/change-state.test.ts:14` |
| Main session bound to a Shaping (mcp-tools-change) | `packages/mcp/tests/tools/change-state.test.ts:25` |
| Change closed after the check (mcp-tools-change) | `packages/mcp/tests/tools/change-state.test.ts:47` |
| Every phase kind (mcp-tools-change) | `packages/mcp/tests/tools/change-state.test.ts:103`, `packages/mcp/tests/domain/change-tools.test.ts:74` |
| Approved gate freezes the drafts (mcp-tools-change) | `packages/mcp/tests/tools/change-state.test.ts:91` |
| Phase without a gate (mcp-tools-change) | `packages/mcp/tests/tools/change-state.test.ts:83`, `packages/mcp/tests/domain/change-tools.test.ts:97` |
| Paused change (mcp-tools-change) | `packages/mcp/tests/tools/change-state.test.ts:70` |
| Rules agree with the changes module (mcp-tools-change) | `tests/repo/change-authoring-parity.test.ts:70` |
| Fields are written one at a time (mcp-tools-change) | `tests/web/composition/change-agent/delta.test.ts:73` |
| Call without a field (mcp-tools-change) | `tests/web/composition/change-agent/delta.test.ts:85`, `packages/mcp/tests/tools/change-drafts.test.ts:45` |
| Mixed operations (mcp-tools-change) | `tests/web/composition/change-agent/delta.test.ts:94` |
| Glossary term found by search (mcp-tools-change) | `tests/web/composition/change-agent/delta.test.ts:123` |
| Successor found by search (mcp-tools-change) | `tests/web/composition/change-agent/delta.test.ts:134` |
| Wrong kind for an item (mcp-tools-change) | `tests/web/composition/change-agent/delta.test.ts:172`, `packages/durable-docs/tests/services/write-delta.test.ts:208` |
| Unknown content key (mcp-tools-change) | `packages/mcp/tests/tools/change-drafts.test.ts:102` |
| Delta write after an abandon (mcp-tools-change) | `tests/web/composition/change-agent/delta.test.ts:238` |
| Delta write after an approval (mcp-tools-change) | `tests/web/composition/change-agent/delta.test.ts:250` |
| Reading the spec delta (mcp-tools-change) | `tests/web/composition/change-agent/draft-references.test.ts:50` |
| An edit makes the gate stale (mcp-tools-change) | `tests/web/composition/change-agent/draft-references.test.ts:91` |
| Draft of another project (mcp-tools-change) | `tests/web/composition/change-agent/draft-references.test.ts:104` |
| Drafts are not searched (mcp-tools-change) | `tests/web/composition/change-agent/draft-references.test.ts:121` |
| Gate cites the drafts (mcp-tools-change) | `tests/web/composition/change-agent/gate.test.ts:50` |
| Next round after Request changes (mcp-tools-change) | `tests/web/composition/change-agent/gate.test.ts:88` |
| Approved while the gate is requested (mcp-tools-change) | `tests/web/composition/change-agent/gate.test.ts:98`, `tests/web/composition/change-agent/gate.test.ts:107`, `tests/web/composition/change-agent/gate.test.ts:131` |
| Spec broken after the request (mcp-tools-change) | `tests/web/composition/change-agent/gate.test.ts:150` |
| Gate revised before an answer (mcp-tools-change) | `tests/web/composition/change-agent/gate.test.ts:174` |
| Successor revises the gate (mcp-tools-change) | `tests/web/composition/change-agent/gate.test.ts:188` |
| Invalid spec (mcp-tools-change) | `tests/web/composition/change-agent/gate.test.ts:201` |
| Question about the change (mcp-tools-change) | `tests/web/composition/change-agent/gate.test.ts:290`, `packages/mcp/tests/tools/change-requests.test.ts:93` |
| Reply appears in the thread (mcp-tools-change) | `tests/web/composition/change-agent/messages.test.ts:123` |
| Request of another subject (mcp-tools-change) | `tests/web/composition/change-agent/messages.test.ts:146` |
| Context and phase entry are skipped (mcp-tools-change) | `tests/web/composition/change-agent/messages.test.ts:45` |
| Only application instructions (mcp-tools-change) | `tests/web/composition/change-agent/messages.test.ts:53` |
| Message of the change is handed back (mcp-tools-change) | `tests/web/composition/change-agent/messages.test.ts:75` |
| Message of another change (mcp-tools-change) | `tests/web/composition/change-agent/messages.test.ts:89` |
| Ready moves nothing (mcp-tools-change) | `tests/web/composition/change-agent/messages.test.ts:99` |
| Status at the start of define (mcp-tools-change) | `tests/web/composition/change-agent/status.test.ts:172` |
| Status after the approval (mcp-tools-change) | `tests/web/composition/change-agent/status.test.ts:197` |
| Status during the review (mcp-tools-change) | `tests/web/composition/change-agent/status.test.ts:313` |
| Listed exactly when allowed (mcp-tools-change) | `tests/web/composition/change-agent/status.test.ts:371`, `tests/web/composition/change-agent/status.test.ts:270` |
| Notes of Request changes (mcp-tools-change) | `tests/web/composition/change-agent/status.test.ts:442` |
| From Start to an approved Define gate (mcp-tools-change) | `tests/web/composition/change-agent/acceptance.test.ts:121` |
| Restart before the approval (mcp-tools-change) | `tests/web/composition/change-agent/acceptance.test.ts:151` |
| Main agent calls are audited without their arguments (mcp-tools-change) | `tests/web/composition/change-agent/tools.test.ts:12` |
| Written fields only (change-lifecycle) | `packages/changes/tests/server/document.test.ts:31` |
| Same content again (change-lifecycle) | `packages/changes/tests/server/document.test.ts:71` |
| Blank field (change-lifecycle) | `packages/changes/tests/server/document.test.ts:82` |
| Outside a specify phase (change-lifecycle) | `packages/changes/tests/server/document.test.ts:108` |
| After the approval (change-lifecycle) | `packages/changes/tests/server/document.test.ts:116` |
| Approval of an earlier iteration (change-lifecycle) | `packages/changes/tests/server/document.test.ts:129` |
| Check inside a caller's unit (change-lifecycle) | `packages/changes/tests/server/document.test.ts:138` |
| No spec delta (change-lifecycle) | `packages/changes/tests/domain/define-gate.test.ts:29` |
| Incomplete document (change-lifecycle) | `packages/changes/tests/domain/define-gate.test.ts:33` |
| Invalid docs (change-lifecycle) | `packages/changes/tests/domain/define-gate.test.ts:39` |
| Content of a paused change (change-lifecycle) | `packages/changes/tests/domain/define-gate.test.ts:64` |
| Gate can be requested (change-lifecycle) | `packages/changes/tests/domain/define-gate.test.ts:55` |
| Progress is recorded (change-lifecycle) | `packages/changes/tests/server/progress.test.ts:11` |
| Blank progress (change-lifecycle) | `packages/changes/tests/server/progress.test.ts:42` |
| Progress on a closed change (change-lifecycle) | `packages/changes/tests/server/progress.test.ts:31` |
| Required only with a delta (change-lifecycle) | `packages/changes/tests/server/phase-gate.test.ts:23` |
| Exit checks are not asked (change-lifecycle) | `packages/changes/tests/server/phase-gate.test.ts:32` |
| Delta written during the move (change-lifecycle) | `packages/changes/tests/server/phases.test.ts:160` |
| Revision follows writes (durable-docs) | `packages/durable-docs/tests/services/draft.test.ts:22` |
| Emptied delta (durable-docs) | `packages/durable-docs/tests/services/draft.test.ts:76` |
| Existing delta after the migration (durable-docs) | `packages/durable-docs/tests/store/migration.test.ts:73` |
| Write rolls back with the caller (durable-docs) | `packages/durable-docs/tests/services/in-unit.test.ts:221` |
| Refused write in a unit (durable-docs) | `packages/durable-docs/tests/services/in-unit.test.ts:248` |
| Unknown key refused (durable-docs) | `packages/durable-docs/tests/content/schemas.test.ts:26` |
| Entry is storage-free (durable-docs) | `tests/repo/durable-docs-entries.test.ts:40` |
| Migration applies after earlier modules (durable-docs) | `packages/durable-docs/tests/store/migration.test.ts:43` |
| State through a gate's life (requests) | `packages/requests/tests/server/queries.test.ts:50` |
| Withdrawn gate (requests) | `packages/requests/tests/server/queries.test.ts:64` |
| Approval read in a unit (requests) | `packages/requests/tests/server/in-unit.test.ts:156` |
| One gate per phase iteration (requests) | `packages/requests/tests/server/commands.test.ts:155`, `packages/requests/tests/server/commands.test.ts:192` |
| Define gate after its approval (requests) | `packages/requests/tests/server/commands.test.ts:163` |
| Second Ship gate (requests) | `packages/requests/tests/server/commands.test.ts:172` |
| Define gate whose spec became invalid (requests) | `packages/requests/tests/user/answers.test.ts:364` |
| Conditions of other requests (requests) | `packages/requests/tests/user/answers.test.ts:385` |
| Discussion Input names its request (requests) | `packages/requests/tests/domain/thread.test.ts:20` |
| Reply on a Shaping review (requests) | `packages/requests/tests/server/commands.test.ts:409` |
| Status without a passed reader (composition-root) | `tests/web/composition/wire.test.ts:1163` |
| Unwired status reader answers unavailable (composition-root) | `tests/web/composition/wire.test.ts:1170` |
| Payloads carry their subjects (domain-contracts) | `packages/contracts/tests/events/catalog.test.ts:450` |
| Limited to key prefixes (inputs) | `packages/inputs/tests/server/input-queue.test.ts:226` |
| Duplicate name is refused (mcp-server) | `packages/mcp/tests/services/registry.test.ts:52` |
| Same name for another role (mcp-server) | `packages/mcp/tests/services/registry.test.ts:76` |
| Only Shaping sessions see the tools (mcp-tools-shaping) | `packages/mcp/tests/tools/shaping-agent.test.ts:117` |
| Every tool refused on a queued Shaping (mcp-tools-shaping) | `packages/mcp/tests/tools/shaping-agent.test.ts:188` |
| Every tool refused on a closed Shaping (mcp-tools-shaping) | `packages/mcp/tests/tools/shaping-agent.test.ts:199` |
| Reply allowed during review (mcp-tools-shaping) | `packages/mcp/tests/tools/shaping-agent.test.ts:177` |
| Shaping session lists its tools in the app (mcp-tools-shaping) | `tests/web/composition/wire.test.ts:1961` (see S1) |
| Hand-back from another change (orchestrator) | `packages/orchestrator/tests/server/hand-back.test.ts:78` |
| Message id of an Input key (orchestrator) | `packages/orchestrator/tests/domain/attempt.test.ts:32` |
| Rendered texts carry the version (role-prompts) | `packages/prompts/tests/role/render-role-prompt.test.ts:57`, `packages/prompts/tests/phase/render-phase-entry.test.ts:43`, `packages/prompts/tests/task/render-task-packet.test.ts:41` |
| Working skill covers the Define gate (role-prompts) | `packages/prompts/tests/core-skills/core-skills.test.ts:160` |
| Approval of an incomplete spec (ui-request-frame) | `tests/web/requests/refusal.test.ts:16` |
| Draft of a gate changes (ui-request-frame) | `tests/web/requests/request-item-source.test.ts:136` |
| Progress of the main agent (ui-timelines) | `tests/journeys/timeline-change.journey.ts:206`, `.e2e/cache/d85a44219341eef80c8918478b1fc9496c8794b882cf5ab268f3582dc7115d82.json` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

**Drift warnings** (non-blocking): none for contracts. D13 does not name four files, see S3.

| Decision | Status | Evidence |
|---|---|---|
| D1 tools stored per role | Match | `packages/mcp/src/services/registry.ts:31`, `packages/mcp/src/services/registry.ts:63` |
| D2 one table per agent | Match | `packages/mcp/src/domain/change-tools.ts:51`, `tests/repo/change-authoring-parity.test.ts` |
| D3 authoring rule checked in the transaction | Match | `apps/web/src/lib/server/composition/change-agent/delta.ts:100`, `apps/web/src/lib/server/composition/change-agent/delta.ts:111`, `packages/changes/src/server/document.ts`, `packages/changes/src/server/phases.ts:40` |
| D4 document is its own row | Match | `packages/changes/src/store/migrations.ts:61`, `packages/changes/src/domain/document.ts` |
| D5 delta revision never falls | Match | `packages/durable-docs/src/services/write-delta.ts:99`, `packages/durable-docs/src/services/apply.ts:120` |
| D6 drafts resolved from source | Match | `apps/web/src/lib/server/composition/change-agent/draft-references.ts:76`, `apps/web/src/lib/server/composition/change-agent/draft-references.ts:115`, `apps/web/src/lib/server/composition/wire.ts:644` |
| D7 Define gate conditions | Match | `apps/web/src/lib/server/composition/change-agent/gate.ts:61`, `apps/web/src/lib/server/composition/change-agent/gate.ts:86`, `apps/web/src/lib/server/composition/define-gate-content.ts:37`, `packages/requests/src/server/insert.ts:32` |
| D8 recipient may reply | Match | `packages/requests/src/server/recipient.ts:18`, `packages/requests/src/server/commands.ts:103` |
| D9 user messages known by key | Match | `apps/web/src/lib/server/composition/change-agent/messages.ts:9`, `apps/web/src/lib/server/composition/change-agent/messages.ts:27`, `packages/orchestrator/src/server/hand-back.ts:54` |
| D10 scenario fields reused | Match | `packages/durable-docs/src/content/index.ts:16`, `packages/durable-docs/src/decode/decode.ts` |
| D11 status per subject | Match | `apps/web/src/lib/server/composition/change-agent/change-status.ts:111`, `apps/web/src/lib/server/composition/change-agent/open-requests.ts:13`, `packages/changes/src/server/phase-gate.ts:27` |
| D12 open gate hears draft edits | Match | `apps/web/src/lib/features/requests/domain/request-version.ts:7-8`, `apps/web/src/lib/server/composition/change-agent/delta.ts:121` |
| D13 where app code goes | Match, with extra files (S3) | `apps/web/src/lib/server/composition/change-agent/index.ts:11` |

| Contract or deviation | Status | Evidence |
|---|---|---|
| `ToolRegistry.get` | Matched | `packages/mcp/src/services/registry.ts:31` |
| `ChangeToolState` | Matched | `packages/mcp/src/domain/change-tools.ts:4` |
| `MAIN_AGENT_TOOLS`, `MainAgentTool` | Matched | `packages/mcp/src/domain/change-tools.ts:18` |
| `changeToolRefusal`, `allowedChangeTools` | Matched | `packages/mcp/src/domain/change-tools.ts:63`, `packages/mcp/src/domain/change-tools.ts:78` |
| `SHAPING_AGENT_TOOLS`, `shapingToolRefusal`, `allowedShapingTools` | Matched | `packages/mcp/src/domain/shaping-tools.ts:3`, `packages/mcp/src/domain/shaping-tools.ts:26`, `packages/mcp/src/domain/shaping-tools.ts:37` |
| `allowedSurveyTools` | Matched | `packages/mcp/src/tools/scout.ts:26` |
| `checkShapingState` | Matched | `packages/mcp/src/tools/shaping-state.ts:13` |
| `ChangeCaller` | Matched | `packages/mcp/src/change-ports.ts:11` |
| `ChangeStates` | Matched | `packages/mcp/src/change-ports.ts:14` |
| `DeltaOperationArg` | Matched | `packages/mcp/src/change-ports.ts:30` |
| `ChangeDrafts` | Matched | `packages/mcp/src/change-ports.ts:36-49` |
| `ChangeRequests` | Matched | `packages/mcp/src/change-ports.ts:63` |
| `GateArg`, `QuestionContent` | Matched | `packages/mcp/src/change-ports.ts:52`, `packages/mcp/src/change-ports.ts:60` |
| `ChangeMessages` | Matched | `packages/mcp/src/change-ports.ts:74` |
| `RequestReplies` | Matched | `packages/mcp/src/ports.ts:97`, `packages/mcp/src/shaping-ports.ts:121` |
| `createMainAgentTools`, `MainAgentPorts` | Matched | `packages/mcp/src/tools/main-agent.ts:10`, `packages/mcp/src/change-ports.ts:86` |
| `createInMemoryMainAgentPorts` | Matched | `packages/mcp/tests/testing/change-ports.ts:19-45` |
| `SubjectStatus` | Matched | `packages/mcp/src/ports.ts:34-94` |
| `writtenContentSchemas` | Matched | `packages/durable-docs/src/content/index.ts:16`, `packages/durable-docs/package.json:8` |
| `SpecDraft`, `DurableDocs.draft` | Matched | `packages/durable-docs/src/services/durable-docs.ts:39`, `packages/durable-docs/src/services/durable-docs.ts:47` |
| `DeltaWrite` (`change`) | Matched | `packages/durable-docs/src/services/durable-docs.ts:34`, `packages/durable-docs/src/services/checks.ts:63` |
| `DocsTx` | Matched | `packages/durable-docs/src/ports.ts:27-29` |
| `writeDeltaInUnit`, `hasDeltaInUnit` | Matched | `packages/durable-docs/src/services/in-unit.ts:53`, `packages/durable-docs/src/services/in-unit.ts:68` |
| Migration `202701100000_docs_delta_revisions` | Matched | `packages/durable-docs/src/store/schema.ts:114` |
| `RequestErrorCode` `gate-approved` | Matched | `packages/requests/src/domain/request.ts:110`, `packages/requests/src/server/insert.ts:32` |
| `RequestErrorCode` `gate-conditions-unmet` | Matched | `packages/requests/src/domain/request.ts:108`, `packages/requests/src/domain/answer.ts:76` |
| `DefineGateConditions`, `conditions` | Matched | `packages/requests/src/server/ports.ts:81`, `packages/requests/src/server/deps.ts:27`, `packages/requests/src/domain/answer.ts:33` |
| `defineGateContentRefusal` | Matched | `packages/changes/src/domain/define-gate.ts:20` |
| `GateState`, `gateState` | Matched | `packages/requests/src/domain/request.ts:155`, `packages/requests/src/server/queries.ts:34` |
| `gateApprovedInUnit` | Matched | `packages/requests/src/server/in-unit.ts:45` |
| `DISCUSSION_KEY_PREFIX` | Matched | `packages/requests/src/domain/decision.ts:22` |
| Discussion Input text | Matched | `packages/requests/src/domain/thread.ts:33` |
| `acknowledgeNext`, `oldestUnacknowledged` | Matched | `packages/inputs/src/server/input-queue.ts:53`, `packages/inputs/src/store/input-repository.ts:45` |
| `CHAT_KEY_PREFIX`, `chatMessageIdOf` | Matched | `packages/orchestrator/src/domain/attempt.ts:21`, `packages/orchestrator/src/domain/attempt.ts:27` |
| `OrchestratorService.handBack` | Matched | `packages/orchestrator/src/server/orchestrator-service.ts:46` |
| `ChangeDocument`, `ChangeDocumentFields` | Matched | `packages/changes/src/domain/change.ts:96-102` |
| `ChangeErrorCode` | Matched | `packages/changes/src/domain/change.ts:153` |
| `StepKind`, `change.step-recorded` | Matched | `packages/changes/src/domain/change.ts:86`, `packages/changes/src/domain/document.ts`, `packages/changes/src/domain/lifecycle.ts:119` |
| `ProgressMark` | Matched | `packages/changes/src/domain/change.ts:93`, `packages/mcp/src/change-ports.ts:70` |
| `decideAuthoring` | Matched | `packages/changes/src/domain/authoring.ts:12` |
| `checkAuthoringInUnit` | Matched | `packages/changes/src/server/in-unit.ts:88` |
| `defineGateRefusal` | Matched | `packages/changes/src/domain/define-gate.ts:38` |
| `BoundPorts` | Matched | `packages/changes/src/server/ports.ts:193-196`, `apps/web/src/lib/server/composition/change-units.ts:129-130` |
| `FakeChangeUnits` | Matched | `packages/changes/tests/fakes/ports.ts:320-330` |
| `SpecConcurrencyToken` | Matched | `apps/web/src/lib/server/composition/tokens.ts:154`, `apps/web/src/lib/server/composition/wire.ts:715`, `apps/web/src/lib/server/composition/change-agent/delta.ts` |
| `ChangesService` | Matched | `packages/changes/src/server/changes-service.ts:67-78` |
| `ChangeRepository` | Matched | `packages/changes/src/server/ports.ts:65-67` |
| Migration `202701100001_changes_document` | Matched | `packages/changes/src/store/migrations.ts:61` |
| Supporting exports | Matched | `packages/changes/src/index.ts:15-42`, `packages/mcp/src/index.ts:17-18`, `packages/mcp/tests/testing/change-ports.ts:15`, `packages/mcp/tests/testing/change-ports.ts:32` |
| `PROMPT_SET_VERSION` | Matched | `packages/prompts/src/version.ts:4` |
| `withDraftReferences` | Matched | `apps/web/src/lib/server/composition/change-agent/draft-references.ts:13`, `apps/web/src/lib/server/composition/change-agent/draft-references.ts:115`, `apps/web/src/lib/server/composition/wire.ts:644` |
| Deviation: `AppAdapters`/`UiAdapters.gateConditions` | Matched | `apps/web/src/lib/server/composition/wire.ts:323`, `apps/web/src/lib/server/composition/compose.ts:143`, `apps/web/src/lib/server/composition/wire-requests.ts:75`, `apps/web/src/lib/features/dev-fixture/server/handles.ts:240` |
| Deviation: `FakeChangeUnits` object, `statusReaderBySubject` per kind | Matched | `packages/changes/tests/fakes/ports.ts:324`, `apps/web/src/lib/server/composition/orchestrator-adapters.ts:196` |
| Deviation: `document-written` rows carry the phase | Matched | packages/changes/src/domain/document.ts (makeStep with phaseId, phaseKind, iteration) |
| Deviation: spec changes made during apply | Matched | `packages/mcp/src/tools/change-drafts.ts:40`, `apps/web/src/lib/server/composition/change-agent/change-status.ts:102`, `apps/web/src/lib/server/composition/change-agent/states.ts`, `tests/web/composition/change-agent/gate.test.ts:150` |

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean before and after the runs (`git status --short` printed nothing)

**Commit range**: `9dc8265e..1c7baf74` (implementation to `66869936`, then the apply receipt). `origin/main` (`70c8932f`) is contained.

---

## Issues

**CRITICAL**: none

**WARNING**
- **W1. A gate refused with `open-findings` does not name the findings to the agent.** "Gate request tool" says a refusal of the requests service answers with its code and reasons. `issueMessage` (`packages/mcp/src/tools/port-errors.ts:17`) reads `issues`, `missing` and `references`; the findings are in `details.findings` (`packages/requests/src/domain/findings.ts`). No agent tool can create a finding before #460, so it cannot happen in M1. Recommendation: name id and title of each open finding in the message, with a test.

**SUGGESTION**
- **S1.** `tests/web/composition/wire.test.ts:1961` checks how many tools are listed, not which. Assert that the seven Shaping tools are among them.
- **S2.** A started change whose pinned pack is not installed: `readChangeState` (`apps/web/src/lib/server/composition/change-agent/states.ts`) throws, so every main agent tool answers `error`, those that need no gate included; `get_status` answers `pack-not-installed`. The plan chose this as a defect to be logged. Say it in the spec, or read the gate only for tools that need it.
- **S3.** `design.md` D13 does not name `question.ts`, `open-requests.ts`, `role-actions.ts` and `composition/define-gate-content.ts`. Add them.
- **S4.** "Approved while the gate is requested" (`tests/web/composition/change-agent/gate.test.ts:98`) is refused by the check before the call; the tests at lines 107 and 131 cover the race. "One gate per phase iteration" leaves its last part to the test at `commands.test.ts:192`. "Unknown key is invalid" (`packages/mcp/tests/services/tool-calls.test.ts:195`) does not assert that the handler did not run.

---

## Not verified here

- A run with a real agent after the final fixes. `apply.md` records one from before them, with the user played by a script, without a browser and without a restart.
- The acceptance of milestone M1 as a whole: it also needs the Shaping before the change and the review screens of #456.
- That each test fails without its behaviour was judged by reading, not by breaking the code.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W1 cannot happen before #460; S1 to S4 are small
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue define-agent-tools` in this worktree to create the finalize artifact.
