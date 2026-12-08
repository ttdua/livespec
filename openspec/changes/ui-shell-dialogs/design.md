## Context

`apps/web` is a SvelteKit 3 app (Svelte 5 runes, async, remote functions) with one greeting page, the daemon entry and the composition root (`src/lib/server/composition/`). Every request gets a `request` scope (`locals.scope`) disposed after the response. The app scope already binds `EventBus` (in-process, `createEventBus()`), `Store` (Kysely on SQLite, module migrations through `migrateToLatest`), `ProjectService`, `Logger` and `Tracer`. Kit 3.5.0 ships `query.live`, `RemoteLiveQuery.reconnect()` and `requested(liveFn, limit).reconnectAll()`. No CSS framework, UI kit or browser test runner is installed. `tests/web/executable.test.ts` asserts the greeting on `/`.

The product choices are in `brainstorm.md`; this file records how they are built.

## Goals / Non-Goals

**Goals:**
- A shell and dialog frame that later UI changes extend by registering dialog kinds, without editing shell code.
- The three acceptance criteria of #49, proven by end-to-end tests in a real browser.

**Non-Goals:**
- Real item dialogs (request, change, unit, ...), the board, the specs view and the chat: later changes.
- The real waiting-for-you count: owned by `requests`; this change ships the port and an adapter reporting zero.
- Restoring scroll position after a page reload (only within the open stack).
- Desktop notifications (`notifications`).

## Decisions

### D1 Folder layout (svelte-coding-standards R4)
- `src/lib/features/shell/`: project header, navigation, badge (`components/`, `hooks/`, `remote/attention.remote.ts`, `remote/project.remote.ts`, `server/`).
- `src/lib/features/dialogs/`: stack, layout, registry, drafts, item watch (`domain/` pure stack and URL codec, `hooks/`, `components/`, `remote/{item,draft}.remote.ts`, `server/`, `schemas/`).
- `src/lib/features/dev-fixture/`: the fixture dialog kind, its in-memory sources and dev-only commands; selected at build time through `#dev-extensions` / `#dev-adapters` (D11), so it is wired only on the development server.
- `src/lib/shared/components/ui/`: shadcn-svelte components, vendored as generated; they are exempt from the structure check's R4 naming (its findings under that folder are filtered) but not from `svelte-check` and `oxlint`; `src/lib/shared/hooks/use-shortcuts.svelte.ts`.
- Routes only compose: root `+layout.svelte` (shell frame + dialog host), `/projects/[project]/+page.svelte` (Changes, the default view), `/projects/[project]/shapings`, `/projects/[project]/specs`.

### D2 Design system
Tailwind CSS 4 through `@tailwindcss/vite`; shadcn-svelte initialised with `components.json` aliases pointing to `#lib/shared/...` (the project uses `#lib`, not `$lib`); tokens are CSS variables in `src/app.css` (shadcn's `neutral` base, light and dark through `prefers-color-scheme`). If the CLI writes `$lib` imports, they are rewritten to `#lib` and a repo test forbids `$lib` under `src/`.

### D3 Stack model and URL
- Pure domain `DialogStack` (`domain/stack.ts`): an ordered list of `DialogRef { kind, id }`; operations `open(ref)` (push; opening the ref already on top is a no-op), `closeTop()`, `closeAbove(index)`.
- URL codec (`domain/stack-url.ts`): one repeated search parameter `d`, value `<kind>:<id>` (`URLSearchParams` encodes the id, which may contain `/` or `:`; the kind is `[a-z][a-z0-9-]*`). Entries that do not parse are dropped. Other parameters and the path are preserved.
- The URL is the source of truth: the stack hook derives the stack from `page.url`. Opening pushes a history entry with kit 3 `goto(url, { reset: false, state: { dialogsPushed: n + 1 } })`, so each entry this tab pushed records how many dialogs it pushed up to and including itself. Closing reads that count from `page.state.dialogsPushed` (0 for entries loaded from a URL or reached by other navigation): the pure `planClose(length, index, pushed)` in `domain/` returns `back` (`history.go(-steps)`) when every dialog to close was pushed in this tab, otherwise `replace` (`goto(url, { replace: true, reset: false })`). One stack instance is shared through `createContext` from the root layout. So `Esc` and Back both close the top dialog, and Back never reopens a closed dialog.
- Why not `pushState` shallow routing: the stack must survive a reload and be shareable, which needs a real URL anyway, and the pages have no `load` to skip.

### D4 Dialog rendering and state
- Every dialog of the stack stays mounted (brainstorm), keyed by its position and ref, so scroll position, expanded rows and form input survive dialogs above it.
- Each dialog is a shadcn `Dialog` (bits-ui) controlled by the stack; only the top one is interactive (`inert` on lower ones), lower ones get a dim overlay and an offset per depth. bits-ui's escape handling calls `closeTop()` and is skipped when an inner overlay (menu, popover) consumed the key. Outside clicks never close a dialog (`interactOutsideBehavior: "ignore"`), so a click on a lower, inert dialog does nothing.
- Two-panel layout component `DialogFrame`: breadcrumb above, main panel left, related panel right with the kind's fixed groups in order; empty groups show "None".

### D5 Dialog-kind registry
- Client side: `DialogKind { kind, groups: readonly { id, label }[], Main: Component<{ item, stale, dialogKey }> }` registered through `registerDialogKinds` in `features/dialogs/kinds.ts`; the main panel gets its draft through `useDialogDraft(dialogKey)`. Unknown kind → the "not found" dialog.
- Registration point: `src/routes/dialog-kinds.ts` (composition code, next to the layout), imported by the root layout, registers product kinds statically and the development kinds from `#dev-extensions` (D11), so SSR and the client register the same kinds and the build registers none.
- Server side: `DialogItemSource { kind, load(id): Promise<ItemView | null>, watch(id, onChange): () => void }`, bound in the composition root as `DialogItemSourcesToken` (a map by kind). The `Dialog` prefix avoids a clash with the references module's `ItemSource`. Real sources implement `watch` with `watchEvents(bus, types, concerns)` over the `EventBus`; the dev fixture uses an in-memory emitter, because the domain event catalog is closed and has no fixture event. `getItem(ref)` (`query`) returns `ItemView { ref, title, version, related: Record<groupId, RelatedRow[]>, body }` or `null` → not-found dialog.
- Why a registry over a switch in the shell: later changes add kinds without touching shell code; each kind owns its groups (design §6: groups fixed per kind).

### D6 Live data
- One server helper `signalStream(subscribe, abort)` turns any `(onSignal) => unsubscribe` into an async iterable of signals, coalescing signals that arrive while the consumer is busy. It unsubscribes and ends a pending `next()` when the `AbortSignal` fires or the iteration returns. Kit's live stream teardown cannot interrupt a pending `next()` (`generator.return()` queues behind it) and relies on `request.signal`, so every live query passes `getRequestEvent().request.signal`.
- Subscribe before the first read, so a change between the read and the subscription is not lost. Live queries are `async function*` built on it: yield the current value first, then re-read after each signal and yield when the value differs.
- `watchItems(refs)` (`query.live`): one stream per chunk of 32 refs of the dialog stack (`chunkRefs`, bottom→top, ⌈n/32⌉ streams, one for a stack of up to 32 dialogs; at most 32 refs per call); yields every item's version (`ItemView.version`, or `null` when the item is gone) keyed by `formatDialogRef`, driven by each source's `watch`. One stream per layer would use up the browser's ~6 connections per host with a deep stack or a second tab.
- `waitingForYou(projectId)` (`query.live`): yields `AttentionSource.waitingCount(projectId)`; reacts to `request.opened` and `request.answered` with the same `projectId`.
- An item that is gone: `watchItems` yields `null` for it, the dialog shows the banner, and Reload turns it into the "Not found" dialog.
- Scope rule: the request scope is disposed as soon as kit returns the streaming `Response`, and the generator body runs lazily from the stream's pull, so live queries MUST NOT use `locals.scope`. They resolve app-lifetime services from the app scope through `appScope()` (`composition/app-scope.ts`, wrapping `currentApp()` and the dev holder now in `hooks.server.ts`). Plain `query`, `form` and `command` keep using `locals.scope`.
- `form`/`command` that change data behind a live query call `requested(liveFn, LIVE_RECONNECT_LIMIT).reconnectAll()` (named constant, 16). The dev fixture's `editFixture` command is the first user.
- "Content changed": the dialog keeps the version it rendered; when `watchItems` yields another version for it it shows the banner and a Reload action (`getItem(ref).refresh()` and adopt the new version); the dialog exposes `stale` to its main panel so request dialogs can disable their answer buttons.

### D7 Drafts
- Table `dialog_drafts (key text primary key, value text not null, updated_at integer not null)`, migration module `dialogs`, migration `202612080100_dialogs_create_drafts` (the store's migration names allow only `[a-z][a-z0-9]*` module names). `key` is `<kind>:<id>`.
- `DialogDrafts { get(key), save(key, value), clear(key) }` repository in `features/dialogs/server/`, bound as `DialogDraftsToken`; the drafts module adds `DialogDraftsTables` to `AppDatabase`.
- Remote: `getDraft(key)` (`query`), `saveDraft({ key, value })` and `clearDraft(key)` (`command`). Valibot: key pattern as D3, value any JSON whose serialised size is at most 64 KiB (trust boundary).
- Hook `useDialogDraft(key)` loads once, saves 500 ms after the last change, and flushes a pending save in its own teardown (the dialog unmounting on close); `saveDraft` updates the client cache with `getDraft(key).set(value)`. The kind decides when to `clear()` (after submit).

### D8 Attention port
`AttentionSource { waitingCount(projectId: ProjectId): Promise<number> }` in `features/shell/server/attention.ts`, bound as `AttentionSourceToken` to `noAttention` (always 0). The badge is hidden at 0. `requests` rebinds the token in the composition root.

### D9 Keyboard shortcuts
`useShortcuts()` owns one `keydown` listener on `window`. Bindings are registered per scope: `global` or a dialog's key; only `global` and the top dialog's scope are active. Plain-key bindings are ignored while focus is in a text field; `Esc` and bindings with `Ctrl`/`Meta` are not. Duplicate registration of the same key in one scope throws (programmer error). `Esc` itself stays with bits-ui (D4).

### D10 Tests
- `bun test` for pure domain (stack, URL codec, shortcut matching), server pieces (`eventStream`, live generators with `InMemoryEventBus` and fakes, drafts repository on a test store, schemas) and composition wiring.
- Playwright (`@playwright/test`) for the acceptance criteria, in `tests/e2e/*.e2e.ts` (not matched by `bun test`), against the dev server started by Playwright's top-level `webServer` with a temporary `LIVESPEC_DATA_DIR` created once at config load, one worker (the fixture state and the database are shared). The built-binary fixture check also runs in Playwright, against the compiled server from `bun run build`, with its token URL. Script `test:e2e`; CI installs Chromium and runs it after `check`. Why Playwright: named by `30-platform.md` §1 and needs no model, unlike e2e Army.

### D11 Development extensions are selected at build time
- Production code never branches on `dev` for test-only code and never imports the fixture. It imports two fixed modules (`package.json` `imports` entries of `apps/web`): `#dev-extensions` (client-safe: `devExtensions.dialogKinds`) and `#dev-adapters` (server-only: `devAdapters.adapters()` and the static import of `fixture.remote.ts`). Two modules, because kit's server-only import guard rejects a module imported by the layout that reaches `server/` code.
- `vite.config.ts` resolves `#dev-extensions` by command: `vite dev` → the fixture implementations under `src/dev/`; `vite build` → the empty ones (no kinds, no adapters). The `package.json` entry points to `none.ts`, so typecheck and `bun test` see the production shape.
- `routes/dialog-kinds.ts` registers `devExtensions.dialogKinds`; `hooks.server.ts` passes `devAdapters.adapters()` to the dev composer. The fixture's `devOnly()` 404 guard and every `if (dev)` around fixture code are removed; `composeForDev` itself (pre-existing: the dev server has no daemon entry) stays.
- Why: `if (dev) await import(...)` only deferred loading; Rolldown still emitted the fixture chunks into the binary (measured: `bumpFixture` ×4, `createFixtureSource` ×3 in `build/server`). Build-time selection keeps every fixture byte out and makes the production graph free of test code. Cost: one resolver plugin in `vite.config.ts`.

## Risks / Trade-offs

- [Deep stacks keep many dialogs mounted] → stacks are shallow in practice; lower dialogs are `inert` and render no live animation.
- [shadcn-svelte CLI assumes `$lib`] → aliases in `components.json`, then a check for `$lib` imports.
- [Long-lived SSE streams hold bus subscriptions] → `signalStream` unsubscribes on iteration end; a test closes the iterator and checks no subscriber remains.
- [`history.go(-n)` after a reload cannot know earlier entries] → the hook counts only entries pushed in this tab; otherwise it replaces.
- [Very long URLs for deep stacks] → accepted; no cap, ids are short.
- [Dev-only fixture leaking into the binary] → D11 build-time selection; `binary.e2e.ts` checks the fixture kind is absent and a repository test checks the built server contains no fixture code.

## Migration Plan

One additive migration (`dialog_drafts`); no data to move. Rollback: the table can stay unused.

## Open Questions

None.
