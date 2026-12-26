## Why

A Shaping can be referenced since #195 and has a dialog since #56, but the chat does not use this fully. `Add to Shaping…` is a plain list without a search, unlike `Send to change…`. A chip prefilled from a Shaping or change dialog always references version 1, so it can say `changed` as soon as it is sent, and an agent that reads the item is told the same. The orchestrator also parses routing targets with its own copy of the reference format. Closing these gaps lets users name a Shaping as easily as a change and makes `changed` mean a real change (issue #232).

## What Changes

**Prefilled chip of a change or Shaping**
- From: the chip always references version 1.
- To: the chip references the version the dialog shows.
- Reason: both versions rise as the work goes on, so version 1 reads as `changed` although nothing changed since the user looked.
- Impact: non-breaking. Messages already stored keep the version they were sent with.

**`Add to Shaping…`**
- From: a list of the open Shapings.
- To: a search box above the list. An empty box lists every open Shaping; a text lists the open Shapings the reference search finds.
- Reason: scanning the list does not scale, and `Send to change…` already searches this way.
- Impact: non-breaking.

**Routing targets**
- From: the orchestrator parses `ref:change/…` and `ref:shaping/…` with its own pattern.
- To: it uses the shared reference parser and accepts only changes and Shapings.
- Reason: one definition of the reference format.
- Impact: a target whose version is above the safe integer range is now refused. No specified behaviour changes.

**States of the redirect searches** (added after the brainstorm)
- From: `Send to change…` reads `No open change` while its search runs and when it fails.
- To: both searches read `Searching…` while they run and `Search unavailable` when they fail.
- Reason: with a list of all open Shapings one keystroke away, a false `No open Shaping` would be plain to see. Both steps share the code.
- Impact: non-breaking.

The `@` search already finds Shapings; it gains a scenario and a journey.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ui-chat`: *Composer prefilled from the dialog below* states the version of change and Shaping chips; *Redirect a message* adds the search of `Add to Shaping…`; *Livespec references in the composer* gains a scenario for Shapings, with its rule unchanged; a new requirement covers the states of the redirect searches.

## Impact

- Code: `packages/orchestrator` (target parsing), `packages/shapings` (the detail read returns the reference version), `apps/web` features `references`, `timelines` and `chat`.
- API: `ShapingDetail` of `@livespec/shapings` gains one field. No new dependency, migration or remote function.
- Tests: six journeys and two technical checks with their recorded cache.
- Not included: a backfill of Shapings stored before #195, the version of issue and pull request chips (#405), and of request chips (noted in #249).
