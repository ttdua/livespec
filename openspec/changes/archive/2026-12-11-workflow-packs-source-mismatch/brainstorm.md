## Design Summary

Issue #139: `PacksService.install` takes the pack id from the manifest `name` and ignores the install's `source` when a pack of that name exists. A source other than the recorded one can therefore add a version to an existing pack (for example a git source naming itself `agent-skills` becomes version N+1 of the bundled pack, and new Shapings pin it).

The change makes `install` refuse such an install with a new error `source-mismatch` before anything is stored. It touches the living spec `workflow-packs`, whose requirements "Immutable pack versions" (id = manifest `name`) and "Install creates versions only for new content" assume a single source per pack. The change adds a requirement; it does not alter an existing one.

Scope: `install` only. `update` already refetches the pack's own recorded source. The install/update endpoint and its UI are out of scope; this change is their prerequisite.

Behaviour:

- Same id, same source: install proceeds as today (identical content creates nothing, changed content creates the next version).
- Same id, different source: refused with `source-mismatch`, nothing stored. The error names the pack id, the recorded source and the given source.
- New id: install creates the pack as today.
- Source equality is by the normalised source (git url + ref, folder path, `bundled`), not by object identity or key order.

## Alternatives Considered

### Alternative A: Refuse a taken name
- **Approach**: A name owned by another source is an error. To use the second source, the author renames the pack in its manifest.
- **Pros**: no new identity rule; pack id stays the manifest `name`, as specified; project settings and pins keep naming a pack by a stable, human-readable id.
- **Cons**: two independent packs with the same name cannot coexist without the author's edit.
- **Why not chosen**: chosen.

### Alternative B: Derive a distinct pack id from the source
- **Approach**: on a taken name, store the pack under an id such as `name@<source hash>`.
- **Pros**: no author edit needed; both sources coexist.
- **Cons**: breaks "id = manifest `name`"; derived ids are opaque in project settings and logs; the manifest-name check in `update` must change; silently creates a look-alike of a bundled pack, which is the confusion the issue wants to prevent.
- **Why not chosen**: larger spec and identity change for a case no caller has yet.

### Alternative C: Allow a source change as an explicit "re-point" action
- **Approach**: a separate operation moves a pack to a new source.
- **Pros**: supports legitimate moves (repository renamed).
- **Cons**: needs a mutable `PackRecord.source` while the repository is insert-only; an endpoint-sized feature.
- **Why not chosen**: out of scope; can be added later without breaking A.

## Agreed Approach

Alternative A (confirmed by the user): refuse with `source-mismatch`. It is the smallest change that closes the take-over, keeps the specified id rule and leaves B and C open for later.

## Key Decisions

- New error code `source-mismatch`, details `packId`, `recorded`, `given`. `install` returns it in addition to `invalid-manifest`.
- The check runs after the manifest loads (the id is the manifest `name`) and before any write.
- Source equality uses a normalised comparison local to `@livespec/packs`, covering `bundled`, git (url + ref) and folder (path).
- The log line for a failed install keeps code and message only, as today (no source URLs in logs); the details carry the sources for the caller.

## Open Questions

None. The user confirmed Alternative A (refuse a taken name); the decision is recorded in `design.md`.
