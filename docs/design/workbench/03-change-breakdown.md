---
title: livespec workbench — change breakdown
summary: The modules split into 55 OpenSpec changes, one GitHub issue each, with dependencies and parallel waves.
---

Status: **approved design reference** (2026-12-06, revised 2026-12-07: D29–D31). Each OpenSpec change cites the sections it implements.
(`openspec/changes/<id>`, pi-superspec) and one GitHub issue on
`ttdua/livespec`, a sub-issue of its module's parent issue, with "blocked by"
links for its dependencies.

**How parallel work stays unblocked:** `domain-contracts` defines the shared
types, the ports (forge, git, verify, decider, agent session, usage, clock,
events) and in-memory fakes. Most changes depend only on it and on the store,
and build and test against the fakes, so they do not wait for the real
adapters. A dependency is listed only where a change needs another change's
real behavior.

## Waves

A change can start when every change it depends on is merged. Changes in the
same wave are independent of each other.

- **Wave 0** (2): `repo-scaffold`, `pi-acp`
- **Wave 1** (3): `adapter-bun-fork`, `sqlite-store`, `domain-contracts`
- **Wave 2** (2): `app-daemon`, `app-events`
- **Wave 3** (1): `app-config`
- **Wave 4** (2): `composition-root`, `app-config-settings-view`
- **Wave 5** (12): `observability`, `project-settings`, `durable-docs`, `inputs`, `references-search`, `repo-workspace`, `forge-accounts`, `model-pools`, `mcp-server`, `skill-library`, `usage-metrics`, `ui-shell-dialogs`
- **Wave 6** (17): `user-journeys`, `workflow-packs`, `verify-runner`, `specs-export`, `forge-github`, `forge-gitea`, `decider-rules`, `mcp-library`, `forge-accounts-remote-ready`, `repo-workspace-remote-ready`, `web-remote-platform`, `inputs-remote-ready`, `references-remote-ready`, `durable-docs-remote-ready`, `model-pools-remote-ready`, `usage-remote-ready`, `project-settings-remote-ready`
- **Wave 7** (5): `change-lifecycle`, `decider-system-one`, `role-prompts`, `session-pool`, `ui-shell-dialogs-remote-ready`
- **Wave 8** (7): `shaping`, `requests`, `ui-connections-projects`, `ui-specs-view`, `ui-settings-pools`, `ui-usage`, `ui-settings-library`
- **Wave 9** (6): `units-and-evidence`, `mcp-tools-shaping`, `orchestrator`, `ui-board`, `notifications`, `project-delete`
- **Wave 10** (3): `review-findings`, `ui-chat`, `ui-timelines`
- **Wave 11** (5): `mcp-tools-change`, `fix-loop`, `ship-and-merge`, `ui-request-frame`, `references-forge-items`
- **Wave 12** (6): `fix-without-spec-change`, `spec-init`, `ui-review-shaping-define`, `ui-review-plan-build`, `ui-review-new-dependency`, `ui-review-ship`

## Changes

### Module `foundation`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `repo-scaffold` | 0 | Bun workspace (apps/web, packages/*), TypeScript, test runner, lint, CI | — |
| `domain-contracts` | 1 | Shared ids and value types, ports (forge, git, verify, decider, agent session, usage, clock, events), domain event catalog, in-memory fakes | `repo-scaffold` |

### Module `app-shell`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `adapter-bun-fork` | 1 | Vendored fork of @sveltejs/adapter-bun with an app-owned entry | `repo-scaffold` |
| `app-daemon` | 2 | Entry: argv, single instance, port, Host/Origin checks, browser open, app data dir, shutdown | `adapter-bun-fork` |
| `sqlite-store` | 1 | Kysely on bun:sqlite, migrations, transactions, shared file with pi-durable, effects outbox (store first, act after) with retries | `repo-scaffold` |
| `app-config` | 3 | Typed AppConfig from argv, env, config.toml and defaults; validation with field paths; atomic 0600 writes for the settings page | `app-daemon` |
| `composition-root` | 4 | In-house typed DI container with app, project, change and request scopes; one composition root; Logger and Tracer ports with local file logs | `app-config`, `sqlite-store`, `domain-contracts` |
| `observability` | 5 | Sentry SDKs in daemon, browser and pi-acp, on when a DSN is set (Rustrak); traces across ACP, scrubbing | `composition-root`, `pi-acp` |

### Module `workflow-core`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `project-settings` | 5 | Project aggregate, connection binding, project and app settings | `sqlite-store`, `domain-contracts`, `composition-root` |
| `durable-docs` | 5 | Versioned doc records, draft deltas, validator, deterministic renderer, spec locks | `sqlite-store`, `domain-contracts`, `composition-root` |
| `change-lifecycle` | 7 | Change aggregate: flow pack, phases, start/pause/interrupt/abandon, derived status, priority, dependencies, unique names, scope rule | `project-settings`, `workflow-packs` |
| `shaping` | 8 | Shaping aggregate: sources, findings, brief, approval creating changes | `change-lifecycle` |
| `requests` | 8 | Request aggregate for every kind: required context, options and consequences, staleness, drafts, answers and their effects | `change-lifecycle` |
| `units-and-evidence` | 9 | Units, plan lock, build mode per unit, red/green receipts, verify-red-on-base, unit status, fix-loop budget, amendments | `change-lifecycle`, `requests` |
| `review-findings` | 10 | Review rounds, findings, routing, verifier verdicts, caps, review-clean | `units-and-evidence` |
| `inputs` | 5 | Per-session Input queue: classes, order, delivered/read, idempotency; routing records | `sqlite-store`, `domain-contracts`, `composition-root` |
| `references-search` | 5 | Reference format with versions; FTS5 trigram index fed by domain events; fuzzy search | `sqlite-store`, `domain-contracts`, `composition-root` |
| `references-forge-items` | 11 | Stored copies of referred-to issues and pull requests, refreshed while shown; `getItems` on the forge port; their item source for the reference index | `forge-github`, `forge-gitea`, `references-search`, `requests`, `mcp-server`, `ui-chat` |

### Module `repo-git`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `repo-workspace` | 5 | Clone to ~/ls_projects, pushurl guard, change and unit worktrees, unit merge, main fast-forward, cleanup, guarded push | `domain-contracts`, `composition-root` |
| `verify-runner` | 6 | Run Verify in a worktree or a temporary worktree on base; background, timeout, redacted tail | `repo-workspace` |
| `specs-export` | 6 | Render durable docs plus delta into specs/ and commit on the change branch | `durable-docs`, `repo-workspace` |

### Module `forge`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `forge-accounts` | 5 | gh/tea accounts, token on demand, scope check with fix commands, marker line | `domain-contracts`, `composition-root` |
| `forge-github` | 6 | GitHub adapter: repos, issues (search, create, label, comment, close), PR, CI checks, squash merge | `forge-accounts` |
| `forge-gitea` | 6 | Gitea adapter, same surface as GitHub | `forge-accounts` |

### Module `decider`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `model-pools` | 5 | Orchestrator and worker pools, ACP agent registry and model discovery, concurrency limits, tier/tags/traits, pi registry traits | `sqlite-store`, `domain-contracts`, `composition-root` |
| `decider-rules` | 6 | Work profiles, fit, rules for model, effort, build mode and tier mix (fallback) | `model-pools` |
| `decider-system-one` | 7 | Decider list (Jev and compatible), strategies, answer validation, records, model scoring | `decider-rules` |

### Module `agents`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `pi-acp` | 0 | Rust ACP adapter for pi, rewritten from buzz-pi-acp | — |
| `mcp-server` | 5 | MCP over HTTP on localhost, session token binding, role tool-set registry, state validation | `domain-contracts`, `composition-root` |
| `mcp-tools-shaping` | 9 | Shaping agent tools and shared read tools | `mcp-server`, `shaping`, `references-search` |
| `mcp-tools-change` | 11 | Main agent and subagent tools: spec delta, plan, units, requests, dispatch, findings, ship | `mcp-server`, `units-and-evidence`, `review-findings`, `durable-docs` |
| `role-prompts` | 7 | Role prompts with stable prefixes, protocol, skills per role and phase, routing and shaping skills | `domain-contracts`, `workflow-packs` |

### Module `session-pool`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `session-pool` | 7 | ACP client: spawn, create via decider, slots, Input delivery by steer, effort changes, resume, interrupt, usage capture, cache rules | `inputs`, `model-pools`, `mcp-server`, `skill-library`, `mcp-library` |
| `fix-loop` | 11 | Fix rounds: resume 1-3, fresh higher tier at 4, max at 5, Stuck; subagent dispatch for build and review | `session-pool`, `units-and-evidence`, `review-findings` |

### Module `orchestrator`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `orchestrator` | 9 | pi-durable harness, one conversation per project, routing tool, chat messages | `inputs`, `model-pools`, `shaping`, `change-lifecycle`, `role-prompts` |

### Module `usage`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `usage-metrics` | 5 | Per-step usage records, prices with overrides and aliases, aggregates, workflow metrics, retention | `sqlite-store`, `domain-contracts`, `composition-root` |

### Module `flows`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `ship-and-merge` | 11 | Push, PR, CI watch, squash merge, post-merge (doc version, issues, cleanup, main fast-forward, dependents ready) | `specs-export`, `forge-github`, `review-findings`, `repo-workspace` |
| `fix-without-spec-change` | 12 | Change kind with no durable-doc delta, no size limit | `ship-and-merge` |
| `spec-init` | 12 | spec-init change kind and template, repeatable, one open per project | `durable-docs`, `change-lifecycle`, `mcp-tools-change` |

### Module `web-ui`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `ui-shell-dialogs` | 5 | Layout, two-panel dialog stack, breadcrumb, deep links, SSE, design system | `app-daemon`, `composition-root` |
| `user-journeys` | 6 | e2e Army user-journey harness, journeys of the shell scenarios, CI replay gate, rule for later ui-* changes | `ui-shell-dialogs` |
| `ui-connections-projects` | 8 | Connections, add project, project list | `ui-shell-dialogs`, `project-settings`, `forge-accounts`, `repo-workspace`, `forge-accounts-remote-ready`, `repo-workspace-remote-ready`, `ui-shell-dialogs-remote-ready`, `user-journeys` |
| `ui-board` | 9 | Shapings and Changes lists grouped by status and phase | `ui-shell-dialogs`, `shaping`, `change-lifecycle`, `ui-shell-dialogs-remote-ready`, `user-journeys` |
| `ui-chat` | 10 | Chat dialog, widgets, @ references, routing display | `ui-shell-dialogs`, `references-search`, `orchestrator`, `inputs-remote-ready`, `references-remote-ready`, `ui-shell-dialogs-remote-ready`, `user-journeys` |
| `ui-request-frame` | 11 | Common request frame, request dialog kind and the Question dialog | `ui-shell-dialogs`, `requests`, `ui-chat`, `ui-shell-dialogs-remote-ready`, `user-journeys` |
| `ui-review-shaping-define` | 12 | Shaping review and Define gate dialogs | `ui-request-frame`, `ui-shell-dialogs`, `requests`, `shaping`, `durable-docs`, `durable-docs-remote-ready`, `ui-shell-dialogs-remote-ready`, `user-journeys` |
| `ui-review-plan-build` | 12 | Plan gate, stuck, amendment, scope decision and unit dialogs | `ui-request-frame`, `ui-shell-dialogs`, `requests`, `units-and-evidence`, `ui-shell-dialogs-remote-ready`, `user-journeys` |
| `ui-review-new-dependency` | 12 | New dependency dialog with the dependency graph before and after | `ui-request-frame`, `mcp-tools-change`, `user-journeys` |
| `ui-review-ship` | 12 | Ship gate dialog and merge | `ui-request-frame`, `ui-shell-dialogs`, `requests`, `review-findings`, `ship-and-merge`, `ui-shell-dialogs-remote-ready`, `user-journeys` |
| `ui-finding-dialog` (#429) | next | Dialog for a review finding, opened from its chips | `ui-request-frame` |
| `ui-timelines` | 10 | Change and Shaping timelines, live session activity, pause and interrupt | `ui-shell-dialogs`, `change-lifecycle`, `session-pool`, `inputs-remote-ready`, `ui-shell-dialogs-remote-ready`, `user-journeys`, `shaping`, `units-and-evidence`, `ui-usage` |
| `ui-specs-view` | 8 | Specs view of the durable docs | `ui-shell-dialogs`, `durable-docs`, `durable-docs-remote-ready`, `ui-shell-dialogs-remote-ready`, `user-journeys` |
| `ui-settings-pools` | 8 | Pools, models, deciders settings | `ui-shell-dialogs`, `decider-system-one`, `model-pools-remote-ready`, `ui-shell-dialogs-remote-ready`, `user-journeys` |
| `ui-usage` | 8 | Usage page and cost in the change dialog | `ui-shell-dialogs`, `usage-metrics`, `usage-remote-ready`, `ui-shell-dialogs-remote-ready`, `user-journeys` |
| `notifications` | 9 | Desktop notifications and tab badge | `requests`, `app-daemon`, `user-journeys` |
| `ui-settings-library` | 8 | Settings for workflow packs, skills and MCP servers, app and project level; app settings page editing config.toml (telemetry DSN, log level) | `ui-shell-dialogs`, `workflow-packs`, `skill-library`, `mcp-library`, `app-config`, `app-config-settings-view`, `project-settings-remote-ready`, `ui-shell-dialogs-remote-ready`, `user-journeys` |
| `project-delete` | 9 | Delete a project from the project settings | `project-settings`, `repo-workspace`, `change-lifecycle`, `ui-settings-library`, `ui-connections-projects`, `user-journeys` |

### Module `platform`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `workflow-packs` | 6 | Pack format and loader: phases with phase kinds, gates, checks, loops, skills per role and phase, subagent policy; immutable pack versions; bundled agent-skills pack; project pack setting; pack pinned at Start | `sqlite-store`, `domain-contracts`, `composition-root`, `project-settings` |
| `skill-library` | 5 | App-level skill library: import from a git repository or a folder, versions, update from source, on by default with per-project disable; per-session skill set and delivery (flag, project-dir, inline), delivery records | `sqlite-store`, `domain-contracts`, `composition-root` |
| `mcp-library` | 6 | App-level MCP server library, per-project opt-in with roles and phases, env values from the user's environment or keychain, start check and tool listing; runtime tool deny list | `project-settings` |

### Module `remote-functions`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `web-remote-platform` | 6 | Live stream idle timeout and heartbeat, guard tests, remote tracing, remote file structure test | `ui-shell-dialogs`, `observability` |
| `app-config-settings-view` | 4 | Settings view of AppConfig with sources and redacted secrets; field-mapped write issues | `app-config` |
| `app-events` | 2 | App-level domain events (no project) on the EventBus, published after commit | `domain-contracts`, `sqlite-store` |
| `inputs-remote-ready` | 6 | List reads and live events for Inputs and routing records | `inputs` |
| `references-remote-ready` | 6 | Resolve many references and the chips of many texts at once | `references-search` |
| `durable-docs-remote-ready` | 6 | Open deltas in one read; delta, lock and version events | `durable-docs` |
| `project-settings-remote-ready` | 6 | Publish app settings changes | `project-settings`, `app-events` |
| `repo-workspace-remote-ready` | 6 | Clone with progress events and cancel | `repo-workspace` |
| `forge-accounts-remote-ready` | 6 | Stored scope reports, bounded check of all connections, connection events | `forge-accounts`, `app-events` |
| `model-pools-remote-ready` | 6 | Publish pool changes | `model-pools`, `app-events` |
| `usage-remote-ready` | 6 | Usage of many changes in one read, field issues, usage settings event | `usage-metrics`, `app-events` |
| `ui-shell-dialogs-remote-ready` | 7 | Align the merged shell and dialogs with the remote functions rules | `ui-shell-dialogs`, `web-remote-platform`, `user-journeys` |

