## MODIFIED Requirements

### Requirement: Application-owned entry
The adapter SHALL accept an `entry` option naming a module resolved against the Vite root and bundled with the server code. The generated server module SHALL call its default export once with the adapter's `handler`, static `routes` and a `setOrigin` function, and MUST NOT call `Bun.serve`; the entry owns port, host and shutdown. `setOrigin` SHALL set the public origin the handler rewrites requests onto, taking precedence over the `ORIGIN` environment variable and over the origin derived from request headers; it MUST accept only an `http://` or `https://` URL, reduced to its origin, and MUST throw for any other value, leaving the public origin unchanged. A later valid call MUST replace the origin set by an earlier one. When the SvelteKit `paths.origin` setting is set, that setting MUST stay in effect: `setOrigin` still validates its argument but MUST NOT change the public origin. Without `entry`, the server MUST start as upstream 1.0.3 does, apart from env tolerance. A missing entry file MUST fail the build.

#### Scenario: Entry receives handler and routes
- **WHEN** an application is built with `entry` set and the server starts
- **THEN** the entry's default export is called once with a `handler` function, a `routes` object and a `setOrigin` function, and no server is started by the adapter

#### Scenario: Entry owns the listener and extra routes
- **WHEN** the entry calls `Bun.serve` with a port and hostname it chose, its own extra routes, the adapter's `routes`, and `handler` as `fetch`
- **THEN** the server listens on that port and hostname, the extra routes answer, and other requests are served by SvelteKit

#### Scenario: Entry sets the public origin
- **WHEN** the entry calls `setOrigin('http://127.0.0.1:4317')`, no `ORIGIN` or `PROTOCOL_HEADER` is configured, and a request for `/a` arrives with `Host: localhost:9999`
- **THEN** SvelteKit receives the request as `http://127.0.0.1:4317/a`

#### Scenario: Later entry origin replaces an earlier one
- **WHEN** the entry calls `setOrigin('http://127.0.0.1:4317')` and then `setOrigin('http://127.0.0.1:4318')`
- **THEN** SvelteKit receives requests with URL origin `http://127.0.0.1:4318`

#### Scenario: paths.origin stays in effect
- **WHEN** the application is built with `paths.origin` set to `https://paths.example` and the entry calls `setOrigin('http://127.0.0.1:4317')`
- **THEN** the call does not throw and SvelteKit receives requests with URL origin `https://paths.example`

#### Scenario: Entry origin overrides the ORIGIN variable
- **WHEN** `ORIGIN` is set to `https://example.com` and the entry calls `setOrigin('http://127.0.0.1:4317')`
- **THEN** SvelteKit receives requests with URL origin `http://127.0.0.1:4317`

#### Scenario: Invalid entry origin is refused
- **WHEN** the entry calls `setOrigin('ftp://127.0.0.1')` or `setOrigin('not a url')`
- **THEN** the call throws an error naming the value, and requests are still rewritten onto the origin in effect before the call

#### Scenario: Without a set origin the upstream derivation applies
- **WHEN** the entry never calls `setOrigin` and no `ORIGIN` or `PROTOCOL_HEADER` is configured
- **THEN** requests are rewritten onto `https://<host>` as upstream does

#### Scenario: Without an entry the upstream server starts
- **WHEN** an application is built without `entry`
- **THEN** the generated server starts through the upstream start-up module

#### Scenario: Missing entry fails the build
- **WHEN** `entry` names a file that does not exist and the application is built
- **THEN** the build fails with an error that names the missing path
