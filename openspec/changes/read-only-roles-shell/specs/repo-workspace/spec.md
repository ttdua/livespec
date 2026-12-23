## MODIFIED Requirements

### Requirement: Git CLI adapter
The package SHALL provide a `GitPort` adapter that runs the system `git` binary and passes `describeGitContract`. It MUST pass credentials only through the environment of the command that needs them, never through arguments, URLs or config files, and MUST disable interactive prompts. Commands that carry credentials MUST NOT run repository hooks or a filesystem monitor configured in the repository, and no command SHALL run a filesystem monitor named in a git configuration file.

#### Scenario: Adapter passes the contract suite
- **WHEN** `describeGitContract` runs against the git CLI adapter with a local bare remote
- **THEN** every contract test passes

#### Scenario: Token is not in the process arguments
- **WHEN** the adapter clones with a token through a recording command runner
- **THEN** no recorded argument of any git command contains the token

#### Scenario: Planted hook does not see the token
- **WHEN** a `pre-push` hook and a `core.hooksPath` pointing to it that write their environment to a file are added to a clone, and the adapter pushes with a token
- **THEN** the push succeeds and the hook did not run

#### Scenario: No prompt without credentials
- **WHEN** the adapter fetches from the authenticated test server without credentials
- **THEN** it returns an error with code `unauthorized` instead of waiting for input

#### Scenario: Fsmonitor of the user configuration does not run
- **WHEN** `~/.gitconfig` names a `core.fsmonitor` program and the adapter reads the status of a clone
- **THEN** the program did not run

## ADDED Requirements

### Requirement: Hooks of the project only
The commits, merges and new worktrees the application makes SHALL run the hooks installed in the clone: those in its `hooks` folder, or in the `core.hooksPath` of the clone's own configuration when it has one. No git command of the application SHALL run a hook that comes from the user or system configuration, neither from a hooks folder named there nor from a hook defined in a configuration file (git 2.54 and later), and a new clone MUST NOT receive hooks from a configured template folder. Hooks defined in the clone's own configuration file SHALL NOT run either. On a git that cannot switch such hooks off by event (seen with 2.54.0), those defined in a configuration file are not stopped, also for commands that carry credentials. On every other git, commands that carry credentials run no hooks at all, as *Git CLI adapter* says.

#### Scenario: Lefthook hooks run
- **WHEN** `lefthook install` was run in a clone with `pre-commit`, `commit-msg`, `pre-merge-commit` and `post-checkout` commands, and the application adds a worktree, commits in it and merges its branch
- **THEN** each of the four commands ran

#### Scenario: Failing project hook stops the commit
- **WHEN** the clone's `pre-commit` hook fails and the application commits
- **THEN** the result is an error and no commit is made

#### Scenario: Hook of the user configuration does not run
- **WHEN** `~/.gitconfig` sets `core.hooksPath` to a folder with `pre-commit` and `post-checkout` hooks, and the application adds a worktree, commits and merges in a clone with hooks of its own
- **THEN** the hooks of that folder did not run and the clone's hooks did

#### Scenario: Hook defined in a configuration file does not run
- **WHEN** `~/.gitconfig`, or a file it includes conditionally, defines a `[hook]` for `pre-commit`, `post-checkout` and `reference-transaction`, and the application commits, adds a worktree, fetches, and clones with a token, on git 2.56
- **THEN** the defined program never ran, and the clone's own `pre-commit` and `post-checkout` hooks did

#### Scenario: Template hooks do not reach a clone
- **WHEN** `~/.gitconfig` sets `init.templateDir` to a folder with a `pre-commit` hook and a project is cloned
- **THEN** the clone holds no such hook
