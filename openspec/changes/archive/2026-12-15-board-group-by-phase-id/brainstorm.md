## Design Summary

The Changes board (`ui-board`, requirement "Changes list groups") groups started, open changes by the **phase id** of their current phase, in the order of the pinned workflow pack's flow, instead of by phase kind. A pack whose flow has two phases of one kind (for example `review-1` and `review-2`, both kind `review`) then shows two groups in flow order instead of one merged `Review` group.

Why: the phase id is the change's real position in the workflow. The lifecycle identifies phases by id (current phase, gate approvals, return to phase, phase iterations); the kind only classifies a phase (allowed checks, session type). Two phases of one kind can have different gates, checks and skills. The board answers "which step is each change at", so its groups follow the workflow's steps. Pack manifest validation already accepts two phases of one kind (only ids must be unique), so the gap is live today, not hypothetical.

This alters the specified requirement "Changes list groups" in `openspec/specs/ui-board/spec.md` (item 2: "One group per phase kind in flow order: `Define` (`specify`), `Plan`, `Build`, `Review` and `Ship`"). It also touches the "Board read" requirement only in that the board read stays a fixed number of service reads.

### Behaviour

- Group order stays: `Not started`, then one group per phase id in flow order, then `Closed` (folded). Empty groups stay hidden; row content, row order, outcome and actions are unchanged.
- **Flow order across pack versions.** A project uses one pack at a time (the pack switch guard refuses a switch while a change is open), but a pack update does not block on open changes, so open changes may pin different versions of that pack. Only open started changes count (closed changes are always in `Closed`).
  - The order follows the newest pinned version's flow (highest version number among open changes' pins): the project's current workflow.
  - A phase id that only an older pinned version has is placed right after the phase that precedes it in that older version's flow (or first, if it is that version's first phase), so it keeps its place in the workflow rather than drifting to the end.
  - A phase id found in no readable flow (for example the version cannot be read) goes after every flow phase, before `Closed`, ordered by id, so no change disappears from the board.
  - Identity is the id: one id with different kinds across versions is one group.
- **Label:** the phase id, with `-` and `_` turned into spaces and each word capitalised (`review-1` → `Review 1`). The bundled `agent-skills` pack has ids `define`, `plan`, `build`, `review`, `ship`, so its board shows `Define`, `Plan`, `Build`, `Review`, `Ship` exactly as today.
- **Request budget:** the board keeps one `getBoard` remote request per view and a fixed number of service reads per board read, whatever the number of changes or pinned versions.

### Goals
- A project on a pack with phases `review-1`, `review-2` (both kind `review`) shows `Review 1` and `Review 2` as separate groups in flow order.
- Bundled-pack boards unchanged; board request count unchanged.

### Non-goals
- No change to the Shapings view, row content, live updates or board actions.
- No change to pack manifest validation (kinds may repeat).
- No display of the phase kind on the board.

### Anti-goals
- Any read per change or per pinned version when building the board.
- A change missing from the board because its flow cannot be read.

## Alternatives Considered

### Alternative A: Keep kind groups, split only when a kind repeats
- **Approach**: group by kind; when the flow has two phases of one kind, split that kind into per-id groups.
- **Pros**: smallest visible change.
- **Cons**: two grouping rules; a phase's group and label change when a pack update adds or removes a sibling phase of the same kind.
- **Why not chosen**: unstable labels and a rule users cannot predict, compared with one rule (group by id).

### Alternative B: Kind groups, phase id shown on each row
- **Approach**: keep the five kind groups and show the current phase id on every row.
- **Pros**: no grouping change.
- **Cons**: still merges two distinct steps into one group; users must read each row to see where a change is.
- **Why not chosen**: does not answer "which step is each change at" at the group level.

### Alternative C: Refuse repeated kinds in pack manifest validation
- **Approach**: make a phase kind unique per manifest.
- **Pros**: board needs no change.
- **Cons**: defeats custom packs (for example a two-round review); moves the problem instead of solving it.
- **Why not chosen**: restricts the workflow-packs capability to fit a display limitation.

## Agreed Approach

Group by phase id in flow order with title-cased id labels (the design above). It uses one rule for every pack, matches how the lifecycle identifies phases, keeps the bundled board identical because its ids title-case to the current labels, and survives pack updates through the version-merge ordering.

## Key Decisions

- Group key is the phase id, not the kind (user approved).
- Flow order comes from the newest pinned version among open changes; ids only in older versions are inserted after their predecessor in their own flow (user approved).
- Ids in no readable flow go before `Closed`, ordered by id (my call: no change may vanish).
- Label is the id title-cased with `-`/`_` as spaces; no kind-based label table (user approved).
- Board stays at a fixed number of service reads and one `getBoard` request.

## Open Questions

None.
