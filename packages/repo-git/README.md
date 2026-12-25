# @livespec/repo-git

Git adapter for livespec. Provides `GitCli`, a `GitPort` implementation that runs the system `git`
binary, and the `CommandRunner` seam it spawns processes through.

Requires `git` 2.38 or later on `PATH`; older versions make every call fail with `failed`.

## API

```ts
import { noopLogger } from "@livespec/contracts/system";
import { GitCli } from "@livespec/repo-git";

const git = new GitCli({ logger: noopLogger });
await git.clone("https://example.com/o/r.git", "/data/o/r", { username: "u", token });
```

| Option             | Default  | Meaning                                              |
| ------------------ | -------- | ---------------------------------------------------- |
| `logger`           | required | Receives the failures that keep the result of a call |
| `runner`           | Bun      | Spawns `git`; replace it to record or fake commands  |
| `env`              | none     | Extra environment for every command                  |
| `localTimeoutMs`   | 60 000   | Timeout of local commands                            |
| `networkTimeoutMs` | 600 000  | Timeout of `clone`, `fetch` and `push`               |

## Clone progress and cancel

`clone` takes optional `{ signal, onProgress }`. `onProgress` receives `{ phase, percent }` parsed
from `git clone --progress` (a successful clone ends at `resolving` 100). Aborting the signal kills
git, removes what the call created and returns `failed` with `details.cancelled === true`.
`RepoWorkspace.openProject` turns this into throttled `project.clone-progress` and
`project.clone-finished` events when built with `bus`, `clock` and `ids` and called with
`events: { projectId, host }`.

## Credentials

A token reaches git only through the environment of the one command that needs it, by a one-shot
credential helper. It never appears in arguments, URLs or config files, prompts are disabled, and
every returned error message has the token replaced by `***`.

## Known limitations

- Without `force`, a worktree with an initialised submodule is never removed (`dirty`): the
  submodule's repository lies in the worktree's git directory and may hold commits that were not
  pushed. A submodule that was only deinitialised counts too, as it does for git.
- `removeChange` does not delete unit branches that no longer have a worktree (needs a
  branch-listing port method).
- The host of `origin` is not pinned: credentialed calls re-check the URL scheme and refuse
  embedded credentials, but an `https` origin rewritten to another host still receives the token.
- Child git processes inherit only `PATH`, `HOME`, `TMPDIR` and `LANG`; pass proxy or CA variables
  (`HTTPS_PROXY`, `NO_PROXY`, `SSL_CERT_FILE`, `GIT_SSL_CAINFO`) through `GitCliOptions.env`.

## Testing

`@livespec/repo-git/testing` exports `recordingCommandRunner`, which records the arguments and
environment of each command.
