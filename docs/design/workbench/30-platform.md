---
title: livespec workbench — platform
summary: Tech stack, livespec tools per session, workflow packs that a project can switch, bundled skills delivered to every agent runtime, the rule against tools that need a UI, and the command atomicity rule for workflow aggregates.
---

Status: **approved design reference** (2026-12-06).

## 1. Tech stack

| Area | Choice | Notes |
|---|---|---|
| Runtime | Bun ≥ 1.4, one binary (`bun build --compile`) | spike passed |
| Language | TypeScript (strict) | the same compiler line as pi-livespec |
| Web | SvelteKit 3, Svelte 5 (runes, async, remote functions), forked `@sveltejs/adapter-bun` | spike: `$lib` → `#lib`, `kysely/migration` |
| UI kit | shadcn-svelte + Tailwind CSS 4 | dialogs, tables, forms |
| Server calls | **SvelteKit remote functions** for every UI call: `query`, `form`, `command`, and **`query.live`** (async generator streamed over SSE, kit PR #15957) for live data (board, timelines, chat, dialogs); `form`/`command` call `.reconnect()` on the live queries they affect. `+server` only for the MCP endpoint. Usage rules: section 1b | decided |
| Validation | Valibot (Standard Schema, accepted by remote functions) | one schema per tool argument and form |
| Database | SQLite (`bun:sqlite`) + Kysely 0.29 + `kysely-bun-sqlite-dialect`; FTS5 trigram | WAL, one file |
| Orchestrator | `@earendil-works/pi-durable`, `chord`, `pi-ai` (pinned), SQLite storage through `node:sqlite` with prefix `pi_` | spike passed |
| Agent protocol | `@agentclientprotocol/sdk` (ACP client), v1 first, v2 when agents ship it | |
| Tool protocol | `@modelcontextprotocol/sdk`, streamable HTTP on `127.0.0.1` | |
| pi adapter | Rust `pi-acp` (from buzz-pi-acp): `tokio`, the `agent-client-protocol` crate | separate binary |
| Rendering | a markdown renderer + Shiki for code; a diff view component | |
| Tests | `bun test` (unit, domain with in-memory fakes); e2e Army (`e2e`, `@e2e-dev/web`, Chrome headless shell) is the only browser test runner, for the user journeys and the technical UI checks; `cargo test` for pi-acp | |
| Lint / format | **oxlint** and **oxfmt** | decided |

## 1b. Remote functions (decided)

Every UI read and write goes through SvelteKit remote functions
(`svelte.dev/docs/kit/remote-functions`), used so that a screen costs a fixed
number of requests and server calls, whatever the number of rows. These rules
bind every `ui-*` change and `notifications`; each brief names the functions its
screens need.

There is no polling, with one exception: a visible page asks for a refresh of
the forge items it shows (`refreshForgeItems`), because the forge does not tell
livespec about changes.

**Files and validation**

- One `<resource>.remote.ts` per resource under
  `src/lib/features/<feature>/remote/`; it exports only remote functions and
  stays a thin adapter: validate, authorize, call the feature's `server/`
  service, declare refreshes. No SQL or business rule in a remote file.
- Every argument has a Valibot schema; `'unchecked'` is never used. Schemas used
  for client preflight live in `schemas/` (a `.remote.ts` cannot export them).
- Authentication is the daemon guard (Host and Origin checks) in front of every request. A remote function that limits access to a
  project or item checks it from its arguments and `getRequestEvent().locals`,
  never from `url`, `params` or `route`, which describe the calling page and a
  caller controls.
- `query`, `form` and `command` resolve services from the request scope
  (`locals.scope`); `query.live` generators resolve app-lifetime services from
  the app scope, because the request scope is disposed before the stream ends.

**Reads**

| Need | Use |
|---|---|
| A list for a scope (board, specs, settings tables, timeline) | one `query(scope)` that returns every row with the fields the row shows; the service reads it with one query per table, never one per row |
| Per-row data that is not part of the list (a reference chip, a cost cell, a row's PR checks) | `query.batch(schema, ids => lookup)`; the callback calls **one** batch method of the service (`… where id in (…)`) and returns a lookup; a loop over a single-id method inside the callback is forbidden |
| The same data in several components | call the same query with the same argument; SvelteKit dedupes per request on the server and per instance on the client, so no prop drilling and no client-side cache of our own. Arguments are plain objects (key order does not matter) or arrays when order matters |
| Data that changes while the screen is open | one `query.live` per scope that yields a small **version or count** (board version, item version, waiting count); when it changes, the hook calls `.refresh()` on the affected queries. A live query never streams full payloads and never runs per row |
| Static data | not used: `prerender` serves public build-time data, and every livespec read is local and private |

**Writes**

- Default to `form` (works without JavaScript, field issues, preflight);
  `command` only for actions without a form (start, pause, reorder, toggles,
  draft autosave). A form repeated in a list uses `form.for(id)`.
- Every mutation declares exactly what it changed, in the same request
  (single-flight); the default "invalidate everything" of `form` and the
  "invalidate nothing" of `command` are never relied on:
  - the server knows the result: `getX(arg).set(result)`;
  - the server knows which query changed but not its value: `void getX(arg).refresh()`;
  - the client knows the instances on screen: the client passes
    `.updates(...)`, the server accepts them with
    `requested(getX, LIMIT).refreshAll()` (a named `LIMIT` constant);
  - live queries the mutation affects: `.reconnect()` or
    `requested(liveFn, LIMIT).reconnectAll()`.
- Optimistic updates for toggles, priority and order use
  `.updates(query.withOverride(...))`; the hook never mutates a cache itself.
- Business errors in forms use `invalid(issue.<field>(...))`; expected errors
  `error(status, message)`; `redirect` only in `query` and `form`, never in
  `command`. `handleError` logs `kind: 'validation'` issues and returns a
  generic message.
- Secret inputs (tokens, the telemetry DSN) use field names starting with `_`
  so they are never echoed back.

**Services**

- A service that a list renders from offers a scope read (`list(scope)`) or a
  batch read (`…Many(ids)`); a single-id read alone is not enough for any data
  a list shows per row.
- Every state change a screen shows is published on the `EventBus` after
  commit, so a `query.live` can wait on it. Project data uses project events;
  app-level data (pools, connections, app settings, libraries) uses app events,
  whose envelope has no project.
- Every mutation returns the new state (entity or version), so the remote
  function can `.set()` it; validation failures carry issues with field paths
  that map to `invalid(issue.<field>(...))`.
- A long operation (clone, Verify, export) reports progress through events and
  accepts an `AbortSignal`.
- Reads for the browser never contain secrets: a secret is reported as set or
  not set.
- Changes that already shipped without these get their own follow-up change
  (`*-remote-ready`); a change in progress is not reopened, a follow-up change
  blocked by it is opened instead.

**Transport and observability**

- A live stream stays open while idle: the server never times it out (no idle
  timeout on event streams, heartbeat comments), and closing the tab aborts
  `request.signal` and stops the generator.
- Each remote call is traced as `remote:<file>/<name>`; a live stream has its
  own span that ends when the stream ends. Validation failures are logged at
  `debug` without values.
- A repository test refuses a `*.remote.ts` outside `features/<f>/remote/`, a
  remote file that exports anything but remote functions, and a remote file no
  page or hook imports (Kit serves only imported remote files).

**Proof**

Each screen with a list has a test that counts requests and service calls:
rendering it with 1 and with 20 rows makes the same number of remote requests
and the same number of service calls.

## 2. livespec tools per session

One **tool registry** in the application. The orchestrator gets the tools
in-process (pi-durable extension); every worker session gets them from the
livespec MCP server (the agent sees them as `mcp__livespec__<name>`), with a
session token that binds the session to one project, one Shaping or change,
one role and one task. A session only sees the tools of its role; every call is
validated against current state. **No tool has an answer, approval or outcome
parameter.** Names are written in full, never abbreviated.

**Item tools take batches.** A tool that records items of one kind (findings,
rebuttals, spec delta operations, durable docs rows) takes 1 to N items and may
be called any number of times; the agent chooses how to split its work. Each
item is validated and answered on its own: valid items are stored at once,
invalid ones come back with their reason. Where a task has an end, a separate
`complete_*` or `submit_*` tool closes it; it carries no outcome. The outcome
(for a review round: clean or not) is derived by the application from the
recorded items and their verdicts: agents judge each item (severity, verifier
verdict), code aggregates them. Tools that take one action (`request_gate`,
`report_stuck`) stay single.

### Shared read tools (every session)

| Tool | What it does | When it is used |
|---|---|---|
| `get_status` | Returns the bound Shaping or change: phase, derived status, open requests, units and their states, and the actions allowed right now. Replaces pi-livespec's phase card. | At the start of every turn and after every Input, before deciding the next step. |
| `read_item` | Resolves a reference (change, Shaping, unit, requirement, scenario, finding, request, document, issue, PR) to its current content, and says whether it changed since the version in the reference. An issue or PR answers `unavailable` when the forge cannot be read and there is no copy. | A message or Input contains a reference; the agent needs the text of a requirement, unit or finding. |
| `search_project` | Fuzzy search over every item of the project, with kind filters. | Finding related changes, requirements or decisions before writing a spec, a plan or a routing decision. |
| `read_forge` | Reads issues, PRs, comments and CI runs through the application (agents have no forge token). | Reading an issue's discussion; reading a CI failure log. |

### Orchestrator

| Tool | What it does | When it is used |
|---|---|---|
| `route_message` | Records the decision for one user message: `reply`, `attach` (to a change, forwarded verbatim), `shape` (open or extend a Shaping), or `command`, with the reason and the quoted words it relied on; `issues` names the issues the request asks to handle and `tags` the capability tags of a `shape`. | Every user message in the chat. |
| `post_chat_message` | Writes a message to the user in the chat, with widgets (live references). | Answering the user; telling the user a result or what waits for them. Never for routine progress. |
| `run_user_command` | Performs an action only the user may take (start, pause, resume, set priority, open a dialog), citing the user's message that asked for it. | The user asks for it in the chat ("start per-ip-cap"). |
| `request_scope_decision` | Creates a scope-decision request: amend the change or open a new one, with the cost of each option. | A correction to a change whose plan is already approved. |
| `ask_clarification` | Asks the user where one message goes, with 2 to 4 choices as buttons (each a decision with its target). | No decision fits the message with confidence. |

### Shaping agent

| Tool | What it does | When it is used |
|---|---|---|
| `record_findings` | Records 1 to N checked claims, each with its status (confirmed, refuted, unclear) and evidence (file and line, command and output, link). | Claims from the sources or the discussion, as they are checked. |
| `ask_question` | Creates a non-blocking question request with 2–4 candidate answers and their consequences. | Something only the user can decide; the agent keeps working on the rest. |
| `submit_shaping_brief` | Writes the shaping brief and requests the Shaping review. | The user and the agent agree on the outcome. |
| `dispatch_subagent` | Starts a scout with a task. | A survey too wide for the shaping session. |
| `reply_to_request` | Stores the agent's message in the thread of one of its requests. | The user discusses a request. |
| `acknowledge_message` | Writes the one-line acknowledgement under the user's message. | Once, when a user message reaches the session. |
| `report_progress` | Adds a progress entry to the timeline (not shown in the chat). | After a meaningful step. |

### Commits (who commits what)

| What | Who commits | How |
|---|---|---|
| Code of a unit | the agent building it (main agent inline, or the implementer), with git in its worktree | the agent commits in the unit worktree with the trailer `Livespec-Unit: <change>/<unit>`; `finish_unit` (inline) or `submit_unit_report` (subagent) **refuses** while the worktree has uncommitted changes, so every receipt points at a commit |
| Merge of a unit into the change branch | the application | after the green receipt: merge into `livespec/<change>`, run `Verify` there, remove the unit worktree |
| `specs/` export | the application, never an agent | rendered from the durable docs plus the change's delta, committed on the change branch as `docs(specs): export <change>`; done before every push, so the PR always shows the spec diff, and at the latest on the ship gate |
| Push | the application | on a Ship gate approval, and only the work it covers; a failed publish is repeated |

There is therefore no "commit" tool: agents commit code with git as they
normally do; the application commits what it renders and checks the rest.

### Change main agent

| Tool | What it does | When it is used |
|---|---|---|
| `write_change_document` | Writes the proposal and design fields of the change. | Define. |
| `edit_spec_delta` | Applies 1 to N operations, each adding, changing or removing a requirement, glossary term, decision, or product or constraints item in the change's draft delta (a scenario is edited through its requirement); each operation is answered on its own; takes the spec lock. | Define; after an answer that changes behavior. |
| `write_plan` | Writes the whole plan, 1 to 30 units (covers, scenarios, files, depends, `Verify`, difficulty, optional tags and build mode), and starts the base runs. Answers per unit the classification and base run, the uncovered scenarios, whether a message follows and the plan's reference. Refused once the gate of the iteration is approved. | Plan. |
| `request_unit_amendment` | Proposes a change to a locked unit; becomes an amendment request. | Build, when a unit must change after the plan gate. |
| `start_unit` | The application checks the unit can start, runs its `Verify` (must be red) and records the start receipt. | Before building a unit inline. |
| `finish_unit` | The application runs `Verify` again (must be green) and records the receipt. | After building a unit inline. |
| `dispatch_subagent` | Starts a scout, implementer, reviewer or verifier with its task; the application chooses the session and model. | Building a unit by subagent; review; wide surveys. |
| `send_note_to_subagent` | Delivers a note to a running subagent as an Input. | The main agent learned something a child needs. |
| `request_gate` | Requests the Define, Plan or Ship gate with the required context. The Plan gate cites the change, the plan and every unit, and is refused with `plan-not-ready` while a check other than `size-limits` fails. | The phase's output is ready. |
| `next_phase` | Moves the change one phase forward; refused with every failing condition. Open gates are withdrawn. | The phase is done. |
| `return_to_phase` | Moves back to an earlier phase with a reason; `stuckRequestId` optionally names the answered Stuck request. Over the iterations cap it does not move and answers `stuck-raised`, until the user answers `continue`; the next return then moves and the count starts again at 1. | Earlier work must change. |
| `ask_question` | As for the Shaping agent. | Something only the user can decide. |
| `report_stuck` | Creates a stuck request with the attempts, a hypothesis and 2–3 options. | A cap is reached. |
| `request_dependency` | Proposes a dependency on another change; becomes a new-dependency request. | Work outside the change is needed first. |
| `rebut_findings` | Records 1 to N rebuttals of review findings, each with evidence; shown on the Ship gate. | The agent believes findings are wrong. |
| `close_findings` | Closes 1 to N review findings, each with one disposition the agent may record: `fixed` (fix commit covered by a green merged unit receipt, or the revised spec item or plan unit), `rejected` (reason, optional verification) or `moved-to-change` (an open change and a reason). | Every finding is closed before a re-review and before leaving the phase. |
| `request_finding_decision` | Asks the user, as a `scope-decision` request, how to handle one valid finding no open change handles: fix here, new change, Shaping or skip. | A finding is out of this change's scope and no open change takes it. |
| `write_durable_docs_table` | Upserts 1 to N rows: per durable doc, updated or not needed and why. | Ship. |
| `reply_to_request` | As for the Shaping agent. | The user discusses a request. |
| `acknowledge_message` | One-line acknowledgement of the oldest unacknowledged message of the user, from the chat or a request's discussion; for a chat message it answers the message id. | Once per user message. |
| `report_progress` | Progress, `ready` or `blocked` for the timeline and the orchestrator. | After a meaningful step; at the end of a phase. |
| `hand_back_message` | Returns a user message, named by the message id `acknowledge_message` answered, to the orchestrator as beyond the change's scope, with a one-sentence reason; a message not attached to the change is refused. | A forwarded request does not belong to this change. |

### Subagents

| Role | Tool | What it does | When it is used |
|---|---|---|---|
| scout | `record_scout_findings` | Records 1 to N findings of the survey, each with files and evidence. | As the survey progresses. |
| scout | `submit_scout_result` | Closes the survey with a summary and open points; the findings are the ones recorded. | End of the task. |
| implementer | `submit_unit_report` | Returns commits, notes, discoveries and tests run. | End of each attempt. |
| implementer | `ask_parent` | Asks the main agent a question and ends the turn; the answer arrives as an Input. | The task cannot continue without information only the parent has. |
| reviewer | `submit_findings` | Records 1 to N findings, each with severity, location, evidence and suggested fix. | As defects are found, in any batches. |
| reviewer | `complete_review` | Closes the review round at the reviewed `HEAD`, with an optional one-line summary; no verdict (the application derives `review-clean`). | End of the review. |
| verifier | `submit_verdicts` | Confirms or refutes 1 to N findings, each with the reason. | As findings are verified, in any batches. |

### Agent built-in tools per role (pi: `--tools`)

| Role | Built-in tools |
|---|---|
| Shaping, scout | read, search, `bash` (kept; the prompt limits it to reading and reproducing) |
| Main, implementer | the agent's defaults (read, edit, write, bash, ...) |
| Reviewer, verifier | read, search, `bash` (to run tests); no edit, no write |

## 2b. Tools and MCP servers the runtime brings (proposal)

Sessions can use three layers of tools:

| Layer | Example | Configured in | Reaches the session |
|---|---|---|---|
| livespec tools | `get_status`, `start_unit` | the application | always, by role |
| **Project MCP servers** | Sentry MCP to inspect production, a database MCP, a docs MCP | livespec, per project (like shared skills) | passed in ACP `session/new` → `mcpServers`, so **every ACP agent** gets them; pi through pi-acp's `registerMcpServer` bridge |
| Runtime's own tools and MCP servers | the user's `~/.pi/agent/mcp.json`, pi extensions | the agent runtime, by the user | kept as the runtime has them (pi keeps MCP tools under `--tools` unless an `mcp__` entry filters them) |

Project MCP servers (decided):

- Defined once at **app level** in a library of MCP servers; **each project picks
  the servers it needs**, and per server the roles and phases allowed to use it.
- Stored: name, command or URL, environment variable **names** (values
  read from the user's environment or the OS keychain when the session starts,
  never stored in SQLite).
- The application checks the server starts and lists its tools in settings.

Runtime-owned tools:

- Allowed by default. The worker pool lists, per agent, the MCP servers and
  extension tools the runtime reports; the user can **deny** any of them per
  project or per role.
- ⚠️ A runtime MCP server that writes to the forge or pushes (for example a
  GitHub MCP with its own token) bypasses "agents never push". The pool flags
  servers with forge or git names for the user to review.
- Interactive tools stay excluded (section 3).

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
Every pack phase has one of the five kinds; shaping and closing are core steps,
not pack phases (a pack only names the skills of the Shaping agent).

### Core check catalog (decided)

A pack names checks only from this catalog; each check is allowed in the
listed phase kinds. `workflow-packs` owns the catalog (names and kinds); the
change that owns the data runs the check.

| Check | Phase kinds | Run by |
|---|---|---|
| `spec-format` | `specify` | `durable-docs` validation |
| `capabilities-match-diff` | `specify` | `durable-docs` |
| `product-impact` | `specify`, `review` | `durable-docs` |
| `glossary-terms` | `specify`, `review` | `durable-docs` |
| `behavior-change` | `specify`, `review` | `durable-docs` |
| `units-format` | `plan` | `units-and-evidence` |
| `coverage` | `plan` | `units-and-evidence` |
| `unit-classification` | `plan` | `units-and-evidence` |
| `verify-red-on-base` | `plan` | `units-and-evidence` |
| `size-limits` | `plan` | `units-and-evidence` |
| `review-clean` | `review` | `review-findings` |
| `durable-docs` | `ship` | `ship-and-merge` |

### Switching a project's workflow (decided)

- The project's workflow pack can be changed **at any time**. New Shapings and
  changes use the new pack.
- Every change keeps the pack version it was created with, and the UI renders
  each change by **its own pack's flow** (phases, gates, checks). Two packs can
  live side by side in one project.
- Core data (spec delta, units, receipts, findings, requests, Inputs) belongs to
  the core, not to a pack, so it stays valid whatever the pack.

### Which pack a change uses (decided)

- A change **takes the project's current pack when the user presses Start**.
  Before Start it has no session, so it simply follows whatever pack the
  project uses at that moment.
- **A started change never switches pack.** It finishes under the pack it
  started with, even if the project switches meanwhile.
- No milestone switching, no phase mapping, no session to rebuild.
- A Shaping takes the project's pack when it opens and keeps it.
- **Switching the project's pack is disabled while any change of the project is
  started and not closed** (or any Shaping is open). The setting shows which
  changes and Shapings hold the lock; the switch is enabled again when they are
  all done, abandoned or approved.
- Ownership: `workflow-packs` resolves the project's current pack version and
  refuses a pack switch inside the project settings change while a holder
  exists, naming the holders from a holder-source port. `change-lifecycle`
  stores the pinned version at Start and `shaping` at open; each provides the
  holder source for its own aggregate.

### Tables

| Table | Holds |
|---|---|
| `workflow_pack` | id, source (git URL or bundled), name |
| `workflow_pack_version` | pack id, version or commit, parsed manifest, skills snapshot, installed at; **immutable** |
| project setting `workflowPack` | the pack id for new Shapings and changes; resolved to the pack's current version when a change starts or a Shaping opens |
| `change.workflow_pack_version_id` | set at Start; empty before (`change-lifecycle`) |
| `shaping.workflow_pack_version_id` | set when the Shaping opens (`shaping`) |
| `change_phase` history rows | pack version, phase id, phase kind, entered, left |

## 5. Skills shipped by livespec

### Library

| Table | Holds |
|---|---|
| `skill_source` | git repository and ref, or local folder |
| `skill_version` | source, commit or content hash, files stored under the app data dir, fetched at; immutable |
| `skill` | name, description, kind (`workflow` from a pack, `shared` such as coding-standards or a UI style), version |
| `project_skill_setting` | per project: a shared skill **disabled**, or limited to roles or phases. Shared skills in the app library are **enabled in every project by default** (decided); a project turns one off in its settings |

Workflow skills come with the pack version. Shared skills live in an **app-level
library** (import from a git repository or a local folder) and
apply to every project unless the project disables them. (MCP servers differ:
a project opts in, because they reach external systems.) **Update from source** creates a new version; new sessions use it,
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

## 6. Config, composition and observability

### Bootstrap config (`AppConfig`)

- One typed, validated `AppConfig` value with sections `server`, `storage`,
  `telemetry` and `log`; parsed once at start, frozen, never re-read.
- Sources, highest first: argv (`--port`, `--no-open`) > env (`LIVESPEC_*`) >
  `<data dir>/config.toml` > defaults. `LIVESPEC_DATA_DIR` and the OS default
  locate the data dir, so they are resolved before the file is read.
- Invalid values fail the start with the source and field path
  (`config.toml: telemetry.traces_sample_rate must be 0..1`).
- The app settings page edits `config.toml`: atomic write (temp file + rename),
  mode `0600` (the DSN is a secret), unknown keys preserved, "restart to apply"
  shown after a save. No hot reload.
- Only bootstrap values live here: what is needed before the database opens.
  Domain settings (projects root, pools, deciders, project settings) stay in
  SQLite (`project-settings`).

### Composition root and DI container

- `@livespec/di`: typed tokens, `singleton` / `scoped` / `transient`
  lifetimes, scopes `app` → `project` → `change` → `request`, disposal in
  reverse creation order wired to the shutdown registry. No decorators, no
  `reflect-metadata`.
- One composition root (`apps/web/src/lib/server/composition/`) binds every
  port to its adapter from `AppConfig`; no module reads `process.env` or argv
  itself. Tests build a container with fakes.
- pi-acp (Rust) uses constructor injection; the daemon passes its config when
  it spawns the adapter.

### Observability (Sentry protocol, Rustrak)

- `Logger` and `Tracer` ports in `domain-contracts`, with no-op fakes; the
  domain never imports a Sentry package.
- Local sink always on: JSON lines under `<data dir>/logs/`, rotated.
- When `telemetry.dsn` is set: `@sentry/bun` in the daemon, `@sentry/sveltekit`
  in the browser, the `sentry` crate with `sentry-tracing` in pi-acp; errors,
  traces (session turns, tool calls, outbox effects, HTTP), logs and release
  health go to the DSN, e.g. a self-hosted Rustrak server.
- Trace context crosses process lines: daemon → pi-acp through ACP `_meta`
  (`sentry-trace`, `baggage`).
- Scrubbing in `beforeSend`: cookies, forge tokens, env values
  and prompt or file contents; `sendDefaultPii` off.

## 7. Command atomicity (decided, #165)

One rule for every workflow aggregate (changes, Shapings, requests, units,
reviews and later ones). The store has one SQLite connection: a port called
inside `transact` that opens its own transaction deadlocks, so cross-module
writes inside a unit go through the target module's `*InUnit` functions.

The rule guards against half-done commands, stale copies (one module's view of
another drifting after a missed event) and garbage (rows, sessions or effects
left behind for a subject that is gone).

Each side effect of a command is classified by two business questions:

```
If this side effect fails, does the user's decision still stand?
  no  -> both happen or neither happens        -> in-unit (R3)
  yes -> the decision is final
         If this side effect is lost, does the workflow stall or go wrong?
           yes -> it must eventually happen    -> outbox effect (R4)
           no  -> nice to have                 -> after commit (R6)
```

A command that needs a result from outside the store to decide (a session id,
a Verify run) follows R5.

**Proportion.** Pick the cheapest step that keeps the invariant, in this
order: no copy and no split (read the source directly), then a write in the
unit, then an outbox effect, then a repair on read. Rules R1 and R3 to R10a
are required for every workflow aggregate; R2, R10b and R11 apply only once
their trigger holds.

| # | Rule |
|---|---|
| R1 | A command writes its aggregate state, timeline rows and events in exactly one `transact` unit; events are published after commit. |
| R3 | Writes that must succeed or fail together with the command go into the same unit through the owning module's `*InUnit` functions (Shaping approval creating changes). A write to another module's tables on the same store goes in the unit (R3) or through the outbox (R4); it never runs before or after the unit. When the caller's package cannot name the other tables, its port opens the transaction and hands the command what it needs bound to it: a request opener (`UnitRequests`, `ReviewRequests`), the openers and closing steps of a change (`ChangeUnits`), the Shaping to decide (`ReviewedShapings`) or the checks of a user's answer (`AnswerUnits`). |
| R4 | Work the decision commits to, outside the aggregate (forge writes, follow-up changes or Shapings, closing a session, an Input the workflow waits for), is an outbox effect enqueued in the unit, with an idempotency key; its handler is idempotent and the dispatcher retries it with backoff. |
| R5 | Only for calls outside the store. When the command needs an outside result, call first, then record the result in one unit; the design names the repair path that redoes a missed step (`ensureMainSession`, `lockIfMissed`, `resumeDecisions`). |
| R6 | Best-effort work (clearing a draft, notices, UI refresh) runs after commit; the design states that it can be lost. |
| R7 | The event bus notifies; it does not carry required work. A required reaction of another aggregate to an event also has a recovery: an outbox effect, or a `resume…` read at app start. |
| R8 | Prefer reading another aggregate's data from its source over keeping a copy. A copy that is still needed (the references index) is a projector run inside the writing unit (`attachProjectors`), or is rebuilt from its source with a reconcile at app start; never a bare bus handler. |
| R9 | Closing an aggregate closes what depends on it (open requests, sessions, worktrees) through R3 or R4. A module that recovers its own state at start (session recovery) checks that the subject is still open before bringing anything back. |
| R10a | An effect handler treats a target that is gone or already in the wanted state (a replaced session, a removed project) as done and logs it; it never fails into retries for it. |

Conditional rules, with the trigger that makes them required:

| # | Rule | Trigger |
|---|---|---|
| R2 | A check that guards an invariant (holders, version, stage) runs inside the unit that writes, reading through the unit's transaction. When the caller's package cannot name the tables the check reads, its port opens the transaction and hands the command guards bound to it (`GuardedProjectUnits`). | Work that becomes a holder without a user action; met for holders, because the orchestrator opens Shapings when it routes a message. |
| R10b | A `failed` effect is shown to the user and can be retried; until then it is logged at `error`. | A failed effect the user must act on, or more than one user. |
| R11 | Outbox retention: `done` effects older than the retention period lose their payload and last error but keep their row, so the idempotency key still blocks a second run. | `store_effects` size becomes noticeable (measure before acting). |

Where the current code stands, by priority:

| Place | Rule | State |
|---|---|---|
| Shaping review: the brief with its request, the answer with the approval or next round, the decline with the withdrawal (`shapings`, `requests`) | R3, R9 | follows |
| Shaping forge writes, review follow-ups (`review-findings`) | R4, R7 | follows |
| Effects dispatcher (one app-wide, woken per commit with effects) | R4 | follows |
| Outbox retention, failed effects shown and retryable | R10b, R11 | follows |
| Change Start session (`ensureMainSession`), interrupt | R5 | follows |
| References index (`attachProjectors`) | R8 | follows |
| Stuck raise (`changes`, `units`) and the `units` amendment request | R3 | follows |
| Inputs of a request to the holder of its asker's role (`requests`) | R4 | follows |
| Handoff of a moved finding (`reviews`) | R4 | follows |
| Session recovery leaves closed subjects closed (`session-pool`) | R9 | follows |
| Closing a change: its delta, shipment and effects (`ChangeUnits`, `ChangeClosing`) | R3 | follows |
| Publish, merge and landing (`shipping`); the stored stage is the repair path of `sync` | R5 | follows |
| Issues, clean-up and release after a change is closed (`shipping`) | R4, R10a | follows |
| Answers and withdrawals `units` waits for | R7 | follows |
| Withdrawing the Stuck request of a unit that is no longer stuck (`units`) | R3, R7 | follows |
| Holder check of pack switch and project delete | R2 | follows |
| Checks of a user's answer (`requests`) | R2 | follows |
| Review-round Stuck request (`reviews`) | R3 | follows |
| Finding decision request (`reviews`) | R3 | follows |
| Withdrawing the decision request of a finding closed `fixed` (`reviews`) | R3 | follows |
| **Wrong data or wasted cost: fix first** | | |
| Closing the main session on abandon and merge (`changes`) | R4, R9, R10a | after commit; recovery closes it at the next start; the durable close is to fix (#463) |
| Closing the Shaping session on approve and decline | R4, R9 | bus only, fire-and-forget; recovery closes it at the next start; the durable close is to fix (#463) |
| Withdrawing a closed change's open requests (`requests` on `change.abandoned`/`merged`) | R9 | bus only: to fix (#463) |
| Withdrawing a closed Shaping's other open requests, its questions (`requests`) | R9 | not done: to fix (#463) |
| Project check of change Start and Shaping open (`changes`, `shapings`) | R2 | read before the unit: to fix (#325) |
| **Lost work the user can redo: fix next** | | |
| Priority and paused copies on session rows (`session-pool`) | R8 | bus copy: read from changes instead (#463) |

**The plan and its messages.**

- **Plan guard.** `write_plan` reads the change and its gates in the transaction
  that stores the plan (R2, through `UnitRequests`), so an approval or a phase
  move stored meanwhile refuses the write. `next_phase` reads the plan's
  revision again in its transaction and refuses with the issue `plan-changed`.
- **Approval of a plan.** The answer's transaction prepares it (phase, checks,
  edits), decides the answer, then applies the edits with the time of the answer
  (`preparePlanApprovalInUnit`, R2 and R3). A refusal writes nothing.
- **Messages.** What wakes the main agent is an outbox effect stored with its
  cause (R4). `units.base-runs` is sent once after the last base run of the
  current plan; `changes.message` is sent on Resume (an instruction, which may
  end a wait after an interrupt) and when the last dependency is merged (a
  signal, which does not). The handler sends nothing when the cause no longer
  holds. Runs cut by a stop of the app end their wait at the next start (R7).

Alternatives rejected: in-unit everywhere (every target module needs
`*InUnit` ports, and outside calls cannot join a SQLite transaction anyway);
after commit with repair on read everywhere (each command needs its own
repair code, and a missed repair leaves work half done with nothing to report
it).
