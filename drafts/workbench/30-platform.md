---
title: livespec workbench — platform
summary: Tech stack, livespec tools per session, workflow packs that a project can switch, bundled skills delivered to every agent runtime, and the rule against tools that need a UI.
---

Status: **proposal, being discussed** (2026-12-06).

## 1. Tech stack

| Area | Choice | Notes |
|---|---|---|
| Runtime | Bun ≥ 1.4, one binary (`bun build --compile`) | spike passed |
| Language | TypeScript (strict) | the same compiler line as pi-livespec |
| Web | SvelteKit 3, Svelte 5 (runes, async, remote functions), forked `@sveltejs/adapter-bun` | spike: `$lib` → `#lib`, `kysely/migration` |
| UI kit | shadcn-svelte + Tailwind CSS 4 | dialogs, tables, forms |
| Validation | Valibot (Standard Schema, accepted by remote functions) | one schema per tool argument and form |
| Database | SQLite (`bun:sqlite`) + Kysely 0.29 + `kysely-bun-sqlite-dialect`; FTS5 trigram | WAL, one file |
| Orchestrator | `@earendil-works/pi-durable`, `chord`, `pi-ai` (pinned), SQLite storage through `node:sqlite` with prefix `pi_` | spike passed |
| Agent protocol | `@agentclientprotocol/sdk` (ACP client), v1 first, v2 when agents ship it | |
| Tool protocol | `@modelcontextprotocol/sdk`, streamable HTTP on `127.0.0.1` | |
| pi adapter | Rust `pi-acp` (from buzz-pi-acp): `tokio`, the `agent-client-protocol` crate | separate binary |
| Rendering | a markdown renderer + Shiki for code; a diff view component | |
| Tests | `bun test` (unit, domain with in-memory fakes); Playwright or e2e Army for the UI; `cargo test` for pi-acp | |
| Lint / format | Biome | |

## 2. livespec tools per session

One **tool registry** in the application. The orchestrator gets the tools
in-process (pi-durable extension); every worker session gets them over the
livespec MCP server, with a session token that binds the session to one
project, one Shaping or change, one role and one task. A session only sees the
tools of its role; every call is validated against current state. **No tool has
an answer, approval or outcome parameter.**

### Shared read tools (every session)

| Tool | Does |
|---|---|
| `ls_status` | the bound object's current state and the actions allowed now (replaces pi-livespec's phase card) |
| `ls_read` | resolve a reference (change, unit, requirement, finding, doc, issue, ...) to its current content, flagging a change since a given version |
| `ls_search` | fuzzy search over the project's items |
| `forge_read` | read issues, PRs and CI through the application (agents have no token) |

### Orchestrator

| Tool | Does |
|---|---|
| `route_message` | decide `reply`, `attach` (to a change, verbatim), `shape` (open or extend a Shaping), `command`, with the reason and quoted evidence |
| `chat_post` | write a chat message to the user, with widgets (references to live items) |
| `run_command` | pause, resume, set priority, open a dialog, on the user's explicit message (cites the message) |
| `scope_decision_request` | ask the user to choose amend or new change, with costs |

### Shaping agent

| Tool | Does |
|---|---|
| `finding_record` | a checked claim with status and evidence |
| `question_ask` | a request of kind question (non-blocking) |
| `brief_submit` | write the shaping brief and request the Shaping review |
| `subagent_dispatch` | scouts only |
| `ack` / `report` | one-line acknowledgement; progress for the timeline |

### Change main agent

| Tool | Does |
|---|---|
| `change_write` | proposal and design fields |
| `spec_delta` | add, change or remove a requirement, scenario, glossary term, decision, product or constraints item (takes the lock) |
| `plan_units` / `unit_amend` | write the plan; propose an amendment (a request once locked) |
| `unit_start` / `unit_finish` | the application runs `Verify` and records receipts |
| `subagent_dispatch` / `subagent_note` | scout, implementer, reviewer, verifier; a note to a running child |
| `gate_request` | Define, Plan, Ship gates (with the required context) |
| `question_ask` / `stuck_report` / `dependency_request` | requests |
| `finding_rebut` | rebut a finding with evidence |
| `docs_table` | the durable docs table at ship |
| `ack` / `report` / `handback` | acknowledgement; progress, ready, blocked; hand a message back as beyond scope |

### Subagents

| Role | Tools (besides shared read) |
|---|---|
| scout | `result_submit` |
| implementer | `unit_report` (commits, notes, discoveries), `parent_ask` |
| reviewer | `finding_submit`, `review_complete` |
| verifier | `verdict_submit` (confirmed or refuted, with reason) |

### Agent built-in tools per role (pi: `--tools`)

| Role | Built-in tools |
|---|---|
| Shaping, scout | read, search, `bash` (read-only by prompt: git log, grep, running nothing that writes) |
| Main, implementer | the agent's defaults (read, edit, write, bash, ...) |
| Reviewer, verifier | read, search, `bash` (to run tests) — no edit, no write |

## 3. No tool may need a UI

An ACP session has no person in front of it. Interactive tools (`ask_user_question`,
extension dialogs `select` / `confirm` / `input`, approval prompts) would hang
or be answered by nobody.

- **pi:** sessions run with an explicit `--tools` allowlist, so extension tools
  such as `ask_user_question` are not offered; extension UI requests that still
  arrive (`extension_ui_request`) are cancelled at once by pi-acp (buzz-pi-acp
  ADR 0005) and recorded as a warning on the timeline.
- **Other ACP agents:** the client advertises no `elicitation` capability and
  no client file system or terminal; `session/request_permission` is answered by
  a policy (allow inside the session's worktree, deny anything else) and
  recorded.
- **The only way to ask the user** is `question_ask` (or a gate, stuck report,
  ...): a stored, non-blocking request answered in its dialog. Every role prompt
  says so.

## 4. Workflow packs

**livespec is the core; a workflow pack is the method on top.** v1 ships one
pack, `agent-skills` (addyosmani/agent-skills), the default. Later packs, for
example `superpowers` and `mattpocock-skills`, use the same contract.

### What the core owns (no pack can change it)

Projects, Shapings, changes and their identity; requests and the rule that only
the user answers; evidence (the application runs `Verify`, receipts); durable
docs, deltas, export and locks; Inputs and sessions; the forge; usage.

### What a pack defines

| Part | Example (agent-skills) |
|---|---|
| Phases, each with a **phase kind** the core understands | define (`specify`), plan (`plan`), build (`build`), review (`review`), ship (`ship`) |
| Gates per phase (`human`, `self`, `escalating`) | Define `human`, Plan `escalating`, Ship `human` |
| Checks per phase (named core checks) | `spec-format`, `coverage`, `verify-red-on-base`, `review-clean` |
| Loops and limits | 5 fix rounds, 3 review rounds, 8 units |
| Skills per role and phase (required, optional) | define → `spec-driven-development`; plan → `planning-and-task-breakdown` |
| Subagent policy per phase | scout when unfamiliar code; reviewer personas by tag |
| Prompt fragments and request templates | the role's working method |

A phase kind tells the core which tools and checks apply (for example only a
`build` phase allows `unit_start`), so the core enforces any pack the same way.

### Switching a project's workflow

| Table | Holds |
|---|---|
| `workflow_pack` | id, source (git URL or bundled), name |
| `workflow_pack_version` | pack id, version or commit, the parsed manifest, the skills snapshot, installed at; **immutable** |
| `project.workflow_pack_version_id` | the pack used by **new** Shapings and changes |
| `change.workflow_pack_version_id` | pinned when the change is created |
| `change_phase` history rows | pack version, phase id, phase kind, entered, left |
| `change_workflow_switch` | from and to pack version, phase mapping applied, by the user, at |

- Changing the project's workflow is allowed at any time; it applies to new work.
- An open change keeps its pack version until the user **switches it**
  explicitly: the application maps its current phase to the new pack by phase
  kind, shows the result (phases kept, gates to answer again, checks that start
  to apply), and refuses a switch it cannot map.
- History rows keep their own pack version, so old timelines stay readable.

## 5. Skills shipped by livespec

### Library

| Table | Holds |
|---|---|
| `skill_source` | git repository and ref, URL, local folder, or bundled |
| `skill_version` | source, commit or content hash, files stored under the app data dir, fetched at; immutable |
| `skill` | name, description, kind (`workflow` from a pack, `shared` such as coding-standards or a UI style), version |
| `project_skill` | which shared skills a project uses, optionally limited to roles or phases |

Workflow skills come with the pack version. Shared skills are added by the user
(import from a git repository, a URL or a folder, like Multica) and attached to
projects. **Update from source** creates a new version; new sessions use it,
running sessions keep theirs (stable prompt prefix, reproducible runs).

### Delivery without manual installation

For each session the application computes the skill set (the pack's skills for
the role and phase + the project's shared skills), materialises it read-only
under the app data dir, and delivers it by the agent's **delivery method**:

| Method | Agents | How |
|---|---|---|
| `flag` | pi | `--skill <path>` per skill; the agent's own skills stay available |
| `project-dir` | agents that read `.agents/skills/` or `.claude/skills/` | links in the session worktree, excluded from git through `.git/info/exclude` |
| `inline` | agents without skill support | the required skills' text in the task prompt |

- The set is fixed when the session is created (stable prefix for the cache).
- The agent's own skills, installed by the user, are untouched.
- A name collision between a livespec skill and an agent skill is warned about
  once per session; the role prompt names the livespec skill explicitly.
- Delivery is recorded per session ("context received"), as Multica does.
