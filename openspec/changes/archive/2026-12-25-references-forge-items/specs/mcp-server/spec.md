## MODIFIED Requirements

### Requirement: Item reading tool
`read_item` SHALL take `reference`, a reference text, and SHALL return its resolution in the bound project: `current`, `changed` with the referenced version, or `missing`, with the item when it exists. For a reference that names an issue or pull request, the item SHALL be loaded from the forge first when its stored copy is absent or old; the result SHALL be `unavailable` when there is no copy and the forge cannot be read. Text that does not parse as a reference MUST be answered as `failed` with `invalid-reference`.

#### Scenario: Read a current item
- **WHEN** an item of the bound project is indexed at version 2 and `read_item` is called with its reference at version 2
- **THEN** the result is `ok` with status `current` and the item

#### Scenario: Read an item that changed
- **WHEN** an item of the bound project is indexed at version 3 and `read_item` is called with its reference at version 2
- **THEN** the result is `ok` with status `changed`, referenced version 2 and the item at version 3

#### Scenario: Malformed reference
- **WHEN** `read_item` is called with `{ reference: "chg:c1" }`
- **THEN** the result is `failed` with code `invalid-reference`

#### Scenario: Read an issue without a stored copy
- **WHEN** issue 12 of the project's repository has no stored copy and `read_item` is called with `ref:issue/12@1`
- **THEN** the result is `ok` with status `current` and the item with the issue's title, body as text and state

#### Scenario: Forge down without a copy
- **WHEN** the forge cannot be read, issue 12 has no stored copy and `read_item` is called with `ref:issue/12@1`
- **THEN** the result is `ok` with status `unavailable` and no item

#### Scenario: Forge down with an old copy
- **WHEN** the forge cannot be read and `read_item` is called for issue 12, whose copy is 5 minutes old
- **THEN** the result is `ok` with the item of that copy
