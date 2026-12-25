## MODIFIED Requirements

### Requirement: Environment check
The environment check SHALL run `git --version` and report `ok` with the version, `missing` when git cannot be started, or `too-old` when the version is below 2.38 (the minimum of `@livespec/repo-git`). The check SHALL NOT probe `pi` or `pi-acp`, and SHALL run through an `EnvironmentProbe` port bound in the composition root, so tests replace it.

#### Scenario: No agent probes
- **WHEN** the environment check runs
- **THEN** the probe was asked only for `git`

#### Scenario: Git below the minimum
- **WHEN** the probe reports `git version 2.37.9`, and then `git version 2.38.0`
- **THEN** the first report is `too-old` and the second `ok`
