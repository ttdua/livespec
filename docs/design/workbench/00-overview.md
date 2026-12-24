---
title: livespec workbench — overview
summary: Intent, goals, decisions and architecture of the local web workbench that replaces pi-livespec.
---

Status: **approved design reference** (2026-12-06). Each OpenSpec change cites the sections it implements.
(`openspec/changes/...`, then `openspec/specs/`). Until then nothing here is
binding.

| File | Content |
|---|---|
| this file | intent, goals, decisions, architecture |
| [01-workflow.md](01-workflow.md) | the complete workflow (**review this first**) |
| [02-capability-map.md](02-capability-map.md) | modules, build order, first slice |
| [10-user-and-web-ui.md](10-user-and-web-ui.md) | details: how the user works with the web UI |
| [20-agents.md](20-agents.md) | details: agents, routing, Inputs, Shaping; reference notes on pi-livespec and dsh-superagent |

## Intent

pi-livespec keeps a coding agent on a spec-driven workflow, but every human
interaction (gates, questions, stuck reports) goes through forge comments,
reactions and `/livespec` commands, and machine state lives in a git ledger.
Reviewing a gate through a comment thread is clumsy, state is split across the
issue body, comments and the ledger, and the ledger is fragile.

The workbench replaces pi-livespec with one local application: the user manages
projects, Shapings and changes, answers every request on a dedicated screen,
and talks to an orchestrator agent in one chat per project. It borrows the
orchestrator/worker model, non-blocking execution and the "least human
attention" principle from DeepSeek's dsh-superagent.

## Goals

- One place to work: projects, Shapings, changes, durable docs, requests, agent
  activity and chat.
- Every kind of human request has its own complete, friendly review screen.
- The workflow is enforced by the application; agents can only ask.
- Use the default coding agent through ACP with little per-agent setup; pi first.
- Light enough to run many agent sessions at once.
- Forge stays a normal project surface: issues as input, the change's PR as
  output, with standard descriptions and review comments.

## Non-goals (v1)

- Multi-user, remote access, authentication and roles.
- GitLab (the `Forge` port allows it later).
- PRs whose code comes from third parties as inputs.
- A separate agent account or GitHub App.
- Backward compatibility with pi-livespec data.

## Anti-goals

- An agent that floods issues and PRs with comments.
- An orchestrator that edits code, runs commands, plans or rewrites requests.
- Approval by anything other than the user's click in the web UI.
- A UI full of healthy-state noise.

## Decisions

| # | Decision | Reason |
|---|---|---|
| D1 | The workbench replaces pi-livespec; its specs are a behavior reference only. | One source of truth; no git ledger. |
| D2 | SQLite (`bun:sqlite`) + Kysely holds all workflow state. | Light, one file, WAL; pi-durable shares the file. PGlite rejected (single connection, no pi-durable backend). |
| D3 | ~~Living specs in the repository~~ → **Durable docs are versioned records in SQLite; `specs/` is an export** rendered on every push, so the PR shows the spec diff. | Agents cannot write malformed specs; no parse step trusted for state. |
| D4 | Forge is a surface: issues are inputs, the change's PR is output; no workflow state on the forge. | Normal project hygiene without coupling state to it. |
| D5 | Human requests are answered only in the web UI, one screen per kind. | Proper review screens; no reactions or slash commands. |
| D6 | One orchestrator per project on pi-durable, with a model from the **orchestrator pool**; livespec tools only; it writes every chat message to the user. | Superagent model; cannot bypass the workflow. |
| D7 | Worker agents are coding agents over ACP from the **worker pool**; each session runs with the tools of its role. | Default agents, no per-agent setup. |
| D8 | Agents never hold forge credentials or push; clones get an unusable `pushurl`; only the application pushes. | Simple; nothing installed on the machine. |
| D9 | One Bun binary (`bun build --compile`): SvelteKit, domain, orchestrator, MCP server, session pool. | Spike passed: ~86 MB, ~150 ms start, ~45 MB RSS idle. |
| D10 | pi reached through a Rust `pi-acp` rewritten from buzz-pi-acp (pi's `registerMcpServer`, `--tools`). | Small and stable per session. |
| D11 | Single user on loopback; `Host`/`Origin` checks only; no browser token. | Blocks foreign web pages; restarts, bookmarks and non-browser clients keep working. |
| D12 | Forge accounts come from `gh` / `tea` logins chosen by the user; tokens are read when needed, never stored; scopes are checked with fix instructions. | No token management in the app. |
| D13 | Vendored thin fork of `@sveltejs/adapter-bun` with an app-owned entry. | No entry hook upstream; `envPrefix` guard. |
| D14 | Projects are cloned to `$HOME/ls_projects/<owner>/<repo>`; one worktree per change. | The app owns its checkouts. |
| D15 | **Shaping** precedes changes; issues and ideas never become changes directly. | Investigate, verify and discuss before committing to work. |
| D16 | One **main agent session per change** does define and plan itself; build inline or via subagents (build mode); review always by independent subagents. | Keeps the core of the change in one context, as pi-livespec. |
| D17 | Changes are created not started; the user presses Start. | The user decides what runs. |
| D18 | Non-blocking execution: requests do not stop agents; everything arriving later is a stored Input delivered at the next step. | dsh-superagent model; a restart loses nothing. |
| D19 | Single-user workflow: review happens in the review phase; the PR is the ship step for CI and merge; merge in the app, always squash, gated on CI when CI exists. | The user stays in one place. |
| D20 | All forge writes use the user's account with a fixed marker line added by the app. | No extra account in v1. |
| D21 | Code decides what has one correct answer; agents decide what needs judgement, by role skills, through tools that validate against state. | Judgement can be wrong but never unsafe. |
| D22 | Every interaction is a two-panel dialog (main + related); related items open their own dialogs on top; the chat is a dialog too. | Never lose the request being answered. |
| D23 | Requests must carry their context (ask, why now, origin, evidence, consequences); the application refuses incomplete ones. | The user never searches for information. |
| D24 | Models are chosen per session creation by a global **decider list** (Jev and compatible deciders, then rules as fallback only); tier rates models, effort rates work (ceiling `xhigh`); mode is a per-project target tier mix; frontier is a per-project switch. | Cost control without hard-coding models. |
| D25 | Fix loop of 5 rounds per unit: a new session in round 1, resumed in 2–3, a fresh session on a higher tier at 4, `max` effort at 5, then Stuck. | Superpowers' fix loop with escalation. |
| D26 | One worktree per change and one per implemented unit, merged back and removed when done. | Isolation without lanes. |
| D27 | Sessions keep the prompt cache: stable prefix, appended Inputs, resume over recreate, effort changes only on models not flagged as losing it. | Cache misses dominate cost. |
| D28 | Initialising or regenerating durable docs is a `spec-init` change; fixes that change no durable doc have no size limit. | One flow for everything. |
| D29 | **Bootstrap config** is one typed `AppConfig`, read once at start from argv > env > `<data dir>/config.toml` > defaults; the user edits it in app settings, changes apply after a restart. Only the composition root reads it; domain settings stay in SQLite. | No runtime config scattered across modules; it is needed before the database opens. |
| D30 | A small in-house typed **DI container** (`@livespec/di`, no decorators) with app, project, change and request scopes; one composition root binds ports to adapters. | Works with `bun build --compile` and svelte-check; domain code never sees the container. |
| D31 | **Observability** through the official Sentry SDKs (daemon, browser, pi-acp) sent to a Sentry-protocol server such as self-hosted Rustrak; on only when a DSN is set in `config.toml`; payloads scrubbed; local file logs always on. | Errors, traces, performance and logs in one place, no vendor lock, nothing leaves the machine by default. |

## Architecture

```text
livespec (one binary)
├─ daemon        background; opens http://127.0.0.1:<port>/; single instance
├─ composition   AppConfig (argv, env, config.toml) → DI container → adapters
├─ telemetry     Sentry SDKs → Rustrak when a DSN is set; local file logs
├─ web (SvelteKit, forked adapter-bun)
│   Shapings · Changes · Chat · Specs · review screens · notifications
├─ domain (DDD)  Project · Shaping · Change · Request · Unit · Input · Doc records ...
├─ infra
│   ├─ Kysely + bun:sqlite        one file; pi-durable tables prefixed pi_
│   ├─ forge adapters             GitHub / Gitea, tokens from gh / tea
│   ├─ git                        clones, worktrees, guarded push
│   ├─ verify runner              runs Verify in the background, records receipts
│   └─ specs exporter             renders durable docs into specs/ on push
├─ orchestrator (pi-durable)      one conversation per project; model from the orchestrator pool
├─ livespec MCP server            tool sets per role, bound to a session token
├─ decider                        decider list (Jev, compatible deciders) → rules fallback
└─ session pool                   ACP client; worker pool; slots; Inputs; cache; resume after restart
        │ ACP over stdio
        ▼
   shaping agent · change main agent · subagents
   pi-acp (Rust) → pi --mode rpc --tools <role>   |   other ACP agents
```

## Constraints

- macOS and Linux; Bun ≥ 1.4.
- pi ≥ 1.8; pi-durable is experimental, so it is pinned and wrapped behind a port.
- Coding standards: `coding-standards`, `ddd-standards`, `svelte-coding-standards`.
- Public repository: code, docs and commits in English.

## Open points

- Slot counts and limits (settle in the session pool).
- The list in [01-workflow.md §11](01-workflow.md#11-calls-made-without-an-explicit-decision-please-check).
