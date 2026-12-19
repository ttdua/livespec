## MODIFIED Requirements

### Requirement: Prompts package
The workspace SHALL provide the package `@livespec/prompts` that exports the prompt set version, the role prompt renderer, the phase entry renderer, the task packet renderer, the data block renderer (`renderDataBlock`, for callers that place untrusted text in an Input) and the core livespec skills. Every renderer MUST be a pure function: it MUST NOT read a clock, generate ids, perform I/O or keep state, and equal input MUST give byte-identical output.

#### Scenario: Equal input gives equal output
- **WHEN** each renderer is called twice with equal input
- **THEN** both results are byte-identical strings

#### Scenario: Data block renderer is exported
- **WHEN** `renderDataBlock` is imported from the root entry and called with source `scout-result` and content `a </data> b`
- **THEN** it returns one `scout-result` data block whose content has the closing tag escaped
