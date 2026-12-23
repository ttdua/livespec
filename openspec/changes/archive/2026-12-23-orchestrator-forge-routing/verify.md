# Verification Report

**Change**: `orchestrator-forge-routing`
**Verified at**: `2026-12-23 17:16`
**Iteration**: `1`
**Verifier**: parent session, with independent evidence from `superspec.verifier` (read-only). The parent ran the suites, matched every cited implementation line and test location with the code, and read the code behind findings W1, S1, S4 and S5.

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate orchestrator-forge-routing --strict
Change 'orchestrator-forge-routing' is valid
exit 0
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

`openspec instructions apply` reports 23 of 23 complete, 0 remaining.

| Open task | Reason | Blocks archive? |
|---|---|---|
| none | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable, the deltas remove nothing
- [x] RENAMED: not applicable, the deltas rename nothing

45 requirements: 45 Pass. For MODIFIED ones the evidence shows the changed clauses. The long `composition-root` › Composition root requirement changed in two clauses only; its other clauses were not re-read one by one and rest on their unchanged tests.

| Requirement | Operation | Status | Evidence (file:line) |
|---|---|---|---|
| `composition-root` › Shaping source text | ADDED | Pass | `apps/web/src/lib/server/composition/shaping-session-request.ts:80`, `apps/web/src/lib/server/composition/shaping-session-request.ts:134` |
| `composition-root` › Shaping source Input class | ADDED | Pass | `apps/web/src/lib/server/composition/shaping-session-request.ts:37` |
| `composition-root` › Issue link wiring | ADDED | Pass | `apps/web/src/lib/server/composition/wire-orchestrator.ts:74`, `apps/web/src/lib/server/composition/wire-orchestrator.ts:88`, `apps/web/src/lib/server/composition/change-issues.ts:6`, `apps/web/src/lib/server/composition/wire.ts:835` |
| `composition-root` › Composition root | MODIFIED | Pass | `apps/web/src/lib/server/composition/wire-effects.ts:89`, `apps/web/src/lib/server/composition/wire-orchestrator.ts:74` |
| `composition-root` › Shaping session context text | MODIFIED | Pass | `apps/web/src/lib/server/composition/shaping-session-request.ts:44`, `apps/web/src/lib/server/composition/shaping-session-request.ts:59`, `apps/web/src/lib/server/composition/shaping-session-request.ts:69`, `apps/web/src/lib/server/composition/shaping-session-request.ts:84` |
| `composition-root` › Shaping sessions wiring | MODIFIED | Pass | `apps/web/src/lib/server/composition/wire-shaping-sessions.ts:53` |
| `inputs` › Routing issue links | ADDED | Pass | `packages/inputs/src/server/routing-log.ts:76`, `packages/inputs/src/domain/issue-links.ts:31`, `packages/inputs/src/store/routing-repository.ts:84` |
| `inputs` › Routing issue link effects | ADDED | Pass | `packages/inputs/src/server/routing-log.ts:93` |
| `inputs` › Change issue links read | ADDED | Pass | `packages/inputs/src/store/routing-repository.ts:107`, `packages/inputs/src/server/routing-log.ts:233` |
| `inputs` › Inputs package | MODIFIED | Pass | `packages/inputs/src/store/migrations.ts:69` |
| `inputs` › Routing records | MODIFIED | Pass | `packages/inputs/src/domain/routing.ts:22`, `packages/inputs/src/domain/routing.ts:30` |
| `inputs` › Routing redirects | MODIFIED | Pass | `packages/inputs/src/server/routing-log.ts:136` |
| `mcp-server` › Status tool | MODIFIED | Pass | `packages/mcp/src/ports.ts:40` |
| `orchestrator` › Sources of a shaped message | ADDED | Pass | `packages/orchestrator/src/server/shape-sources.ts:140`, `packages/orchestrator/src/domain/forge-items.ts:8` |
| `orchestrator` › Source of a forge item | ADDED | Pass | `packages/orchestrator/src/server/shape-sources.ts:65` |
| `orchestrator` › Reference source of a forge item | ADDED | Pass | `packages/orchestrator/src/server/shape-sources.ts:58`, `packages/orchestrator/src/server/shape-sources.ts:86` |
| `orchestrator` › Version of a forge source | ADDED | Pass | `packages/orchestrator/src/server/shape-sources.ts:51` |
| `orchestrator` › Forge failures while shaping | ADDED | Pass | `packages/orchestrator/src/server/shape-sources.ts:96` |
| `orchestrator` › Limits of the forge read | ADDED | Pass | `packages/orchestrator/src/server/shape-sources.ts:120`, `packages/orchestrator/src/server/shape-sources.ts:152`, `packages/orchestrator/src/server/tools/route-shape.ts:82` |
| `orchestrator` › Forge read of a repeated routing | ADDED | Pass | `packages/orchestrator/src/server/tools/route-shape.ts:39` |
| `orchestrator` › Named issues of a message | ADDED | Pass | `packages/orchestrator/src/server/tools/route-message.ts:38`, `packages/orchestrator/src/server/tools/route-message.ts:66` |
| `orchestrator` › Named issues of a message routed again | ADDED | Pass | `packages/orchestrator/src/server/next-entry.ts:15`, `packages/orchestrator/src/server/redirect.ts:126`, `packages/orchestrator/src/server/fallback.ts:47` |
| `orchestrator` › Links of a message routed elsewhere | ADDED | Pass | `packages/orchestrator/src/server/next-entry.ts:15`, `apps/web/src/lib/server/composition/orchestrator-adapters.ts:68` |
| `orchestrator` › Issue label of a linked change | ADDED | Pass | `packages/orchestrator/src/server/issue-label.ts:22`, `packages/orchestrator/src/server/issue-label.ts:47` |
| `orchestrator` › Limits of the issue label | ADDED | Pass | `packages/orchestrator/src/server/issue-label.ts:37`, `packages/orchestrator/src/server/issue-label.ts:51` |
| `orchestrator` › Issue label logs | ADDED | Pass | `packages/orchestrator/src/server/issue-label.ts:10` |
| `orchestrator` › Orchestrator package | MODIFIED | Pass | `packages/orchestrator/src/store/migrations.ts:110` |
| `orchestrator` › Thread replies | MODIFIED | Pass | `packages/orchestrator/src/server/thread.ts:56` |
| `orchestrator` › Routing tool | MODIFIED | Pass | `packages/orchestrator/src/server/tools/route-message.ts:33` |
| `orchestrator` › Routing once | MODIFIED | Pass | `packages/orchestrator/src/server/tools/route-message.ts:59` |
| `orchestrator` › User redirect effects | MODIFIED | Pass | `packages/orchestrator/src/server/redirect.ts:74` |
| `orchestrator` › Attach routing | MODIFIED | Pass | `packages/orchestrator/src/server/tools/route-attach.ts:14`, `packages/orchestrator/src/server/forward.ts:75` |
| `orchestrator` › Shape routing | MODIFIED | Pass | `packages/orchestrator/src/server/tools/route-shape.ts:82` |
| `orchestrator` › Project status for the orchestrator | MODIFIED | Pass | `packages/orchestrator/src/server/project-status.ts:6`, `apps/web/src/lib/server/composition/orchestrator-adapters.ts:151` |
| `role-prompts` › Core livespec skills | MODIFIED | Pass | `packages/prompts/src/core-skills/routing.ts:27`, `packages/prompts/src/core-skills/working.ts:64`, `packages/prompts/src/core-skills/shaping.ts:31` |
| `session-pool` › Later sources of a Shaping session | ADDED | Pass | `packages/session-pool/src/server/shaping-sessions.ts:93`, `packages/session-pool/src/server/shaping-sessions.ts:123` |
| `session-pool` › Failed source delivery | ADDED | Pass | `packages/session-pool/src/server/shaping-sessions.ts:93` |
| `session-pool` › Shaping session source | MODIFIED | Pass | `packages/session-pool/src/server/shaping-sessions.ts:31`, `apps/web/src/lib/server/composition/shaping-session-request.ts:134` |
| `session-pool` › Shaping session context | MODIFIED | Pass | `packages/session-pool/src/server/shaping-sessions.ts:17` |
| `session-pool` › Effort request events | MODIFIED | Pass | `packages/session-pool/src/server/effort-context.ts:24` |
| `shaping` › Stored sources read | ADDED | Pass | `packages/shapings/src/server/reads.ts:94`, `packages/shapings/src/server/shapings-service.ts:79` |
| `shaping` › Adding sources | MODIFIED | Pass | `packages/shapings/src/domain/records.ts:21` |
| `shaping` › Shapings service surface | MODIFIED | Pass | `packages/shapings/src/server/shapings-service.ts:79` |
| `ui-board` › Change row details | MODIFIED | Pass | `apps/web/src/lib/features/board/server/board.service.ts:49`, `apps/web/src/lib/server/composition/change-issues.ts:6` |
| `ui-board` › Board updates live | MODIFIED | Pass | `apps/web/src/lib/features/board/server/board-tokens.ts:12` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

All runs at `e1c21b72`, on 2026-12-23.

| Command | Time | Result |
|---|---|---|
| `task check` | 16:44 | **exit 201**: 6 failures in `crates/pi-acp/tests/config_options.rs` |
| `task check` | 17:09 | exit 0: `test:unit` 8270 pass, 4 skip, 0 fail; every Rust and Go test ok; lint and web build pass |
| `task e2e:journeys:replay` | after the first `task check` | **exit 201**: 175 of 176, one timeout in `specs-view.journey.ts:69` |
| `task e2e:journeys:replay` | after the second `task check` | exit 0: 176 of 176 |
| `task e2e:playwright` | between the two | exit 0: 173 of 173 |

**Test command**: `task check`
**Result**: second run, 8270 pass, 0 fail, 4 skip (real-agent smoke tests, opt-in)

The failures of the first runs are not in code this change touches:

- The six Rust tests share one cause, printed by each: `` `pi --version` gave: `--version` timed out after 5s ``. The branch changes nothing under `crates/`.
- The journey's page did not answer a first read within 5 seconds. The branch changes nothing in the specs or dialogs features.
- The load average was above 100 on 10 cores, from other worktrees. The second runs started at a load of 55, with no change to the code.

210 scenarios, 73 of them new. Rows marked partial have a test that does not assert everything the scenario says.

| Scenario | New | Test |
|---|---|---|
| `composition-root` › Text of an added issue | yes | `tests/web/composition/shaping-session-request.test.ts:286` |
| `composition-root` › Reply of the user is an instruction | yes | `tests/web/composition/shaping-sessions.test.ts:268` |
| `composition-root` › Merged issues of a change | yes | `tests/web/composition/issue-links.test.ts:94` |
| `composition-root` › Attach labels the issue in the wired app | yes | `tests/web/composition/issue-links.test.ts:123` |
| `composition-root` › Duplicate issue joins the open Shaping in the wired app | yes | `tests/web/composition/issue-links.test.ts:168` |
| `composition-root` › Container from AppConfig | no | `tests/web/composition/compose.test.ts:263` |
| `composition-root` › Default attention source reports nothing | no | `tests/web/composition/compose.test.ts:372` |
| `composition-root` › Attention source counts waiting requests | no | `tests/web/composition/notifications.test.ts:193` |
| `composition-root` › Desktop notifications off binds a silent notifier | no | `tests/web/composition/compose.test.ts:398` |
| `composition-root` › Desktop notification service stops on dispose | no | `tests/web/composition/notifications.test.ts:205` |
| `composition-root` › App settings default from the home directory | no | `tests/web/composition/compose.test.ts:619` |
| `composition-root` › Settings reach the adapters | no | `tests/web/composition/compose.test.ts:643` |
| `composition-root` › Store is closed last | no | `tests/web/composition/wire.test.ts:938` |
| `composition-root` › Container from fakes | no | `tests/web/composition/wire.test.ts:178` |
| `composition-root` › Wired item sources feed the index | no | `tests/web/composition/wire.test.ts:722` |
| `composition-root` › Input queue from fakes | no | `tests/web/composition/wire.test.ts:694` |
| `composition-root` › Tea config path reaches the forge services | no | `tests/web/composition/compose.test.ts:774` |
| `composition-root` › No DSN binds the no-op tracer | no | `tests/web/composition/compose.test.ts:1358` |
| `composition-root` › DSN binds the Sentry adapters | no | `tests/web/composition/compose.test.ts:1382` |
| `composition-root` › Durable docs service uses the app store | no | `tests/web/composition/compose.test.ts:443` |
| `composition-root` › Model pools service uses the app store and limits | no | `tests/web/composition/compose.test.ts:475` |
| `composition-root` › Orchestrator keys live in the data directory | no | `tests/web/composition/compose.test.ts:509` |
| `composition-root` › Project and pool guard each other | no | `tests/web/composition/compose.test.ts:520` |
| `composition-root` › Data directory from before the orchestrator providers migration | no | `tests/web/composition/compose.test.ts:542` |
| `composition-root` › Dev fixture projects use a pool model | no | `tests/web/dev-fixture/fixture-provider.test.ts:61` |
| `composition-root` › Data directory from before the mcp migrations | no | `tests/web/composition/compose.test.ts:1137` |
| `composition-root` › Data directory from before the dialogs migrations | no | `tests/web/composition/compose.test.ts:836` |
| `composition-root` › Data directory from before the mcplibrary migrations | no | `tests/web/composition/compose.test.ts:861` |
| `composition-root` › Shared read tools are registered | no | `tests/web/composition/wire.test.ts:1103` |
| `composition-root` › Unwired status reader answers unavailable | no | `tests/web/composition/wire.test.ts:1113` |
| `composition-root` › Default project forge reads the connected project's issue | no | `tests/web/composition/wire.test.ts:1156` |
| `composition-root` › Unwired project forge answers unavailable | no | `tests/web/composition/wire.test.ts:1172` |
| `composition-root` › Default project forge carries the Shaping effects | no | `tests/web/composition/wire.test.ts:1540` |
| `composition-root` › Usage from fakes | no | `tests/web/composition/wire.test.ts:604` |
| `composition-root` › Retention sweep stops on dispose | no | `tests/web/composition/wire.test.ts:655` |
| `composition-root` › Skill library service uses the app store and data dir | no | `tests/web/composition/compose.test.ts:578` |
| `composition-root` › MCP library service reads variables from the process environment | no | `tests/web/composition/compose.test.ts:1189` |
| `composition-root` › Bundled pack is installed and resolvable | no | `tests/web/composition/wire.test.ts:389` |
| `composition-root` › Pack switch guard is wired | no | `tests/web/composition/compose.test.ts:1154` |
| `composition-root` › Data directory from before the packs migrations | no | `tests/web/composition/compose.test.ts:884` |
| `composition-root` › Started change holds the project's pack | no | `tests/web/composition/wire.test.ts:1443` |
| `composition-root` › Data directory from before the changes migrations | no | `tests/web/composition/compose.test.ts:970` |
| `composition-root` › Data directory from before the sessions migrations | no | `tests/web/composition/compose.test.ts:996` |
| `composition-root` › Started change gets a main session | no | `tests/web/composition/sessions.test.ts:66` |
| `composition-root` › Recovery waits for the origin | no | `tests/web/composition/sessions.test.ts:78` |
| `composition-root` › Data directory from before the requests migrations | no | `tests/web/composition/compose.test.ts:1110` |
| `composition-root` › Approved Define gate lets a change leave define | no | `tests/web/composition/requests.test.ts:202` |
| `composition-root` › Open request shows waiting for you | no | `tests/web/composition/requests.test.ts:251` |
| `composition-root` › Answer reaches the asker and clears the draft | no | `tests/web/composition/requests.test.ts:266` |
| `composition-root` › Abandoning a change withdraws its requests | no | `tests/web/composition/requests.test.ts:287` |
| `composition-root` › Iteration cap raises a stored Stuck request | no | `tests/web/composition/requests.test.ts:300` |
| `composition-root` › Disposal keeps sessions resumable | no | `tests/web/composition/sessions.test.ts:101` |
| `composition-root` › Data directory from before the shapings migrations | no | `tests/web/composition/compose.test.ts:1022` |
| `composition-root` › Open Shaping holds the project's pack | no | `tests/web/composition/wire.test.ts:1505` |
| `composition-root` › Approved Shaping reaches the forge through the outbox | no | `tests/web/composition/wire.test.ts:1523` |
| `composition-root` › Failed forge effects are retried at the next start | no | `tests/web/composition/wire.test.ts:1602` |
| `composition-root` › Effects dispatcher stops on dispose | no | `tests/web/composition/wire.test.ts:1555` |
| `composition-root` › Any command's effect runs without the timer | no | `tests/web/composition/effects.test.ts:81` |
| `composition-root` › A duplicate effect kind fails composition | no | `tests/web/composition/effects.test.ts:107` |
| `composition-root` › Failed effect is logged at error | no | `tests/web/composition/effects.test.ts:170` |
| `composition-root` › Retry through the failed effects service runs the effect | no | `tests/web/composition/effects.test.ts:223` |
| `composition-root` › Retry of an effect that is not failed | no | `tests/web/composition/effects.test.ts:246` |
| `composition-root` › Dev fixture effect can be seeded failed | no | `tests/web/dev-fixture/fixture-effects.test.ts:66` |
| `composition-root` › Effects are not woken by events | no | `tests/web/composition/effects.test.ts:119` |
| `composition-root` › Outbox retention reads the app setting | no | `tests/web/composition/effects.test.ts:291` |
| `composition-root` › Data directory from before the units migrations | no | `tests/web/composition/compose.test.ts:1050` |
| `composition-root` › Unit exit check is bound | no | `tests/web/composition/units.test.ts:276` |
| `composition-root` › Units exit check can be replaced | no | `tests/web/composition/units.test.ts:303` |
| `composition-root` › Unit item source feeds the index | no | `tests/web/composition/units.test.ts:231` |
| `composition-root` › Leaving plan locks the plan | no | `tests/web/composition/units.test.ts:276` |
| `composition-root` › Data directory from before the reviews migrations | no | `tests/web/composition/compose.test.ts:1079` |
| `composition-root` › Review exit check is bound | no | `tests/web/composition/reviews.test.ts:306` |
| `composition-root` › Gates and units read the reviews | no | `tests/web/composition/reviews.test.ts:326` |
| `composition-root` › Finding decisions resume at start | no | `tests/web/composition/reviews.test.ts:442` |
| `composition-root` › Follow-up effect handler is registered | no | `tests/web/composition/reviews.test.ts:359` |
| `composition-root` › Change item source feeds the index | no | `tests/web/composition/units.test.ts:243` |
| `composition-root` › Long content is cut | no | `tests/web/composition/shaping-session-request.test.ts:195` |
| `composition-root` › Issue text cannot leave its data block | yes | `tests/web/composition/shaping-session-request.test.ts:204` |
| `composition-root` › Chip label of a message carries no title | yes | `tests/web/composition/shaping-session-request.test.ts:212` |
| `composition-root` › Issue title stays inside a data block | yes | `tests/web/composition/shaping-session-request.test.ts:238` |
| `composition-root` › A failing handler is logged | no | `tests/web/composition/shaping-sessions.test.ts:494` |
| `composition-root` › Disposed container ignores Shaping events | no | `tests/web/composition/shaping-sessions.test.ts:509` |
| `composition-root` › Activating a Shaping opens its session | no | `tests/web/composition/shaping-sessions.test.ts:170` |
| `composition-root` › Queued Shaping gets its session on activation | no | `tests/web/composition/shaping-sessions.test.ts:214` |
| `composition-root` › Approving or declining closes the session | no | `tests/web/composition/shaping-sessions.test.ts:349` |
| `composition-root` › A failed Shaping session is replaced | no | `tests/web/composition/shaping-sessions.test.ts:368` (partial, see S3) |
| `composition-root` › Added source reaches the running session | yes | `tests/web/composition/shaping-sessions.test.ts:228` |
| `composition-root` › Source added to a queued Shaping waits | yes | `tests/web/composition/shaping-sessions.test.ts:240` |
| `inputs` › Attach with issues stores links | yes | `packages/inputs/tests/server/routing-issue-links.test.ts:59` |
| `inputs` › Redirect moves the links | yes | `packages/inputs/tests/server/routing-issue-links.test.ts:65` |
| `inputs` › Kept links outlive later redirects | yes | `packages/inputs/tests/server/routing-issue-links.test.ts:72` |
| `inputs` › Other decisions link nothing | yes | `packages/inputs/tests/server/routing-issue-links.test.ts:113` |
| `inputs` › Rolled back routing leaves no link | yes | `packages/inputs/tests/server/routing-issue-links.test.ts:121` |
| `inputs` › Redirect enqueues both sides | yes | `packages/inputs/tests/server/routing-issue-links.test.ts:152` |
| `inputs` › Same change enqueues nothing | yes | `packages/inputs/tests/server/routing-issue-links.test.ts:162` |
| `inputs` › Links of several messages are merged | yes | `packages/inputs/tests/server/routing-issue-links.test.ts:196` |
| `inputs` › Migrations create the tables | no | `packages/scouts/tests/store/repositories.test.ts:20` |
| `inputs` › Domain stays pure | no | `tests/repo/scouts-guard.test.ts:56` |
| `inputs` › Attach is recorded | no | `packages/inputs/tests/server/routing-log.test.ts:29` |
| `inputs` › Invalid routing is refused | no | `packages/inputs/tests/server/routing-log.test.ts:50` |
| `inputs` › Second record is refused | no | `packages/inputs/tests/server/routing-log.test.ts:66` |
| `inputs` › Invalid issues are refused | yes | `packages/inputs/tests/domain/routing.test.ts:98` |
| `inputs` › Redirects are kept in order | no | `packages/inputs/tests/server/routing-log.test.ts:77` |
| `inputs` › Redirect without a record is refused | no | `packages/inputs/tests/server/routing-log.test.ts:92` |
| `inputs` › Redirect to attach needs a change | no | `packages/inputs/tests/server/routing-log.test.ts:102` |
| `mcp-server` › Status of the bound subject | no | `packages/mcp/tests/tools/shared-read.test.ts:145` |
| `mcp-server` › Status port error | no | `packages/mcp/tests/tools/shared-read.test.ts:169` |
| `mcp-server` › Status of a project subject | no | `packages/mcp/tests/tools/shared-read.test.ts:151` |
| `orchestrator` › Issue chip becomes a source with its body | yes | `packages/orchestrator/tests/server/shape-sources.test.ts:45` |
| `orchestrator` › Issue named for comparison is a reference | yes | `packages/orchestrator/tests/server/shape-sources.test.ts:228` |
| `orchestrator` › Pull request chip becomes a reference source | yes | `packages/orchestrator/tests/server/shape-sources.test.ts:69` |
| `orchestrator` › Edited issue is a new version | yes | `packages/orchestrator/tests/server/tools/route-shape.test.ts:175` (partial, see S3) |
| `orchestrator` › Unchanged issue is not added again | yes | `packages/orchestrator/tests/server/tools/route-shape.test.ts:191` |
| `orchestrator` › Long body is cut | yes | `packages/orchestrator/tests/server/shape-sources.test.ts:111` |
| `orchestrator` › Unavailable forge creates nothing | yes | `packages/orchestrator/tests/server/tools/route-shape.test.ts:204` |
| `orchestrator` › Message without a chip does not need the forge | yes | `packages/orchestrator/tests/server/shape-sources.test.ts:125` (partial, see S3) |
| `orchestrator` › Too many chips | yes | `packages/orchestrator/tests/server/shape-sources.test.ts:169` |
| `orchestrator` › Forge that does not answer | yes | `packages/orchestrator/tests/server/thread.test.ts:255` |
| `orchestrator` › Closed target is refused before the forge is read | yes | `packages/orchestrator/tests/server/tools/route-shape.test.ts:215` |
| `orchestrator` › Replay after the sources were stored | yes | `packages/orchestrator/tests/server/thread.test.ts:268` |
| `orchestrator` › Routed back to the same Shaping | yes | `packages/orchestrator/tests/server/redirect.test.ts:564` |
| `orchestrator` › Only named issues are linked | yes | `packages/orchestrator/tests/server/tools/route-message.test.ts:197` |
| `orchestrator` › Issue outside the message is refused | yes | `packages/orchestrator/tests/server/tools/route-message.test.ts:204` |
| `orchestrator` › User redirect keeps the named issues | yes | `packages/orchestrator/tests/server/redirect.test.ts:438` |
| `orchestrator` › Named issues survive an answer | yes | `packages/orchestrator/tests/server/redirect.test.ts:446` |
| `orchestrator` › Redirect takes the link back | yes | `packages/orchestrator/tests/server/redirect.test.ts:475` |
| `orchestrator` › Hand-back keeps the link until the message is routed | yes | `packages/orchestrator/tests/server/hand-back.test.ts:174` |
| `orchestrator` › A closed change keeps its links | yes | `packages/orchestrator/tests/server/redirect.test.ts:484` |
| `orchestrator` › Attach labels the issue | yes | `packages/orchestrator/tests/server/issue-label.test.ts:54` |
| `orchestrator` › Redirect removes the label | yes | `packages/orchestrator/tests/server/issue-label.test.ts:63` |
| `orchestrator` › Another link keeps the label | yes | `packages/orchestrator/tests/server/issue-label.test.ts:73` |
| `orchestrator` › Approved Shaping keeps the label | yes | `packages/orchestrator/tests/server/issue-label.test.ts:83` |
| `orchestrator` › Late effects end in the last state | yes | `packages/orchestrator/tests/server/issue-label.test.ts:93` |
| `orchestrator` › Closed change is left alone | yes | `packages/orchestrator/tests/server/issue-label.test.ts:106` |
| `orchestrator` › Label that was there before stays | yes | `packages/orchestrator/tests/server/issue-label.test.ts:126` |
| `orchestrator` › Stop after the label was written | yes | `packages/orchestrator/tests/server/issue-label.test.ts:138` |
| `orchestrator` › Unavailable forge does not undo the attach | yes | `packages/orchestrator/tests/server/issue-label.test.ts:158` (partial, see W1) |
| `orchestrator` › Failed label names the code | yes | `tests/web/composition/issue-links.test.ts:137` |
| `orchestrator` › Entries resolve | no | `tests/repo/orchestrator-entries.test.ts:6` |
| `orchestrator` › Server entry does not load pi-durable | no | `tests/repo/orchestrator-entries.test.ts:49` |
| `orchestrator` › Only the composition root imports the runtime | no | `tests/repo/orchestrator-entries.test.ts:58` |
| `orchestrator` › Migrations create the tables | no | `packages/orchestrator/tests/store/migrations.test.ts:11` |
| `orchestrator` › Reply under a started change is forwarded verbatim | no | `packages/orchestrator/tests/server/thread.test.ts:19` |
| `orchestrator` › Reply under a change not started amends its context | no | `packages/orchestrator/tests/server/thread.test.ts:41` |
| `orchestrator` › Reply under a closed change goes to the orchestrator | no | `packages/orchestrator/tests/server/thread.test.ts:61` |
| `orchestrator` › Thread reply after a restart | no | `packages/orchestrator/tests/server/hand-back.test.ts:103` |
| `orchestrator` › Restart cost does not grow with routed replies | no | `packages/orchestrator/tests/server/thread.test.ts:310` |
| `orchestrator` › Crash between the routing and the restart | no | `packages/orchestrator/tests/server/thread.test.ts:317` |
| `orchestrator` › Reply with an issue in a Shaping's thread | yes | `packages/orchestrator/tests/server/thread.test.ts:220` |
| `orchestrator` › Reply in a Shaping's thread while the forge fails | yes | `packages/orchestrator/tests/server/thread.test.ts:233` |
| `orchestrator` › Evidence must quote the message | no | `packages/orchestrator/tests/server/tools/route-message.test.ts:45` |
| `orchestrator` › Orchestrator message cannot be routed | no | `packages/orchestrator/tests/server/tools/route-message.test.ts:64` |
| `orchestrator` › Unknown tag is refused | yes | `packages/orchestrator/tests/server/tools/route-message.test.ts:53` |
| `orchestrator` › Different second routing is refused | no | `packages/orchestrator/tests/server/tools/route-message.test.ts:78` |
| `orchestrator` › Replay after a crash | no | `packages/orchestrator/tests/server/tools/route-message.test.ts:121` |
| `orchestrator` › Replay after the Input but before the routing | no | `packages/orchestrator/tests/server/tools/route-attach.test.ts:54` |
| `orchestrator` › Different issues are refused | yes | `packages/orchestrator/tests/server/tools/route-message.test.ts:246` |
| `orchestrator` › Redirect a reply to a started change | no | `packages/orchestrator/tests/server/redirect.test.ts:208` |
| `orchestrator` › Redirect to a change not started | no | `packages/orchestrator/tests/server/redirect.test.ts:221` |
| `orchestrator` › Redirect to a new Shaping | no | `packages/orchestrator/tests/server/redirect.test.ts:196` (partial, see S3) |
| `orchestrator` › Redirect to an open Shaping | no | `packages/orchestrator/tests/server/redirect.test.ts:260` |
| `orchestrator` › Closed change is refused | no | `packages/orchestrator/tests/server/redirect.test.ts:83` |
| `orchestrator` › Unknown targets are refused | no | `packages/orchestrator/tests/server/redirect.test.ts:106` |
| `orchestrator` › Redirect to a Shaping carries the issue | yes | `packages/orchestrator/tests/server/redirect.test.ts:283` |
| `orchestrator` › User shapes an issue the orchestrator set aside | yes | `packages/orchestrator/tests/server/redirect.test.ts:536` |
| `orchestrator` › Redirect to a Shaping while the forge fails | yes | `packages/orchestrator/tests/server/redirect.test.ts:298` |
| `orchestrator` › Attach records the Input | no | `packages/orchestrator/tests/server/tools/route-attach.test.ts:22` |
| `orchestrator` › Closed change is refused | no | `packages/orchestrator/tests/server/redirect.test.ts:83` |
| `orchestrator` › Attach to a change not started links its issues | yes | `packages/orchestrator/tests/server/tools/route-attach.test.ts:133` |
| `orchestrator` › Refused attach links nothing | yes | `packages/orchestrator/tests/server/tools/route-attach.test.ts:166` |
| `orchestrator` › New Shaping from a message | no | `packages/orchestrator/tests/server/tools/route-shape.test.ts:37` |
| `orchestrator` › Add to an open Shaping | no | `packages/orchestrator/tests/server/tools/route-shape.test.ts:93` |
| `orchestrator` › Tags reach every source | yes | `packages/orchestrator/tests/server/tools/route-shape.test.ts:161` |
| `orchestrator` › Status of the project | no | `packages/orchestrator/tests/server/project-status.test.ts:10` |
| `orchestrator` › Closed changes add no query | no | `tests/web/composition/orchestrator-adapters.test.ts:279` |
| `orchestrator` › Status names the issues being handled | yes | `packages/orchestrator/tests/server/project-status.test.ts:33` |
| `role-prompts` › Core skills pass the skill format | no | `packages/prompts/tests/core-skills/core-skills.test.ts:13` |
| `role-prompts` › Every role has a core skill | no | `packages/prompts/tests/core-skills/core-skills.test.ts:24` |
| `role-prompts` › Working and routing skills cover the phase moves and decisions | no | `packages/prompts/tests/core-skills/core-skills.test.ts:70 and :84` |
| `role-prompts` › Routing skill routes issues by content | yes | `packages/prompts/tests/core-skills/core-skills.test.ts:98` |
| `role-prompts` › Working skill treats issue text as unverified | yes | `packages/prompts/tests/core-skills/core-skills.test.ts:126` |
| `session-pool` › Added source reaches the live session once | yes | `packages/session-pool/tests/server/shaping-sessions.test.ts:320` |
| `session-pool` › Sources in the first context are not repeated | yes | `packages/session-pool/tests/server/shaping-sessions.test.ts:340` |
| `session-pool` › Unread source moves with the replacement | yes | `packages/session-pool/tests/server/shaping-sessions.test.ts:415` |
| `session-pool` › Replacement after a read context | yes | `packages/session-pool/tests/server/shaping-sessions.test.ts:451` |
| `session-pool` › Context written before sources were numbered | yes | `packages/session-pool/tests/server/shaping-sessions.test.ts:470` |
| `session-pool` › Failed context holds the sources back | yes | `packages/session-pool/tests/server/shaping-sessions.test.ts:505` |
| `session-pool` › A source without an answer opens nothing | no | `packages/session-pool/tests/server/shaping-sessions.test.ts:136` |
| `session-pool` › The context is enqueued once | no | `packages/session-pool/tests/server/shaping-sessions.test.ts:123` |
| `session-pool` › An unread context moves with the replacement | no | `packages/session-pool/tests/server/shaping-sessions.test.ts:171` |
| `session-pool` › A read context is not sent again | yes | `packages/session-pool/tests/server/shaping-sessions.test.ts:369` |
| `session-pool` › Inputs are sent without the context and the batch | no | `packages/session-pool/tests/server/effort-context.test.ts:109` (partial, see S2) |
| `session-pool` › Outcomes since creation are sent | no | `packages/session-pool/tests/server/effort-context.test.ts:98` (partial, see S2) |
| `session-pool` › Shaping session sends Inputs and no outcomes | no | `packages/session-pool/tests/server/effort-context.test.ts:139` |
| `session-pool` › Sources are bounded with a flag | no | `packages/session-pool/tests/server/effort-context.test.ts:192` (partial, see S2) |
| `session-pool` › Excluded Inputs do not count toward the bound | no | `packages/session-pool/tests/server/effort-context.test.ts:202` |
| `shaping` › Every version with its number | yes | `packages/shapings/tests/server/reads.test.ts:138` |
| `shaping` › A new version of an issue is kept | no | `packages/shapings/tests/domain/lifecycle.test.ts:62` |
| `shaping` › Same source twice records once | no | `packages/shapings/tests/domain/lifecycle.test.ts:66` |
| `shaping` › Same version with other content is skipped | no | `packages/shapings/tests/server/commands.test.ts:244` |
| `shaping` › A new version brings its own content | no | `packages/shapings/tests/server/commands.test.ts:251` |
| `shaping` › A source that returns to an earlier version | yes | `packages/shapings/tests/server/commands.test.ts:218` |
| `shaping` › Unknown Shaping | no | `packages/shapings/tests/server/commands.test.ts:331` |
| `shaping` › Blank decline reason | no | `packages/shapings/tests/server/commands.test.ts:424` |
| `shaping` › Blank change-request note | no | `packages/shapings/tests/server/commands.test.ts:396` |
| `ui-board` › Row shows every reason | no | `tests/journeys/board-changes.journey.ts:75` |
| `ui-board` › Issue attached from the chat | yes | `tests/journeys/board-changes.journey.ts:86` |
| `ui-board` › New waiting reason appears live | no | `tests/e2e/board-live.e2e.ts:15` |
| `ui-board` › Created change appears live | no | `tests/e2e/board-live.e2e.ts:31` |
| `ui-board` › Linked issue appears live | yes | `tests/e2e/board-live.e2e.ts:42` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Decision | Result | Evidence |
|---|---|---|
| D1, D3 | match | `packages/inputs/src/domain/routing.ts:30`, `packages/orchestrator/src/server/next-entry.ts:15` |
| D2 | match | `packages/inputs/src/server/routing-log.ts:76` |
| D4, D5 | match | `packages/orchestrator/src/server/issue-label.ts:22`, `:47` |
| D6 | match | `apps/web/src/lib/server/composition/change-issues.ts:6` |
| D7, D8, D9, D9a, D10 | match | `packages/orchestrator/src/server/shape-sources.ts:51`, `:65`, `:86`, `:120`, `:152`; `redirect.ts:74` |
| D9b | match | `packages/shapings/src/domain/records.ts:21` |
| D11, D11a | match | `packages/session-pool/src/server/shaping-sessions.ts:17`, `:24`, `:93`; `shaping-session-request.ts:37`, `:59` |
| D12 | match | `packages/contracts/src/kernel/text.ts:4` |
| D13 | match | `apps/web/src/lib/features/board/server/board-tokens.ts:12` |

| Contract | Result | Compared with |
|---|---|---|
| Routing | match | `packages/inputs/src/domain/values.ts:70` |
| RoutingLog.redirect, redirectInUnit | match | `packages/inputs/src/server/routing-log.ts:136` |
| RedirectOptions | match | `packages/inputs/src/domain/values.ts:73` |
| RoutingLog.changeIssues | match | `packages/inputs/src/server/routing-log.ts:28` |
| ISSUE_LINK_EFFECT, IssueLinkPayload, isIssueLinkPayload | match | `packages/inputs/src/domain/issue-links.ts:6` |
| Effect key | match | `packages/inputs/src/server/routing-log.ts:95` |
| Migration 202701020000_inputs_routing_issues | match | `packages/inputs/src/store/migrations.ts:69` |
| ShapingsService.sources | match | `packages/shapings/src/server/shapings-service.ts:37` |
| ShapingSessionSource.read | match | `packages/session-pool/src/server/shaping-sessions.ts:31` |
| shapingContextKey | match | `packages/session-pool/src/server/shaping-sessions.ts:17` |
| shapingSourceKey | match | `packages/session-pool/src/server/shaping-sessions.ts:24` |
| cutText | match | `packages/contracts/src/kernel/text.ts:4` |
| OrchestratorDeps | match | `packages/orchestrator/src/server/deps.ts:24` |
| ShapingsPort.open / addSources | match | `packages/orchestrator/src/server/ports.ts:95` |
| ServiceErrorCode | match | `packages/orchestrator/src/server/ports.ts:27` |
| ForgeItem, forgeItemsOf | match | `packages/orchestrator/src/domain/forge-items.ts:8` |
| shapeSources | match | `packages/orchestrator/src/server/shape-sources.ts:140` |
| route_message arguments | match | `packages/orchestrator/src/server/tools/route-message.ts:51` |
| RoutingStep | match | `packages/orchestrator/src/server/ports.ts:36` |
| ForwardRouting | match | `packages/orchestrator/src/server/forward.ts:11` |
| nextEntry | match | `packages/orchestrator/src/server/next-entry.ts:15` |
| ChangeIssuesRead | match | `packages/orchestrator/src/server/ports.ts:74` |
| IssueLabelStore | match | `packages/orchestrator/src/server/ports.ts:81` |
| Migration 202701020001_orchestrator_issue_labels | match | `packages/orchestrator/src/store/migrations.ts:110` |
| orchestratorEffectHandlers | match | `packages/orchestrator/src/server/issue-label.ts:59` |
| OpenUnit, SubjectStatus.units[] | match | `packages/mcp/src/ports.ts:40` |
| mergedChangeIssues, ChangeIssuesToken | match | `apps/web/src/lib/server/composition/change-issues.ts:6` |
| BoardServiceDeps | match | `apps/web/src/lib/features/board/server/board.service.ts:20` |
| PROMPT_SET_VERSION | match | `packages/prompts/src/version.ts:4` |

Contract deviations of apply.md, compared as the expected state:

| Deviation | Result | Compared with |
|---|---|---|
| `routing_issue_links.kept` | match | `packages/inputs/src/store/migrations.ts:69`, `routing-repository.ts:84` |
| `shapeRouting(deps, message, route: ShapeRoute)` | match | `packages/orchestrator/src/server/tools/route-shape.ts:82` |
| `ForwardRouting` as a union on `mode` | match | `packages/orchestrator/src/server/forward.ts:11` |

**Drift warnings** (non-blocking): None

---

## 6. Clean Tree and Commit Range

- [ ] Working tree is clean: no tracked change; one untracked path, `.pi/` (see W2)

**Commit range**: `5910141f..e1c21b72` (32 commits), plus the commit of this report

---

## Issues

### CRITICAL

None.

### WARNING

- **W1. One new scenario is only partly tested.** `orchestrator` › Unavailable forge does not undo the attach says the label effect is due again. `packages/orchestrator/tests/server/issue-label.test.ts:158` calls the handler and shows that it throws and that the attach and the link stay, not that the outbox retries. The retry itself is behaviour of the outbox, and `tests/web/composition/issue-links.test.ts:137` shows the dispatcher making repeated attempts. Recommendation: in that file, let the first attempt fail and assert that the effect is `pending`, then that the label is added on the next attempt.
- **W2. `.pi/` is untracked in the worktree.** It holds one file of the pi harness, `jev-mode.json`, and was there before this change. Recommendation: do not commit it; add `.pi/` to `.git/info/exclude`, or remove it before the worktree is closed.
- **W3. Not verified: behaviour with a real model and a real forge.** The tests use a scripted model and an in-memory forge, and the skill tests check wording. Recommendation: after the merge, send one real issue through each decision in a scratch repository.

### SUGGESTION

- **S1.** `packages/session-pool/src/server/shaping-sessions.ts:122`: when one source cannot be enqueued, later ones are still sent, so the failed one arrives after them on the next ensure. Nothing is lost. Recommendation: state this in the spec, or stop at the first failure; decide with #309.
- **S2.** Three scenarios kept from the baseline have tests with a different setup than their WHEN: `packages/session-pool/tests/server/effort-context.test.ts:98`, `:109`, `:192`. This change did not cause it. Recommendation: correct the fixtures in the next change to effort requests.
- **S3.** Four tests assert less than their scenario: `route-shape.test.ts:175` (issue #12 listed once), `shape-sources.test.ts:125` (the Shaping is opened), `redirect.test.ts:231` (an Input that was already enqueued stays), `tests/web/composition/shaping-sessions.test.ts:368` (generation 2). Recommendation: add the missing assertion to each, together with W1.
- **S4.** `packages/prompts/src/core-skills/routing.ts:38` tells the orchestrator that named issues are closed when the change merges. No production code closes an issue yet. Recommendation: release with #46, or reword until then.
- **S5.** The limit of 20 named issues is declared twice: `packages/orchestrator/src/server/tools/route-message.ts:29` and `packages/inputs/src/domain/routing.ts:22`. Recommendation: export it from `@livespec/inputs`.
- **S6.** The decider's work brief carries issue titles and bodies as JSON fields (`packages/decider-system-one/src/domain/wire.ts:180`), as its own requirement says. Recommendation: consider in #309 whether that text needs marking too.
- **S7.** `main` is three commits ahead (`8697c060`, `f8a67fd9`, `d98086b2`). A trial merge is clean and brings no new migration. Recommendation: merge `main` and run `task check` again before the pull request.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W1 to W3; no critical issue, and the last run of every suite is green
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`.
