## 1. Store: rearm an effect

Blocked by: none

- [x] 1.1 Rearm an effect by its key inside a unit ("Rearming an effect", design D12)
- [x] 1.2 Let a run change only an effect that is still running ("Rearming a running effect")
- [x] 1.3 Report rearmed effects to the transaction result and the commit listeners ("Transaction helper with event collection", "Commit listeners")

## 2. Units: starts and finishes follow the current facts

Blocked by: none

- [x] 2.1 Refuse a start whose contract changed while `Verify` ran ("Start of a changed contract", design D10)
- [x] 2.2 Record a finish from review facts read after its effects ("Finding opened during a finish", design D8)
- [x] 2.3 Refuse at the record a finish that added nothing while something is left to fix (design D9)
- [x] 2.4 Raise Stuck in a finish only after a red last round ("Fix-loop budget", design D7)

## 3. Units: a Stuck request ends with its episode

Blocked by: 2

- [ ] 3.1 Withdraw a request through the opener, in the port, its fake and the app adapter
- [ ] 3.2 Withdraw what a decision detaches in the shared commit, and detach on a drop ("End of a stuck episode", "Unit amendments", design D3)
- [ ] 3.3 Key a Stuck request by plan version (design D4)
- [ ] 3.4 Check for ended episodes on review and unit changes ("Check for ended stuck episodes", design D1, D2)
- [ ] 3.5 End the episode on a `continue` for a unit that is not stuck ("New stuck episode", design D5)

## 4. Units: recovery per request with one outstanding effect

Blocked by: 1, 3

- [ ] 4.1 Report unread requests beside the outcomes in the port, its fake and the app adapter ("Failed request answers are retried", design D11)
- [ ] 4.2 Keep one `units.resume` effect outstanding (design D12)
- [ ] 4.3 Check for ended episodes before applying missed answers ("Missed request answers are applied", design D6)

## 5. Fix loop: message of a green last round

Blocked by: none

- [x] 5.1 Drop the Stuck request from the `green` message ("Messages to the main agent")

## 6. Whole flow through the app

Blocked by: 2, 3, 4, 5

- [ ] 6.1 Cover a new finding after an ended episode, and an unreadable request row at start ("Units answer recovery wiring")
- [ ] 6.2 Update the state table in `docs/design/workbench/30-platform.md` §7
- [ ] 6.3 Run the full gate `task check`
