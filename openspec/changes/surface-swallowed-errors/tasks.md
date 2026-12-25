## 1. Orchestrator: only the marking call submits

Blocked by: none

- [x] 1.1 Submit an answer redirect only when this call set the mark, else return the stored record ("User redirect to an answer", design D2)

## 2. Advisor: a failing decider is logged

Blocked by: none

- [x] 2.1 Warn on each of the three fallbacks and stay quiet without enabled deciders ("Build mode falls back to the rules", design D1)

## 3. Reporting channels: telemetry, logger, request

Blocked by: none

- [x] 3.1 Note a forwarding outage once in the local file ("Daemon log forwarding", design D5)
- [x] 3.2 Log a failed disposal of the request scope ("Request scope per HTTP request", design D6)
- [x] 3.3 Keep the error log when the capture fails ("A failed capture keeps the error log", design D7)
- [x] 3.4 Replace the four commented `catch` blocks of design D10 by approved exceptions

## 4. Start-up: clean-up reports and keeps the original error

Blocked by: 5

- [x] 4.1 Report failed clean-up steps of a failed composition ("Composition failure cleanup", design D6)
- [x] 4.2 Report failed clean-up steps of a failed start ("Failed clean-up of a failed start")
- [x] 4.3 Tolerate only an absent instance file or lock ("Instance files that cannot be read", design D3)

## 5. Repo-git: clone and Verify

Blocked by: none

- [x] 5.1 Give `GitCli` a required logger; log a throwing progress consumer and a failed clean-up ("Failed clone progress reports", "Failed clean-up of a clone")
- [x] 5.2 Log a progress event that cannot be built ("Failed clone progress reports")
- [x] 5.3 Give `BunVerify` a required logger; log lost output, a throwing listener and an event that cannot be built ("Lost Verify output is logged")
- [x] 5.4 Tell an absent dependency folder from one that cannot be checked ("Dependency links in the base worktree"); remove `pathExists`

## 6. Session pool: sandbox and agent process

Blocked by: none

- [x] 6.1 Treat only absent paths as missing ("Host paths that cannot be checked", design D3)
- [x] 6.2 Leave out and log `PATH` folders and git files that cannot be checked ("Host paths a session can start without")
- [x] 6.3 Log the sandbox's own failures ("Failures of the sandbox's own steps are logged")
- [x] 6.4 Log a failed close of an agent session ("Failed close of an agent session")

## 7. Skills and MCP library adapters

Blocked by: 5

- [x] 7.1 Log agent skill folders and skills that cannot be read ("Unreadable agent skill folders")
- [x] 7.2 Tell an absent path from one that cannot be checked in links and materialised folders ("Project-dir preconditions")
- [x] 7.3 Log a probe process that cannot be killed ("Probe process that cannot be killed")

## 8. Services: failed reads

Blocked by: none

- [x] 8.1 Log a trigger text that cannot be read ("Failed trigger text read")
- [x] 8.2 Log the facts a halted build could not read (`fix-loop`, "Failed steps")
- [x] 8.3 Log a read update that fails after its own error handling (`inputs`, "Read from session updates")

## 9. Silent sites without comments

Blocked by: none

- [x] 9.1 Rewrite the approved silent `catch` blocks of the browser hooks, the System One client and the two scripts (design D9)
- [x] 9.2 Drop the handler of the server-side refresh in `sendMessage` (design D8)

## 10. Whole change

Blocked by: 1, 2, 3, 4, 6, 7, 8, 9

- [x] 10.1 Scan again and bring the outcome table in `design.md` up to date
- [x] 10.2 Run `task check`, `task test:os` and the replay of the technical checks

## 11. Shipping: every failed issue step is reported

Blocked by: 10

- [ ] 11.1 Log each failure after the first while the issues of a closed change are worked through ("Every failed issue step is reported", design D12)
- [ ] 11.2 Run `task check` again on the final code
