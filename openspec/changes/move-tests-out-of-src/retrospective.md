# Retrospective

## Wins

- A trial move in a throwaway clone came before the plan. It gave real numbers and found the two tests that read their own folder.
- Comparing tests by file, class and name, not by count, proved that no test was lost.
- Planting a violation for each path-based guard showed that every one still fails.

## Misses

- The move script picked files by name, the habit this change removes. It left eight test support files in `src/`. The task review found seven, an import graph the eighth.
- The first fix report of Task 4 claimed two edits that were not in the code. The re-review read the code and caught it.

## Plan deviations

- Eight more files moved than planned, in a second commit.
- The lint rule judges the path after `src/`, and accepts `.svelte` or `.d` before the last extension.
- Guards list folders as separate patterns, because a dead branch of `{src,tests}` hides behind a live one.

## Skill and workflow compliance

- Each task had an implementer and a separate reviewer. Tasks 3 and 4 needed one and two fix rounds.
- One implementer used `sed -i` once, against the project rule. The result was checked in the diff.

## Surprises

- An override in the root lint file has no effect on `packages/adapter-bun`, which has its own configuration. The fork repeats the list, and a test keeps both equal.
- `upgrade-bun-1-5` was merged but not archived. Archiving it later would have overwritten three requirements of this change.

## Promote candidates

- When code is sorted into production and test, check the result with an import graph, not only by name.
