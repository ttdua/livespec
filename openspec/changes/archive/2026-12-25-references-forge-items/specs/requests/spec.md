## MODIFIED Requirements

### Requirement: Evidence must resolve
Every evidence reference of a request SHALL be resolved through the `EvidenceResolver` port when the request is opened or revised, except when it is opened inside a caller's transaction; a reference that does not resolve MUST refuse the request with `unresolved-evidence` listing those references, storing nothing. A reference whose item changed since its referenced version SHALL count as resolved. Before resolving, opening and revising SHALL ask the port to load the references of the evidence and of the briefing claims. When every evidence reference resolves except some that have no stored copy and could not be checked because the forge cannot be read, the request MUST be refused with `evidence-unavailable` listing those, storing nothing. A claim reference that could not be checked MUST NOT refuse the request. Reading and answering a request MUST NOT load references. The caller of a request opened inside its transaction MUST cite only items it read or writes in that transaction.

#### Scenario: Unresolvable reference is refused by name
- **WHEN** a question cites one existing requirement and one unit that does not exist
- **THEN** the result is `unresolved-evidence` listing only the unit reference, and nothing is stored

#### Scenario: No resolver call inside a transaction
- **WHEN** a Stuck request citing its change is opened with `openInUnit`
- **THEN** it is stored and the evidence resolver was not called

#### Scenario: Forge down while opening
- **WHEN** a question cites issue 12, which has no stored copy, and the forge cannot be read
- **THEN** the result is `evidence-unavailable` listing `ref:issue/12@1`, and nothing is stored

#### Scenario: Missing evidence is reported first
- **WHEN** a question cites a unit that does not exist and an issue that could not be checked
- **THEN** the result is `unresolved-evidence` listing only the unit reference

#### Scenario: Answering does not load
- **WHEN** a request that cites issue 12 is read and answered
- **THEN** the port resolved its references and was not asked to load any

#### Scenario: Claim that could not be checked
- **WHEN** a question whose evidence resolves has a claim citing an issue that could not be checked
- **THEN** the request is open and the claim is `unsupported`

#### Scenario: Forge down while revising
- **WHEN** an open question is revised to cite issue 12, which has no stored copy, and the forge cannot be read
- **THEN** the result is `evidence-unavailable` and the request keeps its revision

#### Scenario: Repeated key while the forge is down
- **WHEN** a request citing issue 12 was opened with key `k1` and is opened again with `k1` while the forge cannot be read
- **THEN** the result is the stored request
