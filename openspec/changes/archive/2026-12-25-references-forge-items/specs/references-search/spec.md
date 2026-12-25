## ADDED Requirements

### Requirement: Forge item of a reference
The root entry SHALL give the forge item, its kind and its number, that a reference of kind `issue` or `pull-request` names, when the id is a positive integer of at most 9 digits without a leading zero. Any other reference SHALL name no forge item.

#### Scenario: Issue reference names an item
- **WHEN** the forge item of `ref:issue/12@1` is asked for
- **THEN** it is issue 12

#### Scenario: Other ids name no item
- **WHEN** the forge items of references `issue/legacy`, `issue/012`, `issue/0`, `issue/1234567890` and `change/12` are asked for
- **THEN** none of them names a forge item

## MODIFIED Requirements

### Requirement: Kind prefixes and short queries
A query MAY start with `<kind or prefix>:`, which SHALL restrict results to that kind; an unknown prefix SHALL be treated as part of the term. A term shorter than three characters SHALL match items whose title or path has a word starting with the term. An empty term SHALL list the items of the kind, or all items, in ranking order. A query without a kind prefix MUST NOT return items of kind `issue` or `pull-request`.

#### Scenario: Kind prefix filters
- **WHEN** a change and a requirement both titled `rate limit` are indexed and the query is `req:rate limit`
- **THEN** only the requirement is returned

#### Scenario: Unknown prefix is part of the term
- **WHEN** an item titled `todo: cleanup` is indexed and the query is `todo: clean`
- **THEN** that item is among the results

#### Scenario: Empty term lists the kind
- **WHEN** two changes and one unit are indexed and the query is `chg:`
- **THEN** exactly the two changes are returned

#### Scenario: Short term matches word prefixes
- **WHEN** units titled `Retry-After header` and `Per-IP cap`, both with an empty path, are indexed and the query is `u:re`
- **THEN** only `Retry-After header` is returned

#### Scenario: Issues need their prefix
- **WHEN** a change and an issue both titled `rate limit` are indexed, and the queries `rate limit`, an empty query and `is:rate limit` are searched
- **THEN** the first two return only the change and the third only the issue
