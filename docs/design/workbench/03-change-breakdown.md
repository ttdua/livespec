---
title: livespec workbench — change breakdown
summary: The modules split into 51 OpenSpec changes, one GitHub issue each, with dependencies and parallel waves.
---

Status: **approved design reference** (2026-12-06). Each OpenSpec change cites the sections it implements.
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
- **Wave 2** (12): `app-daemon`, `project-settings`, `durable-docs`, `workflow-packs`, `inputs`, `references-search`, `repo-workspace`, `forge-accounts`, `model-pools`, `mcp-server`, `skill-library`, `usage-metrics`
- **Wave 3** (9): `change-lifecycle`, `verify-runner`, `specs-export`, `forge-github`, `forge-gitea`, `decider-rules`, `role-prompts`, `mcp-library`, `ui-shell-dialogs`
- **Wave 4** (8): `shaping`, `requests`, `decider-system-one`, `session-pool`, `ui-connections-projects`, `ui-specs-view`, `ui-usage`, `ui-settings-library`
- **Wave 5** (8): `units-and-evidence`, `mcp-tools-shaping`, `orchestrator`, `ui-board`, `ui-review-shaping-define`, `ui-timelines`, `ui-settings-pools`, `notifications`
- **Wave 6** (3): `review-findings`, `ui-chat`, `ui-review-plan-build`
- **Wave 7** (3): `mcp-tools-change`, `fix-loop`, `ship-and-merge`
- **Wave 8** (3): `fix-without-spec-change`, `spec-init`, `ui-review-ship`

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
| `app-daemon` | 2 | Entry: argv, single instance, port, URL token, Host/Origin checks, browser open, app data dir, shutdown | `adapter-bun-fork` |
| `sqlite-store` | 1 | Kysely on bun:sqlite, migrations, transactions, shared file with pi-durable, effects outbox (store first, act after) with retries | `repo-scaffold` |

### Module `workflow-core`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `project-settings` | 2 | Project aggregate, connection binding, project and app settings | `sqlite-store`, `domain-contracts` |
| `durable-docs` | 2 | Versioned doc records, draft deltas, validator, deterministic renderer, spec locks | `sqlite-store`, `domain-contracts` |
| `change-lifecycle` | 3 | Change aggregate: flow pack, phases, start/pause/interrupt/abandon, derived status, priority, dependencies, unique names, scope rule | `project-settings`, `workflow-packs` |
| `shaping` | 4 | Shaping aggregate: sources, findings, brief, approval creating changes | `change-lifecycle` |
| `requests` | 4 | Request aggregate for every kind: required context, options and consequences, staleness, drafts, answers and their effects | `change-lifecycle` |
| `units-and-evidence` | 5 | Units, plan lock, build mode per unit, red/green receipts, verify-red-on-base, unit status, fix-loop budget, amendments | `change-lifecycle`, `requests` |
| `review-findings` | 6 | Review rounds, findings, routing, verifier verdicts, caps, review-clean | `units-and-evidence` |
| `inputs` | 2 | Per-session Input queue: classes, order, delivered/read, idempotency; routing records | `sqlite-store`, `domain-contracts` |
| `references-search` | 2 | Reference format with versions; FTS5 trigram index fed by domain events; fuzzy search | `sqlite-store`, `domain-contracts` |

### Module `repo-git`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `repo-workspace` | 2 | Clone to ~/ls_projects, pushurl guard, change and unit worktrees, unit merge, main fast-forward, cleanup, guarded push | `domain-contracts` |
| `verify-runner` | 3 | Run Verify in a worktree or a temporary worktree on base; background, timeout, redacted tail | `repo-workspace` |
| `specs-export` | 3 | Render durable docs plus delta into specs/ and commit on the change branch | `durable-docs`, `repo-workspace` |

### Module `forge`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `forge-accounts` | 2 | gh/tea accounts, token on demand, scope check with fix commands, marker line | `domain-contracts` |
| `forge-github` | 3 | GitHub adapter: repos, issues (search, create, label, comment, close), PR, CI checks, squash merge | `forge-accounts` |
| `forge-gitea` | 3 | Gitea adapter, same surface as GitHub | `forge-accounts` |

### Module `decider`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `model-pools` | 2 | Orchestrator and worker pools, ACP agent registry and model discovery, concurrency limits, tier/tags/traits, pi registry traits | `sqlite-store`, `domain-contracts` |
| `decider-rules` | 3 | Work profiles, fit, rules for model, effort, build mode and tier mix (fallback) | `model-pools` |
| `decider-system-one` | 4 | Decider list (Jev and compatible), strategies, answer validation, records, model scoring | `decider-rules` |

### Module `agents`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `pi-acp` | 0 | Rust ACP adapter for pi, rewritten from buzz-pi-acp | — |
| `mcp-server` | 2 | MCP over HTTP on localhost, session token binding, role tool-set registry, state validation | `domain-contracts` |
| `mcp-tools-shaping` | 5 | Shaping agent tools and shared read tools | `mcp-server`, `shaping`, `references-search` |
| `mcp-tools-change` | 7 | Main agent and subagent tools: spec delta, plan, units, requests, dispatch, findings, ship | `mcp-server`, `units-and-evidence`, `review-findings`, `durable-docs` |
| `role-prompts` | 3 | Role prompts with stable prefixes, protocol, skills per role and phase, routing and shaping skills | `domain-contracts`, `workflow-packs` |

### Module `session-pool`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `session-pool` | 4 | ACP client: spawn, create via decider, slots, Input delivery by steer, effort changes, resume, interrupt, usage capture, cache rules | `inputs`, `model-pools`, `mcp-server`, `skill-library`, `mcp-library` |
| `fix-loop` | 7 | Fix rounds: resume 1-3, fresh higher tier at 4, max at 5, Stuck; subagent dispatch for build and review | `session-pool`, `units-and-evidence`, `review-findings` |

### Module `orchestrator`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `orchestrator` | 5 | pi-durable harness, one conversation per project, routing tool, chat messages | `inputs`, `model-pools`, `shaping`, `change-lifecycle`, `role-prompts` |

### Module `usage`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `usage-metrics` | 2 | Per-step usage records, prices with overrides and aliases, aggregates, workflow metrics, retention | `sqlite-store`, `domain-contracts` |

### Module `flows`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `ship-and-merge` | 7 | Push, PR, CI watch, squash merge, post-merge (doc version, issues, cleanup, main fast-forward, dependents ready) | `specs-export`, `forge-github`, `review-findings`, `repo-workspace` |
| `fix-without-spec-change` | 8 | Change kind with no durable-doc delta, no size limit | `ship-and-merge` |
| `spec-init` | 8 | spec-init change kind and template, repeatable, one open per project | `durable-docs`, `change-lifecycle`, `mcp-tools-change` |

### Module `web-ui`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `ui-shell-dialogs` | 3 | Layout, two-panel dialog stack, breadcrumb, deep links, SSE, design system | `app-daemon` |
| `ui-connections-projects` | 4 | Connections, add project, project list | `ui-shell-dialogs`, `project-settings`, `forge-accounts`, `repo-workspace` |
| `ui-board` | 5 | Shapings and Changes lists grouped by status and phase | `ui-shell-dialogs`, `shaping`, `change-lifecycle` |
| `ui-chat` | 6 | Chat dialog, widgets, @ references, routing display | `ui-shell-dialogs`, `references-search`, `orchestrator` |
| `ui-review-shaping-define` | 5 | Shaping review and Define gate dialogs | `ui-shell-dialogs`, `requests`, `shaping`, `durable-docs` |
| `ui-review-plan-build` | 6 | Plan gate, question, stuck, amendment, new dependency, scope decision dialogs | `ui-shell-dialogs`, `requests`, `units-and-evidence` |
| `ui-review-ship` | 8 | Ship gate dialog and merge | `ui-shell-dialogs`, `requests`, `review-findings`, `ship-and-merge` |
| `ui-timelines` | 5 | Change and Shaping timelines, live session activity, pause and interrupt | `ui-shell-dialogs`, `change-lifecycle`, `session-pool` |
| `ui-specs-view` | 4 | Specs view of the durable docs | `ui-shell-dialogs`, `durable-docs` |
| `ui-settings-pools` | 5 | Pools, models, deciders settings | `ui-shell-dialogs`, `decider-system-one` |
| `ui-usage` | 4 | Usage page and cost in the change dialog | `ui-shell-dialogs`, `usage-metrics` |
| `notifications` | 5 | Desktop notifications and tab badge | `requests`, `app-daemon` |
| `ui-settings-library` | 4 | Settings for workflow packs, skills and MCP servers, app and project level | `ui-shell-dialogs`, `workflow-packs`, `skill-library`, `mcp-library` |

### Module `platform`

| Change | Wave | Scope | Depends on |
|---|---|---|---|
| `workflow-packs` | 2 | Pack format and loader: phases with phase kinds, gates, checks, loops, skills per role and phase, subagent policy; immutable pack versions; bundled agent-skills pack; project pack setting; pack pinned at Start | `sqlite-store`, `domain-contracts` |
| `skill-library` | 2 | App-level skill library: import from git, URL or folder, versions, update from source, on by default with per-project disable; per-session skill set and delivery (flag, project-dir, inline), delivery records | `sqlite-store`, `domain-contracts` |
| `mcp-library` | 3 | App-level MCP server library, per-project opt-in with roles and phases, env values from the user's environment or keychain, start check and tool listing; runtime tool deny list | `project-settings` |

