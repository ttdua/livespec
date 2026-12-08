## MODIFIED Requirements

### Requirement: Host and Origin checks
Every request, the health route included, SHALL be refused with status 403 unless its `Host` header is exactly `127.0.0.1:<port>` of the running server. A request with an `Origin` header MUST be refused with status 403 unless the header is exactly `http://127.0.0.1:<port>`; `Origin: null` is refused, and a request without `Origin` passes this check. These checks MUST run before the token check. Once the port is bound and before any request reaches the application, the application SHALL see `http://127.0.0.1:<port>` as its public origin, so a request that passes these checks and the token check, whatever its method, MUST NOT be refused as cross-site by the application.

#### Scenario: Foreign Origin is refused
- **WHEN** a request with a valid token cookie carries `Origin: https://evil.example`
- **THEN** the response has status 403

#### Scenario: Rebound Host is refused
- **WHEN** a request with a valid token cookie carries `Host: evil.example:<port>`
- **THEN** the response has status 403

#### Scenario: Opaque Origin is refused
- **WHEN** a request with a valid token cookie carries `Origin: null`
- **THEN** the response has status 403

#### Scenario: Request without Origin passes
- **WHEN** a top-level navigation `GET /?t=<token>` carries `Host: 127.0.0.1:<port>` and no `Origin` header
- **THEN** the Host and Origin checks pass and the token check answers

#### Scenario: Same-origin request passes
- **WHEN** a request with a valid token cookie carries `Host: 127.0.0.1:<port>` and `Origin: http://127.0.0.1:<port>`
- **THEN** it is served by the application

#### Scenario: Same-origin POST passes the application's CSRF check
- **WHEN** the executable runs without `LIVESPEC_ORIGIN` and a `POST` form submission with a valid token cookie carries `Host: 127.0.0.1:<port>` and `Origin: http://127.0.0.1:<port>`
- **THEN** the request reaches the application and the response is not a 403 cross-site refusal

#### Scenario: Application sees the loopback origin
- **WHEN** the daemon has bound port `<port>` on a fresh start
- **THEN** it sets the application's public origin to `http://127.0.0.1:<port>` before it prints the URL or opens the browser

#### Scenario: Second launch does not set an origin
- **WHEN** `livespec` starts while another instance is running
- **THEN** it sets no public origin, since it serves no requests
