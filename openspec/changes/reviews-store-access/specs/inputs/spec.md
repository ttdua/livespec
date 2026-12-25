## ADDED Requirements

### Requirement: Read an Input by its key
The Input queue SHALL read one Input by its idempotency key and return the stored Input with its current state, whatever its project, session or class, or `undefined` when no Input has that key. The read MUST run one store query, whatever the number of Inputs. It SHALL be traced as span `inputs.by-key`.

#### Scenario: Known key in one query
- **WHEN** 20 Inputs of project `p-1` are enqueued, the one with key `change:c-1:context` is delivered, and that key is read
- **THEN** that Input is returned with state `delivered`, exactly one store query ran for the read, and an `inputs.by-key` span was recorded

#### Scenario: Unknown key
- **WHEN** a key that no Input has is read
- **THEN** the result is `undefined`
