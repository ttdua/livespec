# livespec workbench — overview (DRAFT, not yet approved)

Status: draft for review. Once approved, this content moves into OpenSpec
(`openspec/changes/...` and then `openspec/specs/`). Until then nothing here is
binding.

Related drafts:

- [01-workflow.md](01-workflow.md) — the workflow, phase by phase (needs review)
- [02-capability-map.md](02-capability-map.md) — modules, build order, first slice

## Intent

pi-livespec keeps a coding agent on a spec-driven workflow, but every human
interaction (gate approvals, questions, stuck reports, amendments) goes through
forge comments, reactions and `/livespec …` commands, and the machine state lives
in a git ledger (`refs/livespec/<issue>`). In practice this is hard to review
and hard to operate:

- reviewing a gate through a comment thread and a reaction is clumsy;
- state is split across the issue body, comments and the ledger;
- the git ledger is fragile (sync, divergence, guards around refs).

The workbench replaces pi-livespec with one local application where the user
manages every project, change and document of the livespec workflow, answers
every human request on a dedicated screen, and talks to an orchestrator agent
in one chat per project. It borrows the orchestrator/worker model and the
"least human attention" principle from DeepSeek's dsh-superagent.

## Goals

- One place to work: projects, changes (board), documents, human requests,
  agent activity and chat.
- Each kind of human request has its own complete, friendly review screen.
- The workflow is enforced by the application, not by agent goodwill: agents can
  only ask; only the human answers; evidence is collected by the application.
- Use the default coding agent with as little per-agent setup as possible,
  through ACP; pi is the default and first-class agent.
- Light enough to run many workers at once.
- Forge stays a normal project surface: standard pull request descriptions,
  review comments on pull requests, triage comments on issues.

## Non-goals (v1)

- Multi-user, remote access, authentication and roles.
- GitLab (the `Forge` port allows it later).
- Initiatives (several linked changes) and discovered dependencies from
  pi-livespec; they come after the single-change flow works.
- Running the agents on remote machines.
- Backward compatibility with pi-livespec data (git ledger, issue bodies).

## Anti-goals

- An agent that floods issues and pull requests with comments.
- An orchestrator that edits code or runs shell commands itself.
- Approval by anything other than an explicit human action in the web UI.
- A dashboard full of healthy-state noise: the UI leads with what waits for the user.

## Decisions taken so far

| # | Decision | Reason |
|---|---|---|
| D1 | The workbench replaces pi-livespec. pi-livespec specs are a behavior reference only. | One source of truth; no git ledger. |
| D2 | SQLite (`bun:sqlite`) + Kysely is the source of truth for workflow state. | Light, one file, WAL; pi-durable shares the file. PGlite rejected: single connection, no pi-durable backend. |
| D3 | Living specs stay in the repository under `specs/`, edited on the change branch. | The spec delta is part of the pull request diff. |
| D4 | Forge (GitHub, Gitea) is an outbound surface: issues are input, PR description and review comments are output. No workflow state on the forge. | Normal project hygiene without coupling state to it. |
| D5 | Human requests are answered only in the web UI. | Proper review screens; no reactions or slash commands. |
| D6 | Orchestrator runs on pi-durable, one chat per project, with livespec tools only (no bash, edit, read). | Superagent model; the orchestrator cannot bypass the workflow. |
| D7 | Workers are coding agents reached over ACP, each started with a role and the tools of that role. | Default agents, no per-agent setup. |
| D8 | Workers never hold forge credentials; push and forge writes go only through application tools. | Replaces the pi-livespec guard for any agent. |
| D9 | One Bun binary (`bun build --compile`): SvelteKit (adapter-bun), domain, orchestrator, MCP server, worker pool. | One stack; the heavy part is the agent processes, not the coordinator. Pending spike. |
| D10 | pi is reached through a Rust `pi-acp`, rewritten from buzz-pi-acp: MCP via pi's built-in `registerMcpServer`, tool restriction via `--tools`. | Small, stable, low RAM per worker. |
| D11 | Single user on localhost. Binds `127.0.0.1`, checks `Host`/`Origin`, random token in the URL opened at start. Closing the browser does not stop the app. | Protects the local API from other pages and processes. |
| D13 | Vendor a thin fork of `@sveltejs/adapter-bun` (1.0.3) in the repo as `packages/adapter-bun`, adding an app-owned entry: the app's `main` parses argv, takes a single-instance lock, chooses the port, then starts `Bun.serve` with the adapter's `handler` and static routes, owns shutdown, and may add WebSocket routes. The fork keeps the upstream diff small so it can be rebased. | adapter-bun has no entry hook (spike used `instrumentation.server.ts` as a workaround) and its `envPrefix` guard rejects unknown variables. |
| D12 | Issues are picked by the user from a dialog in the project chat (open issues list); no polling. | Simple; the user decides what enters the workflow. |

## Approaches considered

**Where the state lives.**

- *Forge + git ledger as source of truth, web as another approver* — rejected:
  the ledger is the problem being solved.
- *Web-only state, forge only for pull requests* — partly kept: state is local,
  but issues and pull requests still behave like a normal project (D4).
- **Chosen:** SQLite holds state; the forge is a normal surface; specs in repo.

**Runtime shape.**

- *Rust daemon (runtime + worker pool) + Bun web app* — rejected: pi-durable and
  the existing livespec logic are TypeScript; two processes to supervise.
- **Chosen:** one Bun binary; only the per-worker ACP adapter for pi is Rust.

**How the human answers.**

- *Forward pi's `extension_ui_request` as ACP elicitation* — rejected: select
  and input prompts cannot show the documents and context a review needs.
- **Chosen:** dedicated review screens, backed by domain request records.

**Database.** SQLite chosen over PGlite (see D2).

## Architecture

```text
livespec (one binary, bun build --compile)
├─ daemon        start in background, open browser at http://127.0.0.1:<port>/?t=<token>
├─ web (SvelteKit, adapter-bun)
│   board · documents · review screens · project chat with dialogs
├─ domain (DDD)  Project · Change · Request · Unit · Finding · ...
│   application services, repository ports
├─ infra
│   ├─ Kysely + bun:sqlite   (one file; pi-durable tables prefixed pi_)
│   ├─ forge adapters        GitHub (gh token) · Gitea (REST)
│   ├─ git                   worktrees, branches, guarded push
│   └─ verify runner         runs a unit's Verify command, records receipts
├─ orchestrator (pi-durable)  one conversation per project; livespec tools only
├─ livespec MCP server        role-scoped tool sets, served over HTTP on localhost
└─ worker pool                ACP client; concurrency limit; restart and resume
        │ ACP over stdio, one process per worker session
        ▼
   pi-acp (Rust) → pi --mode rpc --tools <role tools>
   other ACP agents (claude-code-acp, codex-acp, ...)
```

How a worker gets livespec tools: the pool sends `session/new` with
`mcpServers: [{ name: "livespec", ... }]` and a per-session token that binds the
connection to one change, one role and one task. The MCP server serves only the
tools of that role and refuses anything outside the bound change.

## Constraints

- macOS and Linux; Bun ≥ 1.4.
- pi ≥ 1.8 for workers; pi-durable is experimental, so its version is pinned and
  wrapped behind an orchestrator port.
- Coding standards: `coding-standards`, `ddd-standards`, `svelte-coding-standards`.
- Public repository: code, docs and commits in English.

## Open points (to settle while reviewing)

See the "Open questions" section at the end of [01-workflow.md](01-workflow.md).
