## MODIFIED Requirements

### Requirement: Gitea issue reads
The adapter SHALL list a repository's open issues, search open and closed issues with exactly one request per call (at most 50 hits, issues of that repository only), and read an issue with all its comments. The open items list SHALL keep the items with a non-null `pull_request` field as kind `pull-request`, and the items search SHALL send one request without the `type` filter. Pull requests MUST NOT appear in issue lists or issue searches, and reading a pull request's number as an issue SHALL fail with `not-found`.

#### Scenario: Pull requests are dropped from the list
- **WHEN** the open-issues answer contains an item with a non-null `pull_request` field
- **THEN** that item is not in the list

#### Scenario: Search is one request
- **WHEN** issues of `acme/app` are searched for `login`
- **THEN** exactly one request is sent, to `/repos/acme/app/issues` with `q=login`, `state=all`, `type=issues` and `limit=50`

#### Scenario: Pull request read as issue
- **WHEN** an issue is read whose answer has a non-null `pull_request` field
- **THEN** the call fails with `not-found`

#### Scenario: Open items keep pull requests
- **WHEN** the open-issues answer holds an issue and an item with a non-null `pull_request` field, and the open items are listed
- **THEN** the list holds both, the second with kind `pull-request`

#### Scenario: Merged pull request state
- **WHEN** an items search hit has a `pull_request` field with `merged` true
- **THEN** its state is `merged`

#### Scenario: Items search is one request
- **WHEN** items of `acme/app` are searched for `login`
- **THEN** exactly one request is sent, to `/repos/acme/app/issues` with `q=login`, `state=all` and `limit=50` and no `type`
