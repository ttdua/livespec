## MODIFIED Requirements

### Requirement: Bun Verify adapter
`@livespec/repo-git` SHALL provide `BunVerify`, a `VerifyPort` adapter. It runs the command line with `/bin/sh -c` in the request's directory, with standard input closed and standard output and error combined. It maps exits as the `VerifyPort` contract defines: 127 is `not-found`, a failed spawn is `spawn-error`, 0 is `green`, and any other exit or a signal the adapter did not send is `red`. It SHALL pass the `VerifyPort` contract suite.

#### Scenario: Adapter passes the contract suite
- **WHEN** `task test:unit` runs
- **THEN** `describeVerifyContract` runs against `BunVerify` with shell fixture commands in a temporary directory and passes
