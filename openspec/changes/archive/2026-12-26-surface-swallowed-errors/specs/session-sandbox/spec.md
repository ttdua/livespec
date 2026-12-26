## ADDED Requirements

### Requirement: Host paths that cannot be checked
While the paths a session may read or write are collected, only a path that is absent SHALL count as missing. When any of them cannot be checked for another reason, the sandbox check, launch or resume that needs it MUST fail, no agent process SHALL be started, and the failure SHALL be logged with its error code and without a path. The exceptions are the paths of "Host paths a session can start without" and the search for build folders, which "Build folders" governs.

#### Scenario: State folder that cannot be checked
- **WHEN** a `claude` scout is launched while the real location of `~/.claude` cannot be read for lack of permission
- **THEN** the launch fails, no process is started, and the log holds the code `EACCES` and no path

### Requirement: Host paths a session can start without
A folder of `PATH` and a configuration, ignore or attributes file of git that cannot be checked SHALL be left out, and the session SHALL start. When git's configuration files cannot be listed, the session SHALL start without them. Each case SHALL be logged as a warning without a path.

#### Scenario: PATH folder that cannot be checked
- **WHEN** a folder of `PATH` cannot be checked for lack of permission and a scout is launched
- **THEN** the session starts without that folder and one warning holds the code

#### Scenario: Git configuration cannot be listed
- **WHEN** git fails to list its configuration while a scout is launched
- **THEN** the session starts and one warning says that git's files are left out

#### Scenario: Git file that cannot be checked
- **WHEN** git's `core.excludesfile` names a file in a folder that cannot be entered and a scout is launched
- **THEN** the session starts without that file and one warning holds the code

### Requirement: Failures of the sandbox's own steps are logged
When the sandbox check fails because of an unexpected error, the error SHALL be logged by name and code next to the reason the check gives. A probe folder or profile file that cannot be removed, and an agent process whose end cannot be observed, SHALL be logged as a warning. These logs MUST NOT hold a path or an error message. None of them SHALL change the verdict of the check or the outcome of the session.

#### Scenario: Unexpected error in the check
- **WHEN** the check cannot make its probe folder
- **THEN** it fails with the reason `the sandbox did not start`, and one warning holds the error code

#### Scenario: Probe folder stays behind
- **WHEN** the check passes and its probe folder cannot be removed
- **THEN** the check still passes and one warning is logged

#### Scenario: Process end cannot be observed
- **WHEN** waiting for the end of a confined agent process fails
- **THEN** its profile file is removed and one warning is logged
