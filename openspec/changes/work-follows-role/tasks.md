## 1. Inputs: a transfer that can leave Inputs behind

Blocked by: none

- [x] 1.1 `InputDelivery.transfer` takes the Inputs to keep and a write for its transaction

## 2. Session pool: who holds a role

Blocked by: none

- [x] 2.1 Reproduce #388 on the unchanged code and record the result
- [x] 2.2 `role_key` on sessions with its migration, and insertion order as the tie-break
- [x] 2.3 `createRoleHolders` and `SessionView.current`

## 3. Session pool: agents that hang

Blocked by: none

- [x] 3.1 A start or resume fails after 120 seconds
- [x] 3.2 A stop ends a hung agent after 10 seconds

## 4. Session pool: Inputs and generations follow the role

Blocked by: 1, 2, 3

- [ ] 4.1 Unread Inputs and open triggers are gathered by the holder
- [ ] 4.2 A session that lost its role gets no further Input
- [ ] 4.3 The pool numbers generations; `open` takes `follows`; `replace` takes no generation
- [ ] 4.4 `replace` stores, stops, gathers, then hands off with a `signal`; the wait can be inherited
- [ ] 4.5 Recovery closes superseded sessions and gathers before a resume or launch
- [ ] 4.6 Shaping sessions do not wait for the agent

## 5. Session pool: closed work and cut turns

Blocked by: 4

- [ ] 5.1 The `openWork` port, asked at open, replace, launch and recovery
- [ ] 5.2 Its adapter over changes, Shapings, review dispatches and surveys
- [ ] 5.3 Every cut turn continues, except one the user interrupted

## 6. Changes: the main session is addressed by its change

Blocked by: 4, 5

- [ ] 6.1 `MainSessions` by change id, with `replace` and `replaceEnded`
- [ ] 6.2 `mainSessionOpened` in place of the id and generation; old rows stay readable
- [ ] 6.3 One idempotent briefing for Start, `ensureMainSession` and `New session`
- [ ] 6.4 Every reader of the stored id asks for the holder
- [ ] 6.5 The change dialog and its actions use the holder
- [ ] 6.6 The dev fixture's main sessions answer by change

## 7. App start: ended main and Shaping sessions are continued

Blocked by: 5, 6

- [ ] 7.1 `continueMainSessions` in the changes service
- [ ] 7.2 Recovery leaves main and Shaping sessions to the start step
- [ ] 7.3 The start step after the pool's recovery, and its disposal
- [ ] 7.4 The case of #388 as a composition test

## 8. Requests and scouts: the holder counts as the asker

Blocked by: 6

- [ ] 8.1 Revise and reply by the holder of the asker's role
- [ ] 8.2 Request Inputs go to the holder
- [ ] 8.3 Scout results are kept for the successor

## 9. Reviews: a moved finding is handed over durably

Blocked by: 6

- [ ] 9.1 The `reviews.handoff` effect, stored with the disposition
- [ ] 9.2 The check after a briefing
- [ ] 9.3 Findings already handed over are left out of a new context

## 10. Fix loop: successors, busy sessions and late reviewers

Blocked by: 5, 6, 11

- [ ] 10.1 A new session of the same dispatch follows the one before
- [ ] 10.2 Round 5 waits until the session is quiet
- [ ] 10.3 Late successors of an ended dispatch, through the app
- [ ] 10.4 The end of a superseded session stops no build
- [ ] 10.5 `unit.attempt-finished` carries the round, through the app
- [ ] 10.6 Drop `round_id` and `reviewsOfChange`

## 11. Fix loop: bounded implementer task

Blocked by: none

- [x] 11.1 The task holds at most 100,000 characters and states its cuts

## 12. Acceptance and docs

Blocked by: 7, 8, 9, 10, 11

- [ ] 12.1 Restart at each point between Start and the Define gate
- [ ] 12.2 `30-platform.md` §7 and `20-agents.md`
- [ ] 12.3 `task check`, `task test:os` and both replays
