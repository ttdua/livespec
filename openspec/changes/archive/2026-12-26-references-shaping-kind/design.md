## Context

`brainstorm.md` holds the agreed behaviour. This document covers how to build it.

Facts found in the code:

- `referenceOf` (`features/references/domain/reference-of.ts`) ignores the version it is given for `change`, `shaping`, `request` and `unit`. The composer already passes `ItemView.itemVersion`, which only the spec dialogs set.
- A change carries the version its index item uses (`Change.version`). A Shaping does not: `Shaping.version` counts every write, while the indexed one is `referenceVersion(steps)`, computed from the timeline rows and private to `packages/shapings`.
- `readVersioned` (`features/timelines/server/timeline-facts.ts`) reads an item again when an event arrives during the read. Only what `shapings.get` returns is covered by it.
- `openChangeHits` drops the hits the related read does not know as open. The related read holds every Shaping of the project with its open flag.
- The search argument is at most 200 characters, prefix included.

## Goals / Non-Goals

**Goals:**
- The chip and the reference index use one definition of an item's version.
- The search rules of the redirect menu are pure functions, testable without a component.

**Non-Goals:**
- A general search component shared with the `@` picker.
- New remote functions or server reads for the redirect menu.

## Decisions

### D1. `ShapingDetail` returns `referenceVersion` (public)

`shapings.get` reads the timeline rows before the sources, related issues and findings, and returns `referenceVersion`. The dialog item copies it to `itemVersion`.

- **Why:** the version comes from the same read as the shown data, so `readVersioned` keeps the two together. The reads share no transaction; with the rows read first, a write in between can only make the version older than the data, never newer. A chip may then say `changed` too early, but it never hides a change. And the rule stays inside `packages/shapings`.
- **Alternative: export the rule and read `timeline` in the dialog item.** That read lies outside `readVersioned`, so a finding recorded in between would give a version the dialog does not show.
- **Alternative: resolve the version in the reference index.** The dialog would depend on a second module for a fact the Shaping owns.
- **Cost:** one more query for each `get`, before the others.

The field is not named `version`, because `Shaping.version` already exists with another meaning. Its JSDoc states the difference.

### D2. `referenceOf` uses the given version for every kind

The default stays 1 for a dialog that gives none. The special case for direct kinds goes away, so a later dialog only has to set `itemVersion` (#249).

### D3. The redirect search rules live in `domain/redirect.ts`

- `redirectSearchText(step, text)` gives the text to search, or `undefined` when nothing is to be searched. It holds the prefixes and the rule that a blank Shaping text searches nothing.
- `shapingChoices(text, hits, related)` gives the Shapings to show: all open ones for a blank text, else the open ones among the hits, in search order. Titles and statuses come from the related read, which is live.
- `redirectEmptyText(step, state)` gives the text of an empty list for the search states of D4.

The hook only connects them to the query. The change step keeps searching with an empty text, as today.

### D4. Search states

The hook reduces the query to one state: `running`, `failed` or `settled`, the last also when nothing is searched. The menu shows `redirectEmptyText` when the list is empty. The states need a held and a failed request, so technical checks cover them, not journeys.

The search boxes take at most 196 characters, so the prefixed text always fits the argument.

### D5. `parseTarget` narrows `parseReference`

`parseTarget` keeps its signature. `parseReference` already checks the id with the pattern all id kinds share.

## Risks / Trade-offs

- [A Shaping stored before #195 is not found by text until its next event] → the empty box lists it.
- [Closed Shapings can fill the 20 results] → open ones rank first within a tier, and more text narrows the result.
- [The version bug was only read in the code] → its two journeys are run before the fix and must fail on `changed`.
- [The new box changes the page that existing recordings replay on] → the redirect journeys are replayed, and recorded again only when they fail because of the box.
- [When the related read fails, the menu still says that nothing is open, and the related panel reads `None`; both are so today] → left to #432.
