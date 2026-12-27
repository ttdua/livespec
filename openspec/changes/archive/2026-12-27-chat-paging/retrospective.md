# Retrospective: chat-paging

## Wins

- Trying to reproduce the claimed defects on the old code first showed that one claim was wrong and found another defect, the lost reading position, with a different cause than suspected.
- Reading pages from both sides of one position removed the merging code and the cause of the missing message together.
- The whole-branch review found old chips on a page that loads again. No task review could see it, because it needs a page to be dropped and an item to change.

## Misses

- The brainstorm stated the wrong label as a defect from reading the code alone. No run showed it.
- Task 2 added a migration and ran only the tests of its package, so three old-database fixtures of the app broke unnoticed until Task 5.
- The design first said that installing the older version rolls the migration back. The migrator refuses that.

## Plan deviations

- The position is stored while scrolling, not when the chat closes.
- The paging hook became several small hooks.
- The final fix wave added D10, reading cached chips again.
- `main` was merged twice. The second merge joined this change with the clarification questions of #261, and the migration was renumbered.

## Skill and workflow compliance

- Each task had its own implementer and reviewer. Task 5 needed one fix round, and there was one fix wave at the end.
- One implementer lost its connection while the machine slept. Its commits were kept, its missing report was replaced by a review of its raw outputs, and its browser run was repeated.
- The delta specs had to be rebased after the merge. Archiving the old text would have removed sentences that #261 had added to the same requirements.

## Surprises

- SvelteKit keeps the last value of a query whose refresh failed, so `ready` alone does not tell that a page is current.
- The list has already left the page when the scroll hook detaches.

## Promote candidates

- After merging `main`, compare every MODIFIED requirement of the change with the living spec again.
- A task that adds a migration also runs the composition tests of the app.
