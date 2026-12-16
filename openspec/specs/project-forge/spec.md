# project-forge Specification

## Purpose

TBD

## Requirements

### Requirement: Project forge from the project's connection
The web application's `projects` feature SHALL provide a project forge implementing the `ProjectForge` port of `@livespec/mcp`. For a project id it SHALL read the project and the connection named by its `connection` setting, build the forge port with the GitHub or Gitea factory of the connection's forge kind, and answer that port with the project's repository (`host`, `owner`, `name`). It MUST resolve again at every call, without a cache.

#### Scenario: Connected GitHub project
- **WHEN** project `p1` has repository `github.com/acme/api` and `connection` `github:github.com:octo`, that connection is connected, and its forge is asked for `p1`
- **THEN** the answer is the forge port built by the GitHub factory for that connection, with repository `{ host: "github.com", owner: "acme", name: "api" }`

#### Scenario: Connected Gitea project
- **WHEN** a project's repository is on Gitea host `git.example` and its connection is a connected Gitea connection on `git.example`
- **THEN** the answer is the forge port built by the Gitea factory for that connection

#### Scenario: Changed connection applies at the next call
- **WHEN** a project's forge was resolved, its `connection` setting is changed to another connected connection on the same host, and its forge is asked for again
- **THEN** the second answer is built for the new connection

### Requirement: The connection must serve the project's repository
A connection SHALL serve a project only when its forge kind and its host equal those of the project's repository. When the project's connection cannot be read (any failure of the forge connections, such as an unknown reference), or does not serve the project, the project forge MUST answer `unavailable` with a message that names the connection reference and, for a mismatch, both forge kinds and hosts, without calling a factory.

#### Scenario: Connection not connected
- **WHEN** a project's `connection` is `github:github.com:gone` and no such connection is stored
- **THEN** the answer is `unavailable` and the message names `github:github.com:gone`

#### Scenario: Connection on another host
- **WHEN** a project's repository is on `github.com` and its connection is a connected GitHub connection on `ghe.example`
- **THEN** the answer is `unavailable`, the message names `github:github.com` and `github:ghe.example`, and no factory is called

#### Scenario: Connection of another forge kind
- **WHEN** a project's repository is on GitHub host `github.com` and its connection is a Gitea connection on `github.com`
- **THEN** the answer is `unavailable` and no factory is called

### Requirement: Project forge failures are values
An unknown project MUST be answered `not-found`, and a factory failure MUST be answered with the factory's forge error code and message. The project forge MUST NOT throw for any outcome, and every message it composes itself MUST name only project ids, connection references, forge kinds and hosts, never a token or a forge body.

#### Scenario: Unknown project
- **WHEN** the forge is asked for a project id that the project service does not know
- **THEN** the answer is `not-found`

#### Scenario: Factory failure keeps its code
- **WHEN** a project's connection is a connected Gitea connection whose factory answers `invalid` (no base URL)
- **THEN** the answer is `invalid`

#### Scenario: Composed messages name only references and hosts
- **WHEN** the project forge answers an unknown project, a connection that is not connected, and a connection on another host
- **THEN** each message is exactly `project <id> not found`, `the project's connection <ref> is not connected`, and `connection <ref> serves <forge>:<host>, not the project's <forge>:<host>`
