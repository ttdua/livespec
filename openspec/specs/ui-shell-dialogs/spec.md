# ui-shell-dialogs Specification

## Purpose

Defines the web UI shell of the livespec workbench and the two-panel dialog stack every item opens in: Tailwind CSS 4 and shadcn-svelte design tokens, project navigation (`Shapings | Changes | Specs`) with a live waiting-for-you badge, a registry of dialog kinds, stacked dialogs with a breadcrumb, `Esc`, Back and a close control closing the top dialog, state kept while dialogs are open above, server-side draft answers, URL deep links, live data over SSE through `query.live` with a "Content changed" banner, and a keyboard shortcut registry.

## Requirements

### Requirement: Design system
The web app SHALL style its UI with Tailwind CSS 4 and shadcn-svelte components whose colours, radii and fonts come from design tokens defined once as CSS variables in `apps/web/src/app.css`, with a light and a dark theme selected by `prefers-color-scheme`. UI components SHALL live under `apps/web/src/lib/shared/components/ui/` and every module under `apps/web/src/` MUST import app code through `#lib`, never `$lib`.

#### Scenario: Tokens drive the theme
- **WHEN** the app is opened in a browser that prefers a dark colour scheme
- **THEN** the page background is the dark theme's `--background` token value, and in a browser preferring light it is the light theme's value

#### Scenario: No `$lib` imports
- **WHEN** `task test:unit` runs
- **THEN** a repository test fails if any file under `apps/web/src/` imports from `$lib`

### Requirement: Project navigation
The project screen at `/projects/<id>` SHALL show the project's repository name and the navigation `Shapings` (`/projects/<id>/shapings`), `Changes` (`/projects/<id>`, the default view) and `Specs` (`/projects/<id>/specs`), in that order, with the current entry marked `aria-current="page"`. Each view MUST show a placeholder until its own change fills it. An unknown or malformed project id SHALL give a 404 "Project not found" page.

#### Scenario: Default view is Changes
- **WHEN** the user opens `/projects/<id>` for an existing project
- **THEN** the navigation shows `Shapings`, `Changes`, `Specs` in that order and `Changes` is marked current

#### Scenario: Switching views
- **WHEN** the user clicks `Specs` in the navigation
- **THEN** the URL becomes `/projects/<id>/specs` and `Specs` is marked current

#### Scenario: Unknown project
- **WHEN** the user opens `/projects/<id>` for an id with no project
- **THEN** the response status is 404 and the page says "Project not found"

#### Scenario: Malformed project id
- **WHEN** the user opens `/projects/not-an-id`
- **THEN** the response status is 404 and the page says "Project not found"

### Requirement: Waiting-for-you badge
The project screen SHALL show a badge reading `<n> waiting for you` with the number of open requests waiting for the user in that project, read from the `AttentionSource` port, and SHALL hide the badge when the number is 0. The number MUST update live, without reloading or polling, when a `request.opened`, `request.revised`, `request.changes-requested`, `request.answered` or `request.withdrawn` event of that project is published. The composition root binds the attention source as the `composition-root` capability defines.

#### Scenario: Badge shows the count
- **WHEN** the bound `AttentionSource` reports 2 for the project
- **THEN** the project screen shows the badge "2 waiting for you"

#### Scenario: Badge hidden at zero
- **WHEN** the bound `AttentionSource` reports 0 for the project
- **THEN** no waiting-for-you badge is shown

#### Scenario: Badge updates live
- **WHEN** the project screen is open, the count changes from 1 to 2 and a `request.opened` event of that project is published
- **THEN** the badge shows 2 without a page reload

#### Scenario: Badge drops when a request stops waiting
- **WHEN** the project screen is open, the count changes from 2 to 1 and a `request.withdrawn` event of that project is published, and in a second case a `request.changes-requested` event
- **THEN** the badge shows 1 without a page reload

#### Scenario: Other projects' events are ignored
- **WHEN** a `request.opened` event of another project is published
- **THEN** the `AttentionSource` of the open project is not read again

### Requirement: Two-panel dialog layout
Every item SHALL open in a dialog with the same layout: a breadcrumb at the top, the main panel on the left showing the item in its kind's layout, and the related panel on the right listing the items linked to it, grouped by relation. The groups of a kind are fixed and shown in the kind's order even when empty (an empty group reads "None"). Each related row SHALL show the item kind, title and current state, and SHALL be clickable only when its kind has a registered dialog; an issue or pull request opens the forge, as "Interactive references" says. An item of a spec delta SHALL show its operation (`add`, `change` or `remove`) in place of a state, and an item that has no state, such as a chat message, SHALL show none. A source that names a living spec item SHALL show the item's kind and title, a scenario source its name, and SHALL open the item's dialog, a scenario source the dialog of its requirement. A source that names no living spec item SHALL show its kind alone.

#### Scenario: Related groups in fixed order
- **WHEN** a dialog of a kind with groups `Spec`, `Work`, `Origin` opens for an item with no `Work` items
- **THEN** the related panel shows `Spec`, `Work`, `Origin` in that order and `Work` reads "None"

#### Scenario: Related row content
- **WHEN** a related item is listed
- **THEN** its row shows its kind, title and state

#### Scenario: Row of a kind without a dialog
- **WHEN** a related item of a kind with no registry entry is listed
- **THEN** its row shows its kind, title and state as text and cannot be activated

#### Scenario: Spec item without a living version
- **WHEN** a change whose spec delta adds the requirement `Cap` is opened
- **THEN** the row of `Cap` in `Spec delta` shows the kind `requirement`, the title and the operation `add`, and cannot be activated

#### Scenario: Living spec item as a source
- **WHEN** a Shaping whose source is the living requirement `Cap per IP` is opened
- **THEN** its row in `Sources` shows the kind `requirement` and the title `Cap per IP`, and opens the requirement's dialog

#### Scenario: Living scenario as a source
- **WHEN** a Shaping whose source is a living scenario of requirement `Cap per IP` is opened and the user clicks its row in `Sources`
- **THEN** the row shows the kind `scenario` and the scenario's name, and the dialog of requirement `Cap per IP` opens on top

#### Scenario: Source of a scenario that is gone
- **WHEN** a Shaping whose source is a scenario that its requirement no longer has is opened
- **THEN** its row in `Sources` shows `Scenario` and cannot be activated

### Requirement: Dialog kinds are registered
Each item kind SHALL provide its dialog through a registry entry with the kind name, its related groups and its main panel, and its server data through an `ItemSource` bound in the composition root. A registry entry MAY also provide its own related panel, which the dialog then shows instead of the related groups (a kind whose related items depend on what its main panel shows, such as the chat). A registry entry MAY declare that its kind follows live data: its dialog then reloads its item by itself when the item changes, and its panels are told each new live version. An `ItemSource` MAY give an item's version without loading the item, and the dialog stack's live stream SHALL then use it. The shell MUST NOT need a change to support a new kind. A dialog for a kind with no registry entry, or an item its source does not find, SHALL show a "Not found" dialog naming the kind and id, which can be closed like any dialog.

#### Scenario: Unknown kind
- **WHEN** the URL names a dialog of a kind that has no registry entry
- **THEN** a "Not found" dialog naming that kind and id is shown

#### Scenario: Missing item
- **WHEN** a registered kind's source returns no item for the id
- **THEN** a "Not found" dialog naming that kind and id is shown

#### Scenario: Development fixture kind
- **WHEN** a URL with `d=fixture:a` is opened on the development server and on the built binary
- **THEN** the development server shows the fixture dialog and the built binary shows "Not found" naming `fixture` and `a`

#### Scenario: Kind with its own related panel
- **WHEN** a registered kind provides its own related panel and its dialog opens
- **THEN** the right side of the dialog shows that panel and not the kind's related groups

#### Scenario: Live kind reloads by itself
- **WHEN** a dialog of a kind that follows live data is open and its item gets a new version on the server
- **THEN** the dialog shows the new item without a user action and without "Content changed", over the dialog stack's stream

#### Scenario: Version read without loading
- **WHEN** a stack holds a dialog whose source gives versions and one of its events arrives
- **THEN** the stream yields the new version and the source's `load` is not called by the stream

### Requirement: Dialog stack
Opening an item from a dialog (a related row or a reference in the main panel) SHALL open that item's dialog on top of the current one, without limit; opening an item from a page opens it over the page. Dialogs below the top one MUST stay visible, dimmed, at a small offset per depth, and MUST NOT receive input. Opening the item that is already the top dialog SHALL do nothing.

#### Scenario: Related item stacks on top
- **WHEN** the user clicks a related item in the top dialog
- **THEN** that item's dialog opens on top and the previous dialog stays visible, dimmed, below it

#### Scenario: Lower dialogs are inert
- **WHEN** two dialogs are open
- **THEN** a click on the lower dialog's controls has no effect

### Requirement: Breadcrumb
The breadcrumb SHALL list every open dialog's title from the bottom of the stack to the top, separated by `›`. Clicking a crumb SHALL close every dialog above it and leave that dialog as the top.

#### Scenario: Crumbs list the stack
- **WHEN** dialogs Q2, Unit U3 and `client-ip.ts:12` are open in that order
- **THEN** the breadcrumb reads `Q2 › Unit U3 › client-ip.ts:12`

#### Scenario: Crumb returns to a dialog
- **WHEN** the user clicks the first crumb of a three-dialog stack
- **THEN** only the first dialog remains open

### Requirement: Escape and Back close the top dialog
`Esc` and the dialog's close control SHALL close the top dialog only, unless an element inside it (a menu, a popover) handles the key first. When the top dialog was opened in this tab, the browser Back button SHALL also close it. Closing a dialog MUST NOT leave a history entry that reopens it, also for a stack that was loaded from a URL.

#### Scenario: Escape closes only the top
- **WHEN** three dialogs are open and the user presses `Esc`
- **THEN** two dialogs remain open and the second is the top

#### Scenario: Back closes the top
- **WHEN** two dialogs were opened in this tab and the user presses the browser Back button
- **THEN** one dialog remains open

#### Scenario: Closing a deep-linked stack
- **WHEN** a URL with two dialogs is loaded, the user presses `Esc`, then the browser Back button
- **THEN** after `Esc` one dialog remains open, and Back does not reopen the closed dialog

#### Scenario: Escape inside a menu
- **WHEN** a menu inside the top dialog is open and the user presses `Esc`
- **THEN** the menu closes and the dialog stays open

### Requirement: Dialog state is kept
Each dialog of the stack SHALL keep its own state (scroll position of its panels, expanded rows, selected option, notes and other input) while dialogs are open above it. Closing the dialogs above SHALL show the dialog exactly as it was left.

#### Scenario: Closing the top restores the one below
- **WHEN** the user scrolls the main panel of a dialog, collapses a related group, types a note, opens a related item and then closes it
- **THEN** the first dialog shows the same scroll position, the same collapsed group and the same note

### Requirement: Draft answers persist
A dialog kind that has an answer form SHALL save its draft (choice, notes, comments) on the server, keyed by the item's kind and id, while the user edits it, and SHALL restore it when the same item's dialog is opened again, including after a reload or in another tab. A draft MUST be removed when the kind clears it (after a submit).

#### Scenario: Draft survives closing
- **WHEN** the user selects an option and types notes in a dialog, closes it and opens the same item again
- **THEN** the option and the notes are restored

#### Scenario: Draft survives a reload
- **WHEN** the user types notes, waits for the draft to save and reloads the page
- **THEN** the reopened dialog shows the notes

#### Scenario: Draft in another tab
- **WHEN** the user types notes in a dialog in one tab, the draft is saved, and the same item is opened in a second tab
- **THEN** the second tab's dialog shows the notes

#### Scenario: Submit clears the draft
- **WHEN** the kind clears the draft after a submit and the item is opened again
- **THEN** the form is empty

### Requirement: Draft input validation
The server SHALL accept a draft key only as `<kind>:<id>`, with a kind matching `[a-z][a-z0-9-]*` and a non-empty id, and a draft value only as JSON whose serialised UTF-8 size is at most 64 KiB. It MUST reject other input and keep the stored draft unchanged.

#### Scenario: Oversized draft is rejected
- **WHEN** a draft value larger than 64 KiB is saved
- **THEN** the server rejects it and the stored draft is unchanged

#### Scenario: Malformed draft key is rejected
- **WHEN** a draft is saved with the key `Fixture:` or `fixture`
- **THEN** the server rejects it and stores nothing

### Requirement: Deep links
Every dialog stack SHALL be encoded in the page URL as repeated `d` search parameters, one `<kind>:<id>` per dialog from the bottom to the top, while the path and other parameters keep the underlying page. Opening a dialog SHALL add a history entry. Loading a URL with a stack SHALL open the same dialogs in the same order over the page; `d` values that do not parse SHALL be ignored.

#### Scenario: Reloading a deep link reopens the stack
- **WHEN** the user opens two stacked dialogs and reloads the page
- **THEN** the same two dialogs are open in the same order with the same breadcrumb

#### Scenario: Opening adds a history entry
- **WHEN** the user opens a dialog over a page and then a second dialog from it
- **THEN** the browser history has two more entries than before, and the URL lists both dialogs

#### Scenario: Shared link in another tab
- **WHEN** the URL of an open stack is opened in a new tab
- **THEN** the new tab shows the same stack over the same page

#### Scenario: Malformed entries are ignored
- **WHEN** the URL has `d=fixture:a`, `d=bad` and `d=fixture:b`
- **THEN** the stack is `fixture:a` then `fixture:b`

### Requirement: Live data over SSE
Live data in the UI SHALL arrive through SvelteKit `query.live` streams pushed by server events, without polling. The one exception is the refresh of shown forge items (Forge chips are refreshed while shown), because the forge does not tell the application about changes. A `form` or `command` that changes data shown by a live query SHALL reconnect the affected live queries with `.reconnect()` (through `requested`). A live stream SHALL stop listening for events when the client disconnects.

#### Scenario: Update arrives without polling
- **WHEN** a dialog is open and its item changes on the server
- **THEN** the dialog learns of it through its open live stream, and no request is made to the server between the change and the update other than that stream

#### Scenario: Mutation reconnects live queries
- **WHEN** the client calls a `command` with `.updates()` naming a live query whose data the command changes, and the command calls `requested(...).reconnectAll()` for that live query
- **THEN** the live query reconnects and the client shows the new value without a page reload

#### Scenario: Disconnect releases the subscription
- **WHEN** a live stream's client disconnects
- **THEN** the stream's event subscription is removed

### Requirement: Content changed banner
A dialog whose item changes while it is open SHALL, unless its kind follows live data, show "Content changed" with a Reload action, and SHALL tell its main panel that its content is stale so a request dialog can disable its answer buttons. Reload SHALL fetch the item again and remove the banner. A change that only a panel shows, which the item's version keeps apart, MUST NOT raise the banner; the panels SHALL be told of it. While one of the page's own commands runs, a new version MUST NOT raise the banner; it SHALL be judged once the command's response has been applied. A banner already shown MUST stay while the command runs.

#### Scenario: Banner on change
- **WHEN** an open dialog's item gets a new version on the server
- **THEN** the dialog shows "Content changed" and a Reload action, and its main panel is told the content is stale

#### Scenario: Item removed while open
- **WHEN** an open dialog's item is removed on the server, the dialog shows "Content changed", and the user clicks Reload
- **THEN** the dialog becomes the "Not found" dialog for that kind and id

#### Scenario: Reload clears the banner
- **WHEN** the user clicks Reload
- **THEN** the dialog shows the new content and the banner is gone

#### Scenario: Panel-only change raises no banner
- **WHEN** the part of an open item's version that only a panel shows changes on the server
- **THEN** no banner is shown, the main panel is not told that its content is stale, and it is told the new version

#### Scenario: Own command raises no banner
- **WHEN** a command of the page changes the open item, the stream delivers the new version before the response, and the response carries the new item
- **THEN** the banner is not shown at any time

#### Scenario: Shown banner stays during an own command
- **WHEN** the banner is shown and a command of the page runs that does not reload the item
- **THEN** the banner stays, during and after the command

#### Scenario: Other change during an own command
- **WHEN** the item changes again on the server while a command of the page runs, and the response carries an older item
- **THEN** the banner is shown once the response has been applied

### Requirement: Keyboard shortcuts
The app SHALL offer one keyboard shortcut registry with a global scope and a scope per dialog; only global bindings and the top dialog's bindings SHALL be active. A binding without `Ctrl` or `Meta` MUST NOT fire while focus is in a text input, text area or editable element. Registering the same key twice in one scope SHALL fail. The app SHALL mark the top dialog's scope on `<html data-shortcuts-scope>` once that scope is active and has at least one binding, and SHALL remove the attribute when no dialog scope is active or the active one has no binding.

#### Scenario: Top dialog scope only
- **WHEN** two dialogs each bind `r` and the user presses `r`
- **THEN** only the top dialog's binding runs

#### Scenario: Typing does not trigger shortcuts
- **WHEN** focus is in a notes field and the user types `r`
- **THEN** no `r` binding runs and the character is typed

#### Scenario: Duplicate binding
- **WHEN** a scope registers `r` twice
- **THEN** the second registration throws

#### Scenario: Active scope is marked
- **WHEN** a dialog becomes the top dialog and its content binds `r`
- **THEN** `<html data-shortcuts-scope>` names that dialog's scope only after the binding exists, and pressing `r` then runs it

#### Scenario: Scope mark is removed
- **WHEN** the last open dialog closes
- **THEN** `<html data-shortcuts-scope>` is absent

### Requirement: Remote functions follow the platform rules
Live queries of the shell and dialogs SHALL yield only versions or counts, resolve services from the app scope and stay open while idle, and each remote call MUST be traced as `remote:<file>/<name>`.

#### Scenario: Idle live stream stays open
- **WHEN** the compiled binary holds a `waitingForYou` or `watchItems` stream open with no change for longer than the connection idle timeout
- **THEN** the stream stays open and keeps receiving keep-alive comments

#### Scenario: Dialog calls are traced
- **WHEN** a client calls `getItem` or opens `watchItems` on the compiled binary with telemetry on
- **THEN** the call has a span named `remote:<file>/<name>` and the live stream's span ends when the client closes the stream

### Requirement: Remote arguments and mutations follow the platform rules
Every argument of a shell or dialog remote function SHALL have a Valibot schema, and a schema used by more than one remote function MUST live in the feature's `schemas/` folder. A mutation MUST declare what it changed with `set`, `refresh` or `requested`, and one that changes data behind a live query MUST reconnect it, except `refreshForgeItems`, whose changes reach open live queries through the event of the changed copy.

#### Scenario: Shared project id schema
- **WHEN** `waitingForYou` or `getProject` receives a project id argument
- **THEN** both validate it with the same schema from `features/shell/schemas/`

### Requirement: Dialog requests do not grow with related rows
Opening a dialog SHALL make the same number of remote requests and the same number of item source `load` calls whatever the number of related rows of the item.

#### Scenario: One and twenty related rows
- **WHEN** a dialog opens for an item with 1 related row and again for an item with 20 related rows
- **THEN** both openings make the same number of remote requests and the same number of source `load` calls

### Requirement: Return to a dialog in the stack
The dialog stack SHALL offer "open or return" for a dialog: when it is the top dialog nothing happens; when it is lower in the stack every dialog above it closes, as a click on its crumb does; otherwise it opens on top.

#### Scenario: Return closes the dialogs above
- **WHEN** the stack is `A › B › C` and "open or return" is used for `A`
- **THEN** the stack is `A`

#### Scenario: Not in the stack opens on top
- **WHEN** the stack is `A › B` and "open or return" is used for `C`
- **THEN** the stack is `A › B › C`

### Requirement: Dialog actions
The dialog header SHALL show the actions registered for dialogs, after the breadcrumb, for every dialog of a project page. The chat registers `Chat`. On a page without a project, project actions SHALL be hidden.

#### Scenario: Chat action in a dialog header
- **WHEN** the user opens a spec requirement dialog on a project page
- **THEN** its header shows the `Chat` action

### Requirement: Interactive references
Every dialog SHALL show each stored reference (text, widget, evidence, source, routing target) as a reference chip, never as raw reference text or chip syntax; an item stored by its id without a reference (the Shaping of a thread) shows its title and status. A chip of a kind with a registered dialog SHALL open it on top, a scenario chip the dialog of its requirement (nothing when its id names none), an issue or pull request chip the forge in a new tab, other chips nothing; chips are reachable with `Tab` and open with `Enter`. Text around chips SHALL be plain text, never HTML.

#### Scenario: Chip in a text
- **WHEN** the user opens a requirement dialog whose text holds the chip `@[cap](ref:change/c1@3)`
- **THEN** the dialog shows a chip and no `ref:` text or chip syntax

#### Scenario: Chip opens the item
- **WHEN** the user clicks a chip of requirement `Per-IP cap` in a dialog
- **THEN** the requirement's dialog opens on top

#### Scenario: Forge chip opens the forge
- **WHEN** the user clicks the chip `#12` of an issue
- **THEN** the issue's forge page opens in a new tab and the dialog stack is unchanged

#### Scenario: Markup in text is not rendered
- **WHEN** a text with a chip also holds `<b>x</b>`
- **THEN** the dialog shows the characters `<b>x</b>` and the chip

#### Scenario: Scenario chip opens its requirement
- **WHEN** a chat message holds a chip of a scenario of requirement `Per-IP cap` and the user clicks it
- **THEN** the dialog of requirement `Per-IP cap` opens on top of the chat

### Requirement: Reference chip content
A livespec reference chip SHALL show the item's kind, its current title and its current state, and the item's path on hover and keyboard focus. It SHALL say `changed` when the indexed version differs from the referenced one, and `not found` with its stored label when the item is not in the reference index.

#### Scenario: Chip shows title and state
- **WHEN** a dialog shows the chip `@[cap](ref:change/c1@3)` and change `c1` is now `per-ip-cap` in `build` at version 5
- **THEN** the chip shows `per-ip-cap` with state `build` and `changed`

#### Scenario: Item not in the index
- **WHEN** a chip's item is not in the reference index
- **THEN** the chip shows its stored label and `not found`

### Requirement: Forge reference chips
A forge reference chip SHALL show `#<number>`, `issue` or `PR`, and the title and state (`open`, `closed` or `merged`) of the item's stored copy, however old the copy is. Without a copy it SHALL show its stored label and no state; when the forge has no such item it SHALL show its stored label and `not found`. Showing a chip MUST NOT wait for the forge. Its link SHALL be built from the project's repository and the number, never from message text, and SHALL open with `rel="noopener noreferrer"`. When the forge cannot be read, the chip SHALL keep what it shows and its link. A reference that names no forge item (its id is not a number of at most 9 digits) SHALL give a chip without a link.

#### Scenario: Open pull request chip
- **WHEN** a dialog shows the chip of pull request 30, which is open with title `Add Retry-After header`
- **THEN** the chip shows `#30`, `PR`, `Add Retry-After header` and `open`

#### Scenario: Closed issue chip
- **WHEN** a dialog shows the chip of issue 7 with stored label `#7 Old bug`, and the copy of issue 7 is titled `Old crash` and closed
- **THEN** the chip shows `#7`, `Old crash` and `closed`

#### Scenario: Forge unreachable
- **WHEN** the project's forge cannot be read and a dialog shows the chip of issue 12, which has no copy
- **THEN** the chip shows its stored label and links to issue 12 of the project's repository

#### Scenario: Merged pull request chip
- **WHEN** a dialog shows the chip of pull request 12, whose copy is merged
- **THEN** the chip shows `merged`

#### Scenario: Unknown forge item
- **WHEN** a dialog shows the chip of issue 999 with stored label `#999 Ghost` and the forge answered that it has no such item
- **THEN** the chip shows `Ghost` and `not found`, and keeps its link

### Requirement: Forge chip without a link
A forge chip without a link SHALL show its stored label on hover and keyboard focus, as a livespec chip shows its path.

#### Scenario: Unresolved forge chip label on focus
- **WHEN** a dialog shows a forge chip that has no link and the user moves keyboard focus to it
- **THEN** its stored label is shown next to the chip

### Requirement: References resolve in one batch
The chips of one dialog render SHALL be resolved through the shared reference functions `resolveRef` and `resolveForgeItem` of `features/references/remote/` (`query.batch`), in at most one reference batch with one `resolveMany` call and one forge batch with one read of the stored copies per project, whatever their number. Resolving MUST NOT read the forge or write.

#### Scenario: Chips resolve in one batch
- **WHEN** a dialog text holds 1 chip, and another holds 25 chips of 3 kinds
- **THEN** each render makes one reference resolution request with one `resolveMany` call

#### Scenario: Resolving reads no forge
- **WHEN** a dialog text with chips of 5 issues is rendered on the server
- **THEN** the forge is not read

### Requirement: Forge chips are refreshed while shown
While a page shows forge chips or cards and is visible, it SHALL ask the server to refresh their items: at once for the items without a copy or with an old one, and then all shown items one minute after the last answer, or one minute after the chips were first shown when nothing had to be asked. The request SHALL be the `command` `refreshForgeItems`, one per project and 100 items, sent one after another, whose response carries the refreshed chips.

#### Scenario: Chip without a copy fills in
- **WHEN** a dialog shows the chip of issue 7 with stored label `#7 Old bug`, which has no copy, and issue 7 is closed on the forge
- **THEN** the chip first shows `#7 Old bug` without a state, and then `closed` without a reload

#### Scenario: Visible page refreshes every minute
- **WHEN** a page shows chips of 3 items and stays visible for one minute after the last answer
- **THEN** one refresh request with the 3 items is sent

#### Scenario: Only fresh copies are shown
- **WHEN** a page shows chips of 3 items whose copies are all fresh and stays visible for one minute
- **THEN** no refresh is sent at first, and one with the 3 items is sent after the minute

### Requirement: Forge item refresh command
`refreshForgeItems` SHALL take a project, 1 to 100 items (kind and a number of at most 9 digits) and whether the read is forced. It SHALL load the items in mode `if-old`, or `now` when forced, waiting at most 2 seconds for the forge, and SHALL refresh in its response the `resolveForgeItem` queries the client names. It names no live query to reconnect: an open chat learns of a changed copy through `forge-item.changed`.

#### Scenario: Refresh carries the chips
- **WHEN** a page without the chat refreshes 3 shown items without copies
- **THEN** the response carries their 3 resolved chips and no separate `resolveForgeItem` request is needed for them

#### Scenario: Slow forge does not hold the page
- **WHEN** a refresh of issue 12 without a copy is sent and the forge does not answer
- **THEN** the command answers after 2 seconds and the chip keeps its stored label

### Requirement: Refused forge item refresh
`refreshForgeItems` MUST fail with 404 for an unknown project and with 400 for invalid arguments, reading nothing.

#### Scenario: Unknown project of a refresh
- **WHEN** `refreshForgeItems` is called with a project id that does not exist
- **THEN** the call fails with status 404 and the forge is not read

#### Scenario: Too many items
- **WHEN** `refreshForgeItems` is called with 101 items
- **THEN** the call fails with status 400 and the forge is not read

### Requirement: Limits of the forge chip refresh
A hidden page MUST NOT ask for a refresh; when it becomes visible again it SHALL ask at once for the shown items that are due and were not asked for, and for those last asked for more than a minute ago. The page MUST NOT ask for the same item more than once a minute, except for a forced read. A failed refresh MUST leave the chips as they are.

#### Scenario: Hidden page asks nothing
- **WHEN** a page with forge chips is hidden for 10 minutes and then shown again
- **THEN** no refresh is sent while it is hidden, and one is sent when it is shown

#### Scenario: Page opened in the background
- **WHEN** a hidden page resolves the chip of an item without a copy and is shown 10 seconds later
- **THEN** the item is asked for when the page is shown

#### Scenario: Failing forge is not asked in a loop
- **WHEN** the forge cannot be read and a chip without a copy stays shown
- **THEN** its item is asked for at most once a minute

### Requirement: Forge item read again after its page was opened
After a forge chip's or card's link was opened, the page SHALL ask for a forced read of that item when the user comes back to it, whatever the age of the copy, when the item is still shown.

#### Scenario: Return from the forge page
- **WHEN** the link of issue 12, whose copy is fresh, was opened, the issue was closed there, and the page gets the focus again
- **THEN** the chip shows `closed` without a reload

#### Scenario: Return without having opened a link
- **WHEN** the page gets the focus again within a minute of the last refresh and no forge link was opened
- **THEN** no refresh is sent
