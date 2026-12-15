# @livespec/session-pool

Runs worker sessions over ACP. Each agent is driven by an `AgentProfile` (`src/domain/profiles.ts`) that holds the agent's differences as data.

## Supported agents

The profile is chosen from the agent row's command: the file name, or the package a runner (`npx`, `bunx`, `pnpx`) starts, without version. The agent's reported name must match the profile's names, otherwise the session opens with a warning.

| Command (profile)              | Reported name                           | Read-only roles (`shaping`, `scout`, `reviewer`, `verifier`)                              | Writing roles (`main`, `implementer`) |
| ------------------------------ | --------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------- |
| `pi-acp` (`pi`)                | `pi-acp`                                | Excludes `edit` and `write` on the wire                                                   | Agent default                         |
| `opencode`, `ocd` (`opencode`) | `OpenCode`                              | `OPENCODE_CONFIG_CONTENT` sets `permission.edit` to `ask`; edits are denied and recorded  | Agent default (does not ask)          |
| `claude-agent-acp` (`claude`)  | `@agentclientprotocol/claude-agent-acp` | Mode `bypassPermissions` plus a deny list of `Edit`, `MultiEdit`, `NotebookEdit`, `Write` | Mode `bypassPermissions`              |
| Anything else (`default`)      | any                                     | Not offered: no read-only enforcement                                                     | Agent default                         |

Notes:

- Read-only roles keep shell access on every agent (pi, claude and opencode); the role prompt limits shell use to reading and running tests. "Read-only" covers the built-in edit and write tools, not files changed through shell. For opencode, shell requests are still answered by the policy.
- Writing roles run unattended. An agent can write outside the worktree without a permission request or a record. Agents cannot push (`pushurl` disabled, no forge token), which is the remaining guard.
- `ocd` is the recommended opencode binary: it reports a 35 MB idle server, against about 280 MB per session for `opencode acp` (measured on one machine).
- `ocd` and `opencode` share opencode's data folder, including provider logins. livespec does not isolate it. `ocd` migrates that folder on first use.
- claude enables `bypassPermissions` only when run as a non-root user or with `IS_SANDBOX` set. Otherwise the mode is refused, the session opens with a warning, and the policy answers the agent's requests.
- In claude's `auto` mode shell requests carry no location, so the policy denies them and implementers cannot run commands. Run the daemon as a normal user, or set `IS_SANDBOX`.
- Do not install runtime subagent plugins (for example a pi subagent extension) for pool runtimes. They spawn their own agent processes without the session's tool policy, and livespec does not detect them.

## Smoke tests

`bun run test:smoke` runs real-agent tests. Each agent runs only when `SMOKE_<AGENT>_COMMAND` (full command line) and `SMOKE_<AGENT>_MODEL` (model id as the agent advertises it) are set and the command is on `PATH`. `<AGENT>` is `PI`, `PIG`, `OPENCODE` or `CLAUDE`. Unset variables skip the test with the reason.

`PIG` runs PiG through `pi-acp --runtime pig`, with `PATH` stripped of Node and an echo MCP server delivered through the Go bridge. Build both first: `cargo build -p pi-acp`, then `CGO_ENABLED=0 go build -trimpath -o pi-acp-pig-bridge .` in `crates/pi-acp/pig-bridge`, and copy the bridge next to `target/debug/pi-acp` (or set `PI_ACP_PIG_BRIDGE`). PiG reads its own agent directory (`~/.pig/agent`), so configure there a provider built into PiG (not a TypeScript extension) and pass its model id, for example `SMOKE_PIG_COMMAND="$PWD/target/debug/pi-acp --runtime pig" SMOKE_PIG_MODEL=<provider/model> bun run test:smoke`.

- Real turns cost tokens and need the agent's login, so CI does not run them.
- The pi test needs a pi-acp that reports `_meta.piAcp.usage`: build this repo's `cargo build -p pi-acp`. An older installed pi-acp may report none, and the usage check fails.
- The reviewer check depends on the model choosing its edit tool; a model that never calls one passes the no-file check without exercising the policy.
