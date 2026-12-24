## MODIFIED Requirements

### Requirement: Reference kinds and prefixes
The package SHALL define the closed list of reference kinds with their short prefixes: `change` (`chg`), `shaping` (`sh`), `capability` (`cap`), `requirement` (`req`), `scenario` (`sc`), `unit` (`u`), `request` (`rq`), `finding` (`f`), `document` (`doc`), `issue` (`is`), `pull-request` (`pr`) and `session` (`s`). A kind name or its prefix SHALL identify the kind, case-insensitively.

#### Scenario: Prefix and name identify the same kind
- **WHEN** `req` and `Requirement` are looked up
- **THEN** both identify kind `requirement`

#### Scenario: Shaping kind
- **WHEN** `sh` and `shaping` are looked up, and the text `ref:shaping/s-1@2` is parsed
- **THEN** both identify kind `shaping`, and the reference is the Shaping `s-1` at version 2

#### Scenario: Unknown kind is refused
- **WHEN** `widget` is looked up
- **THEN** no kind is identified
