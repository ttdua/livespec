## MODIFIED Requirements

### Requirement: Session tokens
The application SHALL issue a session token for a valid binding. A token MUST hold at least 256 random bits encoded as base64url, and only its SHA-256 digest SHALL be kept, in memory. Resolving a token SHALL return its binding; an unknown, revoked or replaced token, or a token from a previous run, MUST resolve to nothing. Revoking a session SHALL invalidate its token, and issuing a new token for a session SHALL revoke its previous one. Clearing the service SHALL invalidate every issued token; the composition root MUST clear it when the container is disposed.

#### Scenario: Token resolves to its binding
- **WHEN** a token is issued for session `s1`, project `p1`, change `c1`, role `main`, task `t1` and then resolved
- **THEN** the binding with exactly those values is returned

#### Scenario: Revoked and replaced tokens stop working
- **WHEN** a token is issued for session `s1`, a second token is issued for `s1`, and then session `s1` is revoked
- **THEN** the first token resolves to nothing after the second issue, and the second resolves to nothing after the revoke

#### Scenario: Token of a previous run
- **WHEN** a token is issued by one token service and resolved by a new token service, as after a restart
- **THEN** it resolves to nothing

#### Scenario: Clear invalidates every token
- **WHEN** tokens are issued for sessions `s1` and `s2` and the service is cleared
- **THEN** both tokens resolve to nothing
