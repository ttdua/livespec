## Design Summary

The web UI shell of the livespec workbench and the two-panel dialog system
that every later UI change (#50–#59, #64) builds on. Scope, out of scope and
acceptance criteria come from issue #49 and are settled; the binding design is
`10-user-and-web-ui.md` §5 (dialog stack) and §6 (one dialog layout), and
`30-platform.md` §1 (tech stack: shadcn-svelte + Tailwind CSS 4, remote
functions with `query.live` and `.reconnect()`).

What the change delivers:

- **Layout.** A project screen with the navigation `Shapings | Changes | Specs`
  and a "waiting for you" badge with the number of open requests. The tab
  contents are placeholders; `ui-board` and `ui-specs-view` fill them.
- **Dialog stack.** Any item opens as a dialog over the current view; an item
  opened from a dialog stacks on top. Every dialog has the two-panel layout:
  the main panel (the item) and the related panel (linked items grouped by
  relation, groups fixed per item kind). A breadcrumb lists the stack; a crumb
  click closes the dialogs above it; `Esc` closes the top dialog only; lower
  dialogs stay visible, dimmed, at a small offset.
- **State kept.** Closing the dialogs above restores the one below exactly
  (scroll position, expanded rows, form input).
- **Draft answers persist.** A draft (choice, notes, comments) of a closed
  dialog is saved and restored when the same item is opened again.
- **Deep links.** Every stack has a URL; reloading it reopens the same stack in
  the same order.
- **Live content.** Live data reaches the browser over SSE through `query.live`,
  without polling; `form` and `command` call `.reconnect()` on the live queries
  they affect. A dialog whose item changes shows "Content changed" with a
  reload action.
- **Design system and shortcuts.** shadcn-svelte + Tailwind CSS 4 with design
  tokens; a keyboard shortcut registry (global and per-dialog scopes).
- **Extension point.** A registry of dialog kinds: each later UI change
  registers its kind (main panel, related groups) without touching the shell.
  This change ships the frame, a "not found" dialog and a test fixture kind.

Existing requirements involved:

- `app-daemon` › Access token, Host and Origin checks: SSE streams of
  `query.live` are ordinary same-origin requests and pass the same checks.
- `composition-root` › Composition root, Request scope per HTTP request: new
  adapters (draft store, item sources, attention source) are bound in the one
  composition root; remote functions resolve them from the request scope (live queries from the app scope). The
  Composition root requirement is altered: it lists every migration and token,
  so it gains the new migration and the three new bindings.
- `domain-contracts` › EventBus delivery, Domain event catalog: live queries
  subscribe to the existing bus and events (`request.opened`,
  `request.answered`, ...); no event is added.

## Alternatives Considered

### Alternative A: Draft answers in browser `localStorage`
- **Approach**: keep drafts per dialog key in `localStorage`.
- **Pros**: no server code, no migration.
- **Cons**: the origin is `127.0.0.1:<port>`; when the app starts on another
  port the drafts are lost; not shared between browsers.
- **Why not chosen**: the design says a draft survives closing; losing it on a
  port change breaks that promise.

### Alternative B: Rebuild dialog state from serialized snapshots
- **Approach**: unmount lower dialogs and restore scroll, expanded rows and form
  input from a stored snapshot when they become the top again.
- **Pros**: fewer mounted components for deep stacks.
- **Cons**: every dialog kind must serialize its state; easy to miss a field,
  which breaks "restores exactly".
- **Why not chosen**: keeping every dialog of the stack mounted gives exact
  restoration for free; stacks are shallow in practice.

### Alternative C: Waiting-for-you count added to `domain-contracts`
- **Approach**: add a requests read port to the shared contracts now.
- **Pros**: one place for every port.
- **Cons**: changes a specified capability for a port owned by `requests`
  (wave 7), before its design exists.
- **Why not chosen**: a small read port owned by the web app, bound to an empty
  adapter, lets `requests` rebind it later without touching shared contracts.

## Agreed Approach

- Drafts are stored server-side in SQLite, in one generic table keyed by the
  dialog key (Alternative A rejected). This adds one migration.
- Every dialog of the stack stays mounted; lower ones are dimmed (Alternative B
  rejected). State restoration needs no serialization.
- The badge reads a web-app-owned attention read port, bound to an empty
  adapter until `requests` binds the real one (Alternative C rejected).
- The stack is encoded in the URL; opening a dialog pushes a history entry, so
  `Esc` and the browser Back button both close the top dialog. A reload rebuilds
  the stack in order; scroll position is not restored after a reload.
- Dialog kinds are registered through a registry; later UI changes add kinds.
- Project navigation is route-based; tab contents are placeholders.

## Key Decisions

- Server-side draft storage (one migration, generic table).
- All stacked dialogs stay mounted.
- Web-app-owned attention read port with an empty adapter; `domain-contracts`
  unchanged.
- URL-encoded stack with one history entry per opened dialog.
- Dialog-kind registry as the extension point; fixture kind for tests.
- New dependencies (Tailwind CSS 4, shadcn-svelte and its primitives) are in the
  approved scope of issue #49.

## Open Questions

None. The issue lists no open questions; the choices above were confirmed by
the user.
