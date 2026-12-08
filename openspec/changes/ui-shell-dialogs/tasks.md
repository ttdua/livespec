## 1. Design system and Playwright harness

Blocked by: none

- [x] 1.1 Add exact-pinned `tailwindcss`, `@tailwindcss/vite`, `bits-ui`, `tailwind-variants`, `tailwind-merge`, `clsx`, `tw-animate-css`, `@lucide/svelte` and `valibot` to `apps/web`, and `@playwright/test` to the root (design D2, D10)
- [x] 1.2 Wire `@tailwindcss/vite` in `apps/web/vite.config.ts`; add `src/app.css` with light and dark tokens; import it from a root `src/routes/+layout.svelte`
- [x] 1.3 Add `apps/web/components.json` with `#lib/shared/...` aliases; add shadcn-svelte `button`, `dialog`, `badge`, `breadcrumb`, `scroll-area`, `collapsible`, `dropdown-menu`, `radio-group`, `textarea` under `src/lib/shared/components/ui/` and `cn` in `src/lib/shared/utils/cn.ts`
- [x] 1.4 Repo test forbidding `$lib` imports under `apps/web/src/` (`tests/repo/web.test.ts`); verify the shadcn-svelte CLI with `#lib` aliases (fallback: copy the components by hand) and filter the structure check's R4 findings under `shared/components/ui/`
- [x] 1.5 Playwright config (root `playwright.config.ts`, dev-server `webServer` with a temporary `LIVESPEC_DATA_DIR`), `test:e2e` script, CI step installing Chromium and running it after `check`; update repo CI/scripts tests
- [x] 1.6 E2E: dark and light token check on `/` (`tests/e2e/theme.e2e.ts`)

## 2. Dialog stack domain and URL codec

Blocked by: none

- [x] 2.1 `DialogRef` and kind/id validation in `src/lib/features/dialogs/domain/dialog-ref.ts` (kind `[a-z][a-z0-9-]*`, non-empty id) with tests
- [x] 2.2 `DialogStack` operations `open`, `closeTop`, `closeAbove` in `domain/stack.ts` with tests (open of the current top is a no-op)
- [x] 2.3 URL codec `stackFromUrl` / `stackToUrl` in `domain/stack-url.ts` with tests (repeated `d`, malformed entries dropped, path and other parameters kept)
- [x] 2.4 Pure `planClose(length, index, pushed)` and `isStale(renderedVersion, latestVersion)` in `domain/` with tests

## 3. Keyboard shortcut registry

Blocked by: none

- [x] 3.1 Pure matcher in `src/lib/shared/utils/shortcuts.ts` (key spec parse, modifier match, text-field guard, scope selection, duplicate check) with tests
- [x] 3.2 Hook `src/lib/shared/hooks/use-shortcuts.svelte.ts` (one window listener, `global` and per-dialog scopes, only the top dialog's scope active) exposed through a context from the root layout

## 4. Live stream helper

Blocked by: none

- [x] 4.1 `signalStream(subscribe, abort)` in `src/lib/server/live/signal-stream.ts` with tests: coalescing, unsubscribe on `return()`, abort while `next()` is pending ends it and unsubscribes
- [x] 4.2 `watchEvents(bus, types, concerns)` adapter from `EventBus` to the signal subscription, tested with `InMemoryEventBus`
- [x] 4.3 `liveValue(read, subscribe, abort)` async generator: subscribe first, yield first value, re-read per signal, yield only when changed; tests
- [x] 4.4 `appScope()` in `src/lib/server/composition/app-scope.ts` (installed app or the dev holder moved from `hooks.server.ts`) with a test

## 5. Drafts storage and composition wiring

Blocked by: 1, 2

- [x] 5.1 `dialogs` migration `202612080100_dialogs_create_drafts` and `DialogDraftsTables` in `src/lib/features/dialogs/server/drafts.store.ts`
- [x] 5.2 `DialogDrafts` repository (`get`, `save`, `clear`) in `server/drafts.repository.ts`, tested on a test store
- [x] 5.3 Valibot draft schemas in `schemas/draft.schema.ts` (key pattern, 64 KiB serialised UTF-8 limit) with tests
- [x] 5.4 `DialogItemSource` and `DialogItemSources` in `src/lib/features/dialogs/server/item-source.ts` (`ItemView`, `RelatedRow` live in `domain/item-view.ts` from group 2); `AttentionSource` and `noAttention` in `src/lib/features/shell/server/attention.ts`
- [x] 5.5 Tokens `DialogDraftsToken`, `DialogItemSourcesToken`, `AttentionSourceToken`; bind them in `wire.ts` (item sources passed in `AppAdapters`, default empty); add the migration to `compose.ts`; extend `AppDatabase`
- [x] 5.6 Composition tests: migration applied, three tokens resolve, attention source returns 0 (`tests/web/composition/compose.test.ts`, `wire.test.ts`)

## 6. Remote functions

Blocked by: 1, 4, 5

- [x] 6.1 `remote/item.remote.ts`: `getItem(ref)` (`query`) and `watchItem(ref)` (`query.live`, app scope, `request.signal`) over `DialogItemSourcesToken`
- [x] 6.2 `remote/draft.remote.ts`: `getDraft` (`query`), `saveDraft`, `clearDraft` (`command`)
- [x] 6.3 `features/shell/remote/attention.remote.ts`: `waitingForYou(projectId)` (`query.live`, app scope, `request.signal`) reacting to `request.opened` / `request.answered` of that project
- [x] 6.4 `features/shell/remote/project.remote.ts`: `getProject(id)` (`query`, 404 on unknown or malformed id)
- [x] 6.5 Unit tests of the server functions behind the remotes (`server/*.service.ts`) with fakes: item lookup, item version stream, attention stream filtering by project, draft rejection

## 7. Dialog host, layout and registry

Blocked by: 1, 2, 3, 6

- [x] 7.1 Kind registry `features/dialogs/kinds.ts` and `DialogKind` type; `NotFoundDialog` component
- [x] 7.2 Hook `use-dialog-stack.svelte.ts`: one instance per app through `createContext`; stack from `page.url`, `open`, `closeTop`, `closeAbove` via `planClose` (D3)
- [x] 7.3 Components `DialogHost`, `DialogFrame` (breadcrumb, main panel, related panel with fixed groups and "None"), `RelatedRow`; lower dialogs `inert`, dimmed, offset
- [x] 7.4 Hook `use-dialog-item.svelte.ts`: item load, version watch, `stale`, `reload()`; "Content changed" banner component
- [x] 7.5 Hook `use-dialog-draft.svelte.ts`: load, debounced save (500 ms), flush in its own teardown, `clear()`
- [x] 7.6 Mount `DialogHost`, the stack and shortcut contexts and `src/routes/dialog-kinds.ts` in the root layout

## 8. Project shell

Blocked by: 1, 6, 7

- [x] 8.1 Components `ProjectHeader`, `ProjectNav` (`aria-current`), `WaitingBadge` with hooks `use-project.svelte.ts`, `use-waiting-for-you.svelte.ts`
- [x] 8.2 Routes `/projects/[project]` (Changes placeholder), `/shapings`, `/specs` and the project layout; 404 "Project not found"

## 9. Development fixture kind and end-to-end acceptance

Blocked by: 1, 5, 7, 8

- [x] 9.1 `features/dev-fixture` (registered from `src/routes/dialog-kinds.ts` through `if (dev) await import(...)`; `fixture.remote.ts` imported dynamically from `hooks.server.ts` in dev): in-memory fixture source (items `a`…, related groups `Spec`, `Work`, `Origin`, version bump emitter), `editFixture` command reconnecting `watchItem`, main panel with scroll content, collapsible rows, notes and an option picker using the draft hook, `r` shortcut; registered only when `dev`
- [x] 9.2 Dev-only `command`s in `dev-fixture` for e2e tests: seed a project, set the attention count, bump, remove and reset fixtures, edit with reconnect, count live subscribers
- [x] 9.3 E2E `tests/e2e/dialogs.e2e.ts`: stack, breadcrumb, `Esc`, Back, deep-linked close, state kept, inert lower dialog, related order and "None", not found (unknown kind, missing item), menu `Esc`
- [x] 9.4 E2E `tests/e2e/deep-links.e2e.ts`: reload reopens the stack, new tab, malformed entries, history entries
- [x] 9.5 E2E `tests/e2e/drafts.e2e.ts`: close and reopen, reload, other tab, submit clears
- [x] 9.6 E2E `tests/e2e/live.e2e.ts`: content changed banner, reload, item removed, no polling (request log), command reconnect through `.updates()`, stream released after the page closes, badge live update and project filter, shortcuts top-scope and typing guard
- [x] 9.7 E2E `tests/e2e/shell.e2e.ts`: navigation order and current, switching, unknown and malformed project, badge hidden at 0
- [x] 9.8 Built-binary Playwright check that `d=fixture:a` shows "Not found" naming `fixture` and `a` (`tests/e2e/binary.e2e.ts`)
- [x] 9.9 `bun run check` and `bun run test:e2e` green

## 10. Build-time development extensions

Blocked by: 9

- [ ] 10.1 `#dev-extensions` import entry and resolver in `vite.config.ts` (`src/dev/extensions.ts` for `vite dev`, `src/dev/none.ts` otherwise) with the `DevExtensions` type (design D11)
- [ ] 10.2 `routes/dialog-kinds.ts` and `hooks.server.ts` use `devExtensions`; remove `devOnly()`, the fixture `if (dev)` branches and the dynamic fixture imports; remove the now unneeded `draft.remote.ts` import from `hooks.server.ts`
- [ ] 10.3 Test that the built server contains no fixture code (`tests/web/executable.test.ts` or a repository test on `apps/web/build/server`), keeping `binary.e2e.ts` and the dev e2e suite green
