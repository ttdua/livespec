---
title: livespec workbench — capability map
summary: Modules of the workbench, their dependencies, build order and the first vertical slice; each module becomes one OpenSpec change.
---

Status: **approved design reference** (2026-12-06). Each OpenSpec change cites the sections it implements.
approved workflow ([01-workflow.md](01-workflow.md)). Module ids are stable.

| Module id | Responsibility | Depends on |
|---|---|---|
| `app-shell` | binary entry (forked adapter-bun), daemon, single instance, browser open, localhost token and `Host`/`Origin` checks, app data dir, settings store, SQLite + migrations, packaging | — |
| `workflow-core` | domain: Project, Shaping, Change (phases, status, priority, dependencies, scope rule), Request kinds, Unit and fix loop, Receipt, Finding, Input, durable doc records and deltas, spec locks; application services; repository ports | app-shell |
| `repo-git` | clones under `$HOME/ls_projects`, change and unit worktrees, merge of unit into change, fast-forward of the main clone after merge, `pushurl` guard, guarded push, `Verify` runner and receipts, `specs/` export | workflow-core |
| `forge` | `Forge` port; GitHub and Gitea adapters with tokens from `gh` / `tea`; scope check with fix instructions; issues (list, search, create, label, comment, close), PR (create, CI status, squash merge); marker line | workflow-core |
| `livespec-mcp` | MCP server on localhost; tool sets per role (orchestrator, shaping, main, scout, implementer, reviewer, verifier) bound to a session token; every tool validates against state | workflow-core, repo-git, forge |
| `pi-acp` | Rust ACP adapter for pi rewritten from buzz-pi-acp: MCP through pi's `registerMcpServer`, `--tools` per role, model and `thought_level` config options, usage reporting, resume | — (separate binary) |
| `decider` | decider list (Jev and System One compatible deciders, `ordered` / `round-robin` / `random`), rules fallback; model, effort and build-mode decisions; model scoring (tier, tags, traits) | workflow-core |
| `session-pool` | ACP client; worker pool (agents, models, concurrency per agent and model); session creation through the decider; Input delivery (steer at next step, idempotent, delivered/read); effort changes; fix-loop escalation; resume after restart; prompt-cache rules; interrupt and stop | livespec-mcp, pi-acp, decider |
| `orchestrator` | pi-durable harness on the shared SQLite file, one conversation per project, model from the orchestrator pool, routing skill, chat messages to the user | livespec-mcp, session-pool |
| `usage` | per-step usage records (tokens, cache, cost, duration, decider), prices from pi's registry with overrides and aliases, aggregates and workflow metrics, retention | workflow-core, session-pool |
| `web-ui` | board (Shapings, Changes), two-panel dialog system and stack, chat dialog, review dialogs per request kind, change and Shaping timelines, Specs view, settings (connections, pools, deciders, projects), usage page, notifications | all above |

Build order:

```text
app-shell → workflow-core → repo-git, forge, decider → livespec-mcp → pi-acp, session-pool → orchestrator, usage → web-ui
```

`web-ui` grows with each module rather than at the end: every slice below
includes the screens it needs.

## First vertical slice

Thin pieces of every module, end to end, on one project:

1. Connect a GitHub account from `gh`; add a project (repo, orchestrator model);
   the clone lands in `$HOME/ls_projects`.
2. Open the chat dialog; send an idea; the orchestrator opens a Shaping.
3. The shaping agent (pi through pi-acp, model from the decider or rules)
   investigates, asks one question, writes the brief.
4. The user approves the Shaping review; one change is created, not started; an
   issue is created with the change's label.
5. The user presses Start; the main session writes the proposal and the spec
   delta (records).
6. The user reviews the **Define gate** dialog and approves or requests changes.

Out of the slice: plan, build, review, ship, fix without spec change, spec
init, usage page, Jev (rules only).

## Next slices (proposal)

| Slice | Adds |
|---|---|
| 2 | plan, Plan gate, build with unit worktrees and receipts, fix loop |
| 3 | review phase, Ship gate, PR, CI, merge, main clone update, issue close |
| 4 | fix without spec change; spec init; Specs view |
| 5 | decider list with Jev; model scoring; usage page and metrics |
