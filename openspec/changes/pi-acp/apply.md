# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `pi-acp`
**Iteration**: `1`
**Applied at**: `2026-12-07 08:00`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, final whole-branch review `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.pi-acp`
- **Worktree branch**: `pi-acp`
- **Feature branch**: `change/pi-acp`
- **Base branch**: `main`

---

## Commits

- **Range**: `ea8d050..dd0fdc7` (this receipt's own commit follows)
- **Count**: `23`

---

## Tasks

- **Completed**: `26 of 26` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `mcp_bridge::cache_root` (internal): now returns `Option<PathBuf>`. It is `None` when neither `XDG_CACHE_HOME` nor `HOME` is set, so no relative bridge path reaches `-e`. `session/new` with MCP servers then fails with `-32005`. Recorded in plan.md Contracts.
- `_meta.piAcp.tools` (public, user decision at apply, final review Q1/Q2): an empty array, and an entry that is blank after trimming or starts with `+` or `-`, are rejected with `-32602` naming `tools`. Reason: pi treats an all-`+x`/`-x` list as a modifier of its default tools, not as an allowlist, and exits on a mixed list. Spec ("Session metadata validation", scenario "Empty or modifier allowlist") and plan.md Contracts are updated.
- Session ids (public behaviour, final review m4): `sessionId` on resume must match pi's session id rule (`^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$`), otherwise `-32602` before any spawn. Ids the adapter mints (UUID v4) always match.
- `PI_ACP_MCP_SERVERS` (internal, final review I2/I3): env and header values are escaped for pi's config-value resolver (`$` → `$$`, then a leading `!` → `$!`) so they reach the MCP server literally. The bridge extension deletes the variable from `process.env` right after reading it.
- MCP requirement wording (spec, user decision Q3): "pi MUST NOT receive an MCP server list from the adapter's own environment". The user's own pi MCP configuration still loads, as design §2b keeps the runtime's own MCP servers. Documented in the crate README.
- Test-only knob `PI_ACP_TEST_NO_SYSTEM_DIRS` (internal, undocumented): disables the absolute system directories in pi discovery so black-box tests stay hermetic.
- Release artifacts (public, post-PR iteration 1, owner decision): archives also contain `LICENSE.md`. It became available after `main` (repo-scaffold #65) was merged into `change/pi-acp`. Recorded in plan.md Contracts.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `ea8d050..01c343e` | approved after fix round 1 | n/a (sequential) |
| 2 | sequential | `a991c78..e7d25be` | approved after fix round 2 | n/a |
| 3 | sequential | `75d9eb4..232a131` | approved (minors only) | n/a |
| 4 | sequential | `4f98dea..1de327e` | approved after fix round 1 | n/a |
| 5 | sequential | `aaaa606..1a69607` | approved after fix round 1 | n/a |
| 6 | sequential | `8de77e7..d4aa69a` | approved after fix round 1 | n/a |
| 7 | sequential | `402e9dc..d742eab` | approved (minors only) | n/a |
| final fix wave | sequential | `157cdc5..dd0fdc7` | final review "ready after fixes" → re-review approved | n/a |

---

## Evidence at receipt time (not a substitute for verify's fresh run)

- `cargo test --workspace`: 167 passed, 0 failed (run by the controller at dd0fdc7).
- Opt-in real-pi E2E (`PI_ACP_REAL_PI=1 cargo test -p pi-acp --test real_pi -- --ignored`) passed against pi 1.8.0 at d742eab and again at dd0fdc7: the stub MCP server received `tools/call`, and a `tool_call` for `mcp__stub__echo` streamed.
- Release workflow not exercised; the first `pi-acp-v*` tag is its real test.

## Rulings and accepted debt

- Lanes ran sequentially, because Tasks 2 and 3 overlap on `main.rs`.
- Write/edit diffs are attached only on successful completion. Spec: "When a write or edit tool completes".
- On stdin EOF the adapter settles busy turns, then reaps. There is no timeout: a pi that never settles delays exit (debt).
- A respawn after a crash runs on the request loop and can stall other sessions up to about 12 s (debt).
- A resume of a session id live in this adapter skips the empty-conversation check.
- Deferred minors are listed in the SDD ledger, and the final review triaged them as acceptable debt: frame cap after buffering; `id: null` on an invalid request; test sleeps; sequential `close_all`; and the bridge env being deleted on first load, so an in-process `/reload` would drop ACP MCP servers.

---

## Post-PR iterations

- **post-PR iteration 1** (`16d2097..HEAD` on `change/pi-acp`):
  - Merged `origin/main` to resolve the PR #66 conflicts (`9d0572c`). The `.gitignore` and `README.md` add/add conflicts were resolved by keeping both sides.
  - Applied oxfmt to `Cargo.toml` and the crate README for the repo-wide check gate (`90af919`).
  - Shipped `LICENSE.md` in the release archive.
  - Clarified the thinking-level wording in the spec and README: a change never alters the message being generated, and applies from the next LLM request (pi `prepareNextTurn`).
  - Removed a racy order assertion in `thinking_change_during_turn_applies_without_restart`: the config and prompt responses may arrive in either order (the refresh `get_state` releases the fixture settle). The CI flake was seen on run 47727873355. "While the turn is running" is still asserted from pi stdin order (`set_thinking_level` before `get_session_stats`).

## Next step

Run `/opsx-verify` in `/Users/naicoi/Projects/oss/livespec.pi-acp`.
