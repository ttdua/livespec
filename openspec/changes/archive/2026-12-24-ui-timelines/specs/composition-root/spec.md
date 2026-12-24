## ADDED Requirements

### Requirement: Timelines wiring
The composition root SHALL bind the timelines service over the module services it reads, and its live counters, which SHALL subscribe when the app starts and be released on disposal. It SHALL register the item sources of the dialog kinds `change`, `shaping` and `session` and of the timeline steps.

#### Scenario: Timelines resolve
- **WHEN** the container is built with fakes and a change is created through the resolved changes service
- **THEN** the `change` item source loads it, its live version changes after the change is paused, and disposing the container releases the counters' event subscriptions

### Requirement: Session pool secrets and agent seam
The composition root SHALL pass the app's known secrets to the session pool and SHALL accept an agent session adapter from the development fixtures; the binary has none.

#### Scenario: Forge token is redacted
- **WHEN** the container is built with a known forge token `ghp_known_token` and a session's tool call outputs it
- **THEN** the stored activity row holds `[redacted]` instead
