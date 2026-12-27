## 1. Discussion event (`domain-contracts`, `requests`)

Blocked by: none

- [x] 1.1 Add `request.message-posted` to the event catalog and place it in the exhaustive switches of `@livespec/orchestrator` and `@livespec/usage`
- [x] 1.2 `discuss` and `reply` publish it after commit; a refused message publishes nothing; the reference index does not follow it

## 2. Dialog shell: banner (`ui-shell-dialogs`)

Blocked by: none

- [x] 2.1 Pure `showsStale`: compares the item part of both versions and waits for the page's own commands; used by `useDialogItem`
- [x] 2.2 `MainPanelProps.top` tells a panel whether its dialog is on top
- [x] 2.3 The fixture can change the panel part alone and run commands of its own; technical checks for the new banner scenarios

## 3. Shared live and chip helpers

Blocked by: 2

- [x] 3.1 Move the live refresh hooks and their pure parts from `timelines` to `dialogs`, with their tests
- [x] 3.2 Move `LiveChip` and `useChipRefresh` from `timelines` to `references`
- [x] 3.3 Move `digestOf` to `lib/server` and the request kind labels to `lib/shared/domain`

## 4. Request domain (`ui-request-frame`)

Blocked by: 1, 3

- [x] 4.1 View model: header, evidence, claims, options, answer mode, outcome, earlier rounds
- [x] 4.2 Related groups
- [x] 4.3 Answer draft, choice encoding, form schema, refusal copy and issue paths
- [x] 4.4 Versions of the request item and what wakes it

## 5. Service, item source and wiring (`ui-request-frame`, `composition-root`)

Blocked by: 4

- [x] 5.1 Request views service: view, discussion, answer, message
- [x] 5.2 Item source `request` and its registration in the composition root

## 6. Remote functions and hooks (`ui-request-frame`)

Blocked by: 5

- [x] 6.1 `requests.remote.ts`: `getRequest`, `getDiscussion`, `answerRequest`, `sendDiscussion` with their refreshes
- [x] 6.2 Hooks: request panel, answer form, discussion form, submit shortcut

## 7. Request dialog (`ui-request-frame`)

Blocked by: 6

- [x] 7.1 Registry of main views per kind, with the Question registered
- [x] 7.2 Main panel: earlier rounds, header, ask, why now, evidence, view slot, briefing, discussion
- [x] 7.3 Answer area and outcome
- [x] 7.4 Related panel; dialog kind `request` registered

## 8. Dev fixture (`user-journeys`)

Blocked by: 5

- [x] 8.1 `seedRequest` scenarios through the real services; `seedRequest` in the journey allowlist
- [x] 8.2 `driveRequest` for the technical checks
- [x] 8.3 The fixture's waiting source also lists the project's stored requests

## 9. Technical checks

Blocked by: 7, 8

- [x] 9.1 Content changed, own answer, stale submit, failed submit, answered in another tab, same request twice in the stack
- [x] 9.2 Live discussion, blank message, shortcut in the message box, submitted draft
- [x] 9.3 Remote refusals, single-flight answer, request budget
- [x] 9.4 Rendering checks: closed, blocking, changed evidence, missing request

## 10. User journeys, docs and the full gate

Blocked by: 7, 8, 9

- [x] 10.1 Journeys: opening, header, evidence, briefing, options, related groups, rounds
- [x] 10.2 Journeys: answering, own answer, answer later, Request changes, draft, discussion, kind without a view
- [x] 10.3 Update the notification link journey; repair journeys and checks that relied on an unregistered `request` kind
- [x] 10.4 Record with `--workers 1`, commit `.e2e/cache/`, replay strictly
- [x] 10.5 Update the design docs where this change settled something else
- [x] 10.6 Scenario ↔ journey matrix in `apply.md`; `task check`, `task e2e:technical:replay`, `task e2e:journeys:replay`

## 11. Version of the prefilled request chip (`ui-chat`)

Blocked by: 5, 8, 10

- [ ] 11.1 The `request` item source sets `itemVersion` to the request's version
- [ ] 11.2 Journey `Prefilled request chip is current`
