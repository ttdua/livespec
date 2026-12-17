## MODIFIED Requirements

### Requirement: GitHub issue reads
The adapter SHALL list a repository's open issues from at most 10 pages of 100 (the list ends at the cap), search issues with exactly one search request per call (at most 50 hits, issues of that repository only), and read an issue with every page of its comments; when the comments exceed 10 pages the read MUST fail with `unavailable` rather than return a partial list. The open items list SHALL read the same pages and keep the items that have a `pull_request` field as kind `pull-request`, and the items search SHALL send two search requests, one with `is:issue` and one with `is:pull-request` (GitHub refuses a search with neither), and merge them by number, at most 50 hits. Pull requests MUST NOT appear in issue lists or issue searches, and reading a pull request's number as an issue SHALL fail with `not-found`.

#### Scenario: Open issues span pages
- **WHEN** the open issues are answered in two pages linked by `Link: rel="next"`
- **THEN** the list holds the issues of both pages

#### Scenario: Pull requests are dropped from the list
- **WHEN** the open-issues answer contains an item with a `pull_request` field
- **THEN** that item is not in the list

#### Scenario: Search is one request
- **WHEN** issues are searched for `login`
- **THEN** exactly one request is sent, to `/search/issues` with the query `login repo:<owner>/<name> is:issue`

#### Scenario: Pull request read as issue
- **WHEN** an issue is read whose answer has a `pull_request` field
- **THEN** the call fails with `not-found`

#### Scenario: Open items keep pull requests
- **WHEN** the open-issues answer holds an issue and an item with a `pull_request` field, and the open items are listed
- **THEN** the list holds both, the second with kind `pull-request`

#### Scenario: Merged pull request state
- **WHEN** an items search hit is a closed pull request with a `merged_at` value
- **THEN** its state is `merged`

#### Scenario: Items search covers both kinds
- **WHEN** items are searched for `login`
- **THEN** exactly two requests are sent to `/search/issues`, with the queries `login repo:<owner>/<name> is:issue` and `login repo:<owner>/<name> is:pull-request`, and the result holds the hits of both with their kinds
