## Design Summary

Issue #398, left open by `launch-without-model` (#368). A session that waits to start, or an idle session that waits to be woken, must not be forgotten because one read failed.

**Today**

- When trying a waiting launch throws before a slot is held, for example because the project settings cannot be read once, the pool forgets the launch. The session stays `pending` and no later change starts it; only a restart of the app does.
- A waiting wake is forgotten the same way. Its Input stays queued until something else schedules a delivery to that session.

Both were reproduced with the real pool on scripted ports: one failed read of the settings, of the offered models, of the settings for a launch that already has a decision, and one failed slot request for a launch and for a wake. After an unrelated change, all five were still stuck.

**After this change**

1. A waiting launch or wake whose attempt throws keeps waiting and is tried again at the next scheduler run.
2. A lasting failure does not loop: a failed attempt starts no new attempt by itself.
3. Every failed attempt is logged with the session, the kind of request and the error name, never the error message.
4. A launch that fails after its slot was taken still ends as `failed`, as today.
5. A session that is stopped is no longer tried, as today.

**Limit:** there is no timer. When nothing else happens in the app, the request waits for the next event that runs the scheduler, such as a turn that ends, a freed slot or a changed setting.

## Alternatives Considered

### Alternative A: Keep every request whose attempt throws
- **Approach**: a thrown attempt counts as "still waiting", for launches and wakes alike.
- **Pros**: one rule for both kinds; removes the cause; a lasting failure cannot loop, because a waiting request starts no new run.
- **Cons**: a request that always fails is tried, and logged, at every scheduler run until its session ends.

### Alternative B: Keep launches only
- **Approach**: the same rule, for launches alone, as the issue words it.
- **Pros**: the smallest change of behaviour.
- **Cons**: needs a distinction between the two kinds and leaves the same fault for wakes.
- **Why not chosen**: a stored Input would still get stuck after one failed read, and a second issue would be needed for the same cause.

### Alternative C: Add every pending session again at each run
- **Approach**: each scheduler run reads the stored `pending` sessions and adds the missing ones.
- **Pros**: also covers requests lost for other reasons.
- **Cons**: one more read at every run, which can fail too; a second source for what waits; does not cover wakes.
- **Why not chosen**: it repairs the loss afterwards instead of preventing it.

## Agreed Approach

Alternative A, chosen by the owner. It fixes the cause in one place and gives launches and wakes the same guarantee.

## Key Decisions

Decided by the owner:

- Wakes are included, beyond the wording of the issue.

Existing requirements of `session-pool` involved:

- "Waiting launches follow changes" names the changes that try waiting launches again. It stays as it is; this change makes sure the launch is still there to be tried.
- The slot requirement says that a request without a free slot waits. It does not say what happens when the attempt throws. This change adds a requirement for that and alters no specified one.
- The session states requirement says that a failed creation ends as `failed`. This stays.

Out of scope:

- A timer that retries without an event.
- A limit on the number of attempts.

## Open Questions

None.
