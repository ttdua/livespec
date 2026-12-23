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

- Read-only roles keep shell access. The excluded tools, deny list and permission requests tell the model early that it cannot write; the [OS sandbox](#read-only-sandbox) is what refuses the write.
- Writing roles run unattended. An agent can write outside the worktree without a permission request or a record. Agents cannot push (`pushurl` disabled, no forge token), which is the remaining guard.
- `ocd` is the recommended opencode binary: it reports a 35 MB idle server, against about 280 MB per session for `opencode acp` (measured on one machine).
- `ocd` and `opencode` share opencode's data folder, including provider logins. livespec does not isolate it. `ocd` migrates that folder on first use.
- claude enables `bypassPermissions` only when run as a non-root user or with `IS_SANDBOX` set. Otherwise the mode is refused, the session opens with a warning, and the policy answers the agent's requests.
- In claude's `auto` mode shell requests carry no location, so the policy denies them and implementers cannot run commands. Run the daemon as a normal user, or set `IS_SANDBOX`.
- Do not install runtime subagent plugins (for example a pi subagent extension) for pool runtimes. They spawn their own agent processes without the session's tool policy, and livespec does not detect them.

## Read-only sandbox

The agent process of a `shaping`, `scout`, `reviewer` or `verifier` session, and everything it starts, runs under `sandbox-exec` (macOS) or `bwrap` (Linux). Where the sandbox check fails, these roles are not launched and the session shows a warning with the reason.

- Locked: the projects root, the root of every stored project and the livespec data directory. Writing, deleting, moving and renaming a parent folder are refused. Reading and writes elsewhere are allowed, and on macOS `/bin/ps` runs outside the sandbox.
- Use a dedicated projects root (the default is one). A root such as the home directory also locks the agents' own state folders, and they do not start.
- Scratch folder: `<projects root>/.livespec/<installation>/<session id>/`, the only writable place under the locked paths. Its `tmp/` subfolder is the session's `TMPDIR`. It is removed when the session ends; leftovers are swept at daemon start.
- Working copy: `reviewer` and `verifier` work in `work/` inside it, a copy of the checkout with uncommitted and ignored files and its own git state, taken at launch. Later commits do not show up in it. Submodule git data, repository-local git config and sparse-checkout settings are not copied, and an unstaged submodule bump does not show in the copy. `shaping` and `scout` read the real checkout.

### Linux

- Install `bwrap` (package `bubblewrap`).
- Ubuntu 24.04 and later can forbid unprivileged user namespaces through `kernel.apparmor_restrict_unprivileged_userns`; the warning then gives the reason. Default Ubuntu 24.04 or later was not tested.
- A daemon that runs in a default container cannot start the sandbox: the container's seccomp, AppArmor, masked system paths and missing capabilities block `bwrap`, not only the `/proc` mount.

The behaviour tests run on macOS with `task test:os`. To run them on Linux, in a container with its protections relaxed:

```sh
docker run --rm --security-opt seccomp=unconfined --security-opt apparmor=unconfined \
  --security-opt systempaths=unconfined --cap-add SYS_ADMIN -v "$PWD":/src:ro oven/bun:1.5.0 sh -c '
  apt-get update -qq && apt-get install -y -qq bubblewrap git && mkdir /repo &&
  tar -C /src --exclude=target --exclude=.git --exclude=.task --exclude=.e2e -cf - . | tar -C /repo -xf - &&
  cd /repo && bun test ./tests/os/sandbox.os.ts --timeout=60000'
```

### Known limits

- A process outside the sandbox can do the write, for example through the Docker daemon, `launchctl` or a server that is already running.
- A read-only session can write configuration outside the locked paths that something unlocked reads later: `~/.gitconfig` (filters, signing program), shell or agent settings in the home folder, or a program early on `PATH` before a daemon restart. The git commands of the daemon run no `core.fsmonitor` program, hooks or templates named there, only the hooks installed in the clone itself (for hooks defined in `[hook]` sections, see the next limit); filters and the signing program named there do run. The daemon's git also follows `url.<base>.insteadOf`, `core.sshCommand` and merge drivers named there, and `credential.helper` for commands without a token. `insteadOf` can send a command that carries the forge token to another host. The git that a project's own commands call reads all of it.
- Hooks that `~/.gitconfig` defines in `[hook]` sections are off on git 2.56.1 (tested). Git 2.54.0 does not honour the switch and runs them, also with the token in their environment (tested). Other versions from 2.54 on were not tested. The git documentation says the switch turns off all hooks of an event, while git 2.56.1 still runs those of the hooks folder; a git version that follows the documentation would skip the project's hooks, and the tests in `packages/repo-git/tests/project-hooks.test.ts` would fail there.
- A project whose own `core.hooksPath` points outside the locked paths uses hooks that a read-only session can change. A `core.hooksPath` set through an include or in `config.worktree` is not read; the `hooks` folder of the git data is used then.
- The hooks of a project pass the daemon's git settings (hooks, templates and `core.fsmonitor` off, its own hooks folder) on to the git commands they start.
- On macOS a process that outlives a daemon crash can still change a working copy while its session is resumed.
- Absolute links or paths in a checkout (a Python virtual environment, for example) still lead from a working copy to the locked original.
- A projects root or the data directory that starts to lead elsewhere (a redirected link, a removed folder) stops read-only sessions until the daemon is restarted.
- `pig` with the real sandbox and `ocd` were not tested.
- A read-only session has an empty temporary folder, so pi extensions rebuild their caches when it starts. If pi then needs more than the 60 s `pi-acp` waits for its first answer, the session does not open.
- An agent that starts its own macOS sandbox inside this one fails to do so. Apple marks `sandbox-exec` deprecated.
- Files written outside the scratch folder (such as directly in `/tmp`, or by macOS `mktemp` without a template) are not cleaned up.
- Scratch folders under a root that no setting and no project names any more are not swept; delete them by hand.
- Without block sharing, copying a large checkout is slow and takes real disk space. Stopping the session or the daemon waits for a running copy, and nothing else is scheduled meanwhile.
- Stdio MCP servers run inside the sandbox too and cannot write to locked paths.
- A long projects root can push socket paths in the scratch folder past the OS limit of about 104 bytes.

## Smoke tests

`task test:smoke` runs real-agent tests. Each agent runs only when `SMOKE_<AGENT>_COMMAND` (full command line) and `SMOKE_<AGENT>_MODEL` (model id as the agent advertises it) are set and the command is on `PATH`. `<AGENT>` is `PI`, `PIG`, `OPENCODE` or `CLAUDE`. Unset variables skip the test with the reason.

`PIG` runs PiG through `pi-acp --runtime pig`, with `PATH` stripped of Node and an echo MCP server delivered through the Go bridge. Build both first: `cargo build -p pi-acp`, then `CGO_ENABLED=0 go build -trimpath -o pi-acp-pig-bridge .` in `crates/pi-acp/pig-bridge`, and copy the bridge next to `target/debug/pi-acp` (or set `PI_ACP_PIG_BRIDGE`). PiG reads its own agent directory (`~/.pig/agent`), so configure there a provider built into PiG (not a TypeScript extension) and pass its model id, for example `SMOKE_PIG_COMMAND="$PWD/target/debug/pi-acp --runtime pig" SMOKE_PIG_MODEL=<provider/model> task test:smoke`.

- Real turns cost tokens and need the agent's login, so CI does not run them.
- The pi test needs a pi-acp that reports `_meta.piAcp.usage`: build this repo's `cargo build -p pi-acp`. An older installed pi-acp may report none, and the usage check fails.
- The reviewer check asks the model to write through its shell, under the real sandbox: the write into the scratch folder must happen and the write into the checkout must not. A model that refuses to run the command fails the test.
