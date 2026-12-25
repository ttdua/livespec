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

The agent process of a `shaping`, `scout`, `reviewer` or `verifier` session, and everything it starts, runs under [`nono`](https://github.com/nolabs-ai/nono) on macOS and Linux, without its snapshot and rollback feature. All four roles work in the real checkout.

Install `nono` 0.84.x, the only versions livespec is tested with: `brew install nono` (check `nono --version`; Homebrew may move past 0.84), or a release archive of [v0.84.0](https://github.com/nolabs-ai/nono/releases/tag/v0.84.0), verified against its `SHA256SUMS.txt`, with `nono` on the daemon's `PATH`. Where the check fails (`nono` missing, another version, a data directory in a temporary folder, a write that was not refused), these roles are not launched and the session shows a warning with the reason. `bwrap` is no longer used.

### What a session may write

| Role                   | Writable                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| All four               | Its scratch folder, `/tmp`, on macOS the temporary folders below `/var/folders`, the device files programs need, and its agent's folders (below) |
| `reviewer`, `verifier` | Also the build folders of its checkout and the toolchain caches (below)                                                                          |

| Profile                                 | Agent folders and files                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------- |
| `pi`, `pig`                             | `~/.pi` or `~/.pig`, `~/.cache/pi` (`~/.agents` is read)                              |
| `opencode`                              | the `opencode` folders in `~/.config`, `~/.local/share`, `~/.local/state`, `~/.cache` |
| `claude`                                | `~/.claude`, `~/.claude.json`, `~/.npm` (`npx` starts it), the macOS keychain folder  |
| `pi`, `pig` with a `claude-code/` model | also `~/.claude`, `~/.claude.json`, the macOS keychain folder                         |

- Toolchain caches: the download folders of cargo (`~/.cargo/registry`, `~/.cargo/git`, with its lock files), Go (`~/go/pkg/mod`, the build cache), bun, npm, pnpm, uv and pip, at their default places. Caches moved by an environment variable are not opened. Programs stay locked: `~/.cargo/bin`, `~/.rustup`, `~/go/bin`, `~/.bun/bin`.
- A folder or file that does not exist when the agent starts is not opened. A cache that is linked into a locked or program folder stays closed, without a warning.
- The projects root, the root of every stored project and the data directory are readable and locked, apart from the scratch folder and the build folders. Writing, deleting, moving and renaming a parent folder are refused. Elsewhere in the home folder only what the agent, the toolchains and git need is readable.
- On macOS file modes and times are refused like content, and `/bin/ps` runs outside the sandbox.
- `HOME` of the daemon must name the user's home folder: the agent, git and the toolchains look their folders up there.
- `nono` drops `NODE_OPTIONS`, `NODE_PATH`, `PYTHONPATH`, `GOFLAGS`, `JAVA_TOOL_OPTIONS`, `LD_*` and `DYLD_*` (among others) from the agent's environment. `NONO_*` variables of the daemon reach neither `nono` nor the agent.

A session does not start, with a warning that names the kind of folder, when:

- a state folder or file, or the keychain folder, is linked into a project or the data directory, or a state folder holds one;
- a state folder or file is linked into a program folder;
- an opened agent folder is, or holds, the home folder or is `~/.local`;
- the projects lie in a temporary folder.

A writable file that is a symbolic link is not opened. A `~/.claude.json` that is a link (dotfile managers) therefore stays locked, and `claude` may not start.

### Build folders

For `reviewer` and `verifier` these folders of the checkout are writable: the folders git ignores; the missing folders a tracked `.gitignore` names plainly (created first); and the folders of the project setting **Writable folders** (project settings, one path per line, relative to the worktree, created when missing).

- Never opened: a folder that git does not ignore, holds a tracked file or a git repository, is reached through a link, or touches the clone's hooks folder. `node_modules`, `.venv`, `venv`, `vendor` and unknown dot folders are opened only when the setting names them.
- One warning of the session names, with the reason, every folder of the setting that is not opened, and every other folder that stays closed because it holds a git repository (`git-data`) or could not be checked (`failed`). Remove the repository, for example one a test left in `target/tmp`, and the next session opens the folder. Other folders stay closed without a warning.
- Build folders and caches are shared with every other use of the worktree and the host. A session can leave a changed program or a link there, which a later `Verify`, an implementer or your own build, running outside the sandbox, executes or writes through. The lock protects the source against the mistakes of a model, not against an agent that prepares an attack.
- An ignored folder that holds data (a local database, uploads) is writable for these roles.

### Scratch folder

`<projects root>/.livespec/<installation>/<session id>/`; its `tmp/` subfolder is the session's `TMPDIR`. It is removed when the session ends; leftovers are swept at daemon start.

### Linux

- A session can change the mode, owner and times of files its user owns, locked ones included: Landlock does not cover these calls ([nono #914](https://github.com/nolabs-ai/nono/issues/914)). File contents stay locked. A changed mode can make a worktree dirty.
- There is no process namespace: a process that leaves the agent's process group outlives its session and keeps the same limits. If it replaces a build folder before the sandbox of a later session starts, that session may be able to write outside its folders. End leftover processes before you run a new review.
- `/usr/libexec` and `/usr/include` are readable, so that C compilers work.

The behaviour tests run on macOS with `task test:os`. On Linux run `bun test ./tests/os/sandbox.os.ts --timeout=60000` as an ordinary user, with `git` and `nono` 0.84 installed; a default Docker container is enough.

### Before going back to an earlier version

An earlier version refuses settings and verdicts it does not know. Before going back, no project may have been saved with this version, or the `writableFolders` key has to be removed from `projects` and `project_settings_versions`; the same holds for an `unclear` verdict in `review_finding`.

### Known limits

- A process outside the sandbox can do the write, for example through the Docker daemon, `launchctl`, a server that is already running or the background service of `opencode`.
- A session can change state that something unlocked reads later: extensions in `~/.pi`, settings in `~/.claude`, packages in the npm or bun cache. A program folder kept inside an opened state folder or cache is not covered.
- A project whose own `core.hooksPath` points into a temporary folder or an opened agent folder or cache uses hooks that a read-only session can change. A `core.hooksPath` set through an include or in `config.worktree` is not read; the `hooks` folder of the git data is used then.
- Hooks that `~/.gitconfig` defines in `[hook]` sections are off on git 2.56.1 (tested). Git 2.54.0 does not honour the switch and runs them, also with the token in their environment (tested). Other versions from 2.54 on were not tested. The git documentation says the switch turns off all hooks of an event, while git 2.56.1 still runs those of the hooks folder; a git version that follows the documentation would skip the project's hooks, and the tests in `packages/repo-git/tests/project-hooks.test.ts` would fail there.
- The hooks of a project pass the daemon's git settings (hooks, templates and `core.fsmonitor` off, its own hooks folder) on to the git commands they start.
- A projects root that is the home folder is refused by `nono`, and the read-only roles do not start. Use a dedicated projects root (the default is one).
- A projects root or the data directory that starts to lead elsewhere (a redirected link, a removed folder) stops read-only sessions until the daemon is restarted.
- Files written outside the scratch folder (such as directly in `/tmp`, or by macOS `mktemp` without a template) are not cleaned up.
- Scratch folders under a root that no setting and no project names any more are not swept; delete them by hand.
- A read-only session has an empty temporary folder, so pi extensions rebuild their caches when it starts. If pi then needs more than the 60 s `pi-acp` waits for its first answer, the session does not open.
- An agent that starts its own macOS sandbox inside this one fails to do so (`sandbox_apply: Operation not permitted`). Apple marks `sandbox-exec` deprecated.
- Compilers outside the system folders and the home toolchains (for example in `/opt` or `/nix` on Linux) may be closed.
- A long projects root can push socket paths in the scratch folder past the OS limit of about 104 bytes.
- `pig` and `ocd` were not tested with the real sandbox, and no real agent was tested on Linux.

## Smoke tests

`task test:smoke` runs real-agent tests. Each agent runs only when `SMOKE_<AGENT>_COMMAND` (full command line) and `SMOKE_<AGENT>_MODEL` (model id as the agent advertises it) are set and the command is on `PATH`. `<AGENT>` is `PI`, `PIG`, `OPENCODE` or `CLAUDE`. Unset variables skip the test with the reason.

`PIG` runs PiG through `pi-acp --runtime pig`, with `PATH` stripped of Node and an echo MCP server delivered through the Go bridge. Build both first: `cargo build -p pi-acp`, then `CGO_ENABLED=0 go build -trimpath -o pi-acp-pig-bridge .` in `crates/pi-acp/pig-bridge`, and copy the bridge next to `target/debug/pi-acp` (or set `PI_ACP_PIG_BRIDGE`). PiG reads its own agent directory (`~/.pig/agent`), so configure there a provider built into PiG (not a TypeScript extension) and pass its model id, for example `SMOKE_PIG_COMMAND="$PWD/target/debug/pi-acp --runtime pig" SMOKE_PIG_MODEL=<provider/model> task test:smoke`.

- Real turns cost tokens and need the agent's login, so CI does not run them.
- The pi test needs a pi-acp that reports `_meta.piAcp.usage`: build this repo's `cargo build -p pi-acp`. An older installed pi-acp may report none, and the usage check fails.
- Put `nono` 0.84 on `PATH`: the reviewer check runs under the real sandbox.
- The reviewer check asks the model to write through its shell: the writes into the scratch folder and into the opened `target/` must happen and the write into the checkout must not. A model that refuses to run the command fails the test.
