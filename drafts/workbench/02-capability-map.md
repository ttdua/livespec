# livespec workbench — capability map (DRAFT)

Status: draft. Each module becomes one OpenSpec change (proposal → specs →
design → tasks) once the workflow draft is approved. Module ids are stable.

| Module id | Responsibility | Depends on |
|---|---|---|
| `app-shell` | binary entry, daemon start, browser open, localhost token and `Host`/`Origin` checks, settings, SQLite + migrations, packaging | — |
| `workflow-core` | domain: Project, Change, Phase, flow pack, Shaping, Request (shaping review, gate, question, stuck, amendment, scope decision, new dependency), Input, Unit, Receipt, Finding; application services; repository ports | app-shell |
| `repo-git` | worktrees per change, branches, guarded push, `Verify` runner and receipts, spec parsing and validation of `specs/` | workflow-core |
| `forge` | `Forge` port; GitHub and Gitea adapters: open issues, comments, labels, PR create/update/ready, review comments, checks, merge state | workflow-core |
| `livespec-mcp` | MCP server over HTTP on localhost; role-scoped tool sets bound to a session token (orchestrator, scout, author, implementer, reviewer, verifier) | workflow-core, repo-git, forge |
| `pi-acp` | Rust ACP adapter for pi from buzz-pi-acp: `registerMcpServer` bridge extension, `--tools` per role, session resume | — (separate binary) |
| `worker-pool` | ACP client, spawn and supervise agent sessions (shaping, main, subagents), concurrency limit, task packets, event stream to the UI, crash recovery | livespec-mcp, pi-acp |
| `orchestrator` | pi-durable harness on the shared SQLite file, one conversation per project, livespec tools only, dispatch through worker-pool | livespec-mcp, worker-pool |
| `web-ui` | board, change page, document reader, review screens, project chat with dialogs (issues, PR, requests), worker activity | all above |

Build order:

```text
app-shell → workflow-core → repo-git, forge → livespec-mcp → pi-acp, worker-pool → orchestrator → web-ui
```

## First vertical slice

Thin pieces of every module, end to end:

1. Add a project (local repo with a GitHub or Gitea `origin`).
2. Project chat; open the Issues dialog; send one issue.
3. Orchestrator opens a Shaping; the shaping agent (pi through pi-acp)
   investigates and discusses with the user in the Shaping thread.
4. Shaping review → user approves one new change.
5. Change created not started; comment + label `livespec:<name>` on the issue.
6. User presses Start; the change's main agent writes the proposal and the spec
   delta (records).
7. User reviews the **Define gate** screen and approves or requests changes.

Out of the slice: plan, build, review, ship, small-fix lane, parallel lanes.

## Spike before specs

A throwaway spike checks the packaging risk of D9: one `bun build --compile`
binary containing SvelteKit (adapter-bun), Kysely on `bun:sqlite`, pi-durable on
the same file, a browser-opening daemon and child-process spawning. Result in
`spike/bun-binary:SPIKE-REPORT.md`.
