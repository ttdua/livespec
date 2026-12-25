## ADDED Requirements

### Requirement: Gitea items by number
The adapter SHALL read items by number with one issue request per distinct number, at most 5 at the same time, without reading comments. When a number is answered 404, the adapter SHALL read the repository once: when the repository exists the number SHALL be left out, otherwise the call MUST fail with `not-found`. Any other failed request MUST fail the call.

#### Scenario: One request per item
- **WHEN** numbers 12 and 30 are read and both exist
- **THEN** exactly two requests are sent, to `/repos/<owner>/<name>/issues/12` and `/repos/<owner>/<name>/issues/30`, and the answer holds an issue and a pull request

#### Scenario: Unknown number
- **WHEN** numbers 12, 998 and 999 are read, the last two are answered 404 and the repository exists
- **THEN** the call succeeds with item 12 only and the repository was read once

#### Scenario: Lost repository
- **WHEN** number 12 is answered 404 and so is the repository
- **THEN** the call fails with `not-found`

#### Scenario: Requests in flight are limited
- **WHEN** 12 numbers are read
- **THEN** at no moment are more than 5 requests in flight
