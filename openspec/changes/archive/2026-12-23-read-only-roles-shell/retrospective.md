# Retrospective: read-only-roles-shell

## Wins

- One enforcement point at the agent's start covers every agent. Real sessions of `pi`, `opencode` and `claude` were refused each write into the checkout.
- Trying the attacks for real paid off. Reproduced and closed: a lock escaped by renaming a parent folder, the daemon led to write into the checkout through a prepared git folder, a redirected root link, a replaced `bwrap`, and programs named in the user's git configuration.

## Misses

- The slow start of `pi` in an empty temporary folder was found only by the smoke test of the last planned task.
- The first plan said nothing about the user's git configuration, although a read-only session can write it. The whole-branch review found it.
- A small test commit was left out of its lane merge and noticed only when its branch could not be deleted.

## Plan deviations

- Tasks 8 (hooks of the project only) and 9 (start limit of `pi-acp`) were added during apply, on the owner's decision.
- The review of task 9 led to a change in the pool: stopping a session now ends an agent that is still starting.
- The Linux sandbox also uses its own user and process namespaces, because a detached child outlived its session.

## Skill and workflow compliance

- Every task had a review, and both iterations a whole-branch review. The small commits after the last review had none of their own.
- The owner's rule on comments changed during apply and was applied to all code of the change.

## Surprises

- Git 2.54 and later run hooks defined in configuration files. The switch by event works on 2.56.1 and is ignored by 2.54.0.
- macOS access lists can deny a folder search while the mode looks right.
- Bun's recursive `rm` fails on a folder with mode `0555`.

## Promote candidates

- Threat models for agent sessions should list what the daemon reads from the home folder.
- Check that a lane branch is fully merged before removing its worktree.
