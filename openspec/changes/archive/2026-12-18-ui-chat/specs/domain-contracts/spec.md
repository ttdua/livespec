## MODIFIED Requirements

### Requirement: ForgePort issues
`ForgePort` SHALL represent one forge account and offer, per `RepoRef`: list reachable repositories; list open issues, search issues by text, and get an issue with its labels and comments; list the open issues and pull requests together and search issues and pull requests together by text (open and closed, at most 50 hits), each item with its number, kind (`issue` or `pull-request`), title, state (`open`, `closed` or `merged`) and URL; create an issue; ensure a label exists, add labels to and remove a label from an issue; comment on an issue or pull request; and close an issue. Issue lists and searches MUST NOT include pull requests; the combined list MUST include only open items and both kinds.

#### Scenario: Created issue reads back
- **WHEN** an issue is created with title `T` and body `B` and then read
- **THEN** it is open, has title `T`, and its body ends with `B`

#### Scenario: Labels are added and removed
- **WHEN** label `livespec:x` is ensured, added to an issue, then removed
- **THEN** the issue lists the label after the add and not after the removal, and ensuring the same label again succeeds

#### Scenario: Search finds an issue by its title
- **WHEN** an issue titled with a unique word is created and issues are searched for that word, retrying for at most the fixture's settle time
- **THEN** the result contains that issue

#### Scenario: Open issues are listed
- **WHEN** two issues and one pull request are created and the open issues are listed
- **THEN** both issues are in the list and the pull request is not

#### Scenario: Closed issue leaves the open list
- **WHEN** an issue is closed
- **THEN** reading it reports `closed` and the open issue list does not contain it

#### Scenario: Reachable repositories include the fixture
- **WHEN** the reachable repositories are listed
- **THEN** the fixture repository is among them

#### Scenario: Open issues and pull requests are listed together
- **WHEN** two issues and one pull request are created, one of the issues is closed, and the open items are listed
- **THEN** the list holds the open issue with kind `issue` and the pull request with kind `pull-request`, and not the closed issue

#### Scenario: Search finds a pull request by its title
- **WHEN** a pull request titled with a unique word is created and items are searched for that word, retrying for at most the fixture's settle time
- **THEN** the result contains that pull request with kind `pull-request`
