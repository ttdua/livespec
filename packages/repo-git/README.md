# @livespec/repo-git

Git adapter for livespec. Provides `GitCli`, a `GitPort` implementation that runs the system `git`
binary, and the `CommandRunner` seam it spawns processes through.

Requires `git` 2.32 or later on `PATH`; older versions make every call fail with `failed`.

## API

```ts
import { GitCli } from "@livespec/repo-git";

const git = new GitCli();
await git.clone("https://example.com/o/r.git", "/data/o/r", { username: "u", token });
```

| Option             | Default | Meaning                                             |
| ------------------ | ------- | --------------------------------------------------- |
| `runner`           | Bun     | Spawns `git`; replace it to record or fake commands |
| `env`              | none    | Extra environment for every command                 |
| `localTimeoutMs`   | 60 000  | Timeout of local commands                           |
| `networkTimeoutMs` | 600 000 | Timeout of `clone`, `fetch` and `push`              |

## Credentials

A token reaches git only through the environment of the one command that needs it, by a one-shot
credential helper. It never appears in arguments, URLs or config files, prompts are disabled, and
every returned error message has the token replaced by `***`.

## Known limitations

`removeChange` does not delete unit branches that no longer have a worktree (needs a branch-listing
port method).

## Testing

`@livespec/repo-git/testing` exports `recordingCommandRunner`, which records the arguments and
environment of each command.
