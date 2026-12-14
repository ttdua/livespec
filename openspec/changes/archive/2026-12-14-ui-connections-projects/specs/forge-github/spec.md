## MODIFIED Requirements

### Requirement: GitHub repository list
The adapter SHALL list the repositories the account can reach from `GET /user/repos`, at most 10 pages of 100, with the connection's host as the `RepoRef` host and the default branch, visibility and permissions of each repository. `permissions.push` SHALL be the repository's `permissions.push`; `permissions.issues` SHALL be `true` when its `permissions.push` or `permissions.triage` is `true`. A repository answer without `permissions` SHALL be listed with both permissions `false`.

#### Scenario: Repositories span pages
- **WHEN** the repositories are answered in two pages linked by `Link: rel="next"`
- **THEN** the list holds the repositories of both pages, each with host `github.com` for the connection `github:github.com:bob`, its default branch and whether it is private

#### Scenario: Repository list is capped
- **WHEN** the repositories are answered in eleven linked pages
- **THEN** ten pages are requested and the list holds their repositories

#### Scenario: Permissions are mapped
- **WHEN** `/user/repos` answers `acme/api` with `permissions` `{ push: true, triage: true }`, `acme/docs` with `{ push: false, triage: true }` and `acme/site` with `{ push: false, triage: false, pull: true }`
- **THEN** `acme/api` has push and issues `true`, `acme/docs` has push `false` and issues `true`, and `acme/site` has both `false`

#### Scenario: Missing permissions object
- **WHEN** a repository in the answer has no `permissions` field
- **THEN** it is listed with push and issues `false`
