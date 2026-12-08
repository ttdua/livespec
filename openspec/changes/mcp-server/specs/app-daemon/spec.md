## MODIFIED Requirements

### Requirement: Access token
Each run SHALL generate a new random token of at least 128 bits, compared in constant time. A request with a valid token cookie MUST be served. Otherwise a request whose `t` query parameter is the token MUST get, for GET and HEAD, a 303 to a relative URL without `t` that sets the token as an `HttpOnly`, `SameSite=Strict` cookie. Every other request MUST get 401, embedded assets included; only `GET /_livespec/health` and requests whose path is exactly `/mcp` (the MCP endpoint) are exempt. Requests to `/mcp` MUST pass the Host and Origin checks and are authenticated by their session token, as the `mcp-server` capability defines; the browser token cookie is neither required nor set for them.

#### Scenario: Request without the token is refused
- **WHEN** `GET /` or an embedded asset is requested without the token cookie or query parameter
- **THEN** the response has status 401

#### Scenario: Token in the URL becomes a cookie
- **WHEN** `GET /changes?x=1&t=<token>` is requested with the current token and no cookie
- **THEN** the response has status 303 with `Location: /changes?x=1` and sets an `HttpOnly`, `SameSite=Strict` cookie carrying the token, and a request to `/` with that cookie is served

#### Scenario: Token in the URL of a non-GET request
- **WHEN** `POST /?t=<token>` is requested with the current token and no cookie
- **THEN** the response has status 401 and no cookie is set

#### Scenario: Wrong token is refused
- **WHEN** a request carries a token that is not the current run's token, in the query or the cookie, and no valid cookie
- **THEN** the response has status 401 and no cookie is set

#### Scenario: Stale link with a valid cookie
- **WHEN** a request carries a valid token cookie and an outdated `t` parameter
- **THEN** it is served and the cookie is not changed

#### Scenario: Health route is open
- **WHEN** `GET /_livespec/health` is requested without a token
- **THEN** the response has status 200 and body `ok`

#### Scenario: MCP endpoint does not need the browser token
- **WHEN** `POST /mcp` is requested with `Host: 127.0.0.1:<port>`, no `Origin` header and no token cookie or query parameter
- **THEN** the request reaches the MCP handler instead of getting the browser token's 401, and no cookie is set

#### Scenario: MCP endpoint keeps the Host and Origin checks
- **WHEN** `POST /mcp` is requested with `Origin: https://evil.example`
- **THEN** the response has status 403
