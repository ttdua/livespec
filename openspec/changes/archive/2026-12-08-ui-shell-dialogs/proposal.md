## Why

The web app has no UI shell yet: one greeting page and no design system. Eleven UI changes (#50–#59, #64) need a common frame: project navigation, the two-panel dialog stack that every item opens in, deep links, live data over SSE and keyboard shortcuts. Building that frame once, before them, keeps every item dialog consistent and lets those changes only add their own dialog kinds.

## What Changes

- Tailwind CSS 4 and shadcn-svelte with the app's design tokens; shared UI primitives under `apps/web/src/lib/shared/components/ui/`.
- Project screen with the navigation `Shapings | Changes | Specs` (placeholder contents) and a live "waiting for you" badge.
- Dialog stack: two-panel dialog layout (main panel, related panel grouped by relation), stacked dialogs with a breadcrumb, `Esc` and browser Back close the top dialog, lower dialogs stay mounted and dimmed, every stack has a URL that reopens it after a reload.
- Dialog-kind registry so later changes add item kinds; a "not found" dialog; a development-only fixture kind used by the end-to-end tests.
- Draft persistence: a dialog's draft is stored in SQLite (one new migration) and restored when the same item is opened again.
- Live data: `query.live` streams fed by the `EventBus`, no polling; `form`/`command` reconnect the live queries they affect; a "Content changed" banner with a reload action when an open item changes.
- Keyboard shortcut registry with a global scope and a scope for the top dialog.
- A web-owned attention read port (count of open requests per project), bound to an adapter that reports none until the `requests` change binds its own.
- End-to-end UI tests with Playwright against the development server.

## Capabilities

### New Capabilities
- `ui-shell-dialogs`: the web UI shell (project navigation, waiting-for-you badge, design system, keyboard shortcuts) and the two-panel dialog stack (registry, breadcrumb, state kept, drafts, deep links, live content).

### Modified Capabilities

- `composition-root`: the Composition root requirement also migrates the `dialogs` module and binds the dialog drafts, the item sources and the attention source.

`app-daemon` and `domain-contracts` are used as specified; no requirement of theirs changes.

## Impact

- `apps/web`: new routes (root layout, `/projects/[project]/…`), features under `src/lib/features/{shell,dialogs,dev-fixture}`, shared UI and hooks, `app.css`, `components.json`, Vite config (Tailwind plugin).
- Composition root (`apps/web/src/lib/server/composition/`): new tokens and bindings (dialog drafts, item sources, attention source); the drafts migration joins `migrateToLatest`.
- Dependencies (exact versions): `tailwindcss`, `@tailwindcss/vite`, `bits-ui`, `tailwind-variants`, `tailwind-merge`, `clsx`, `tw-animate-css`, `@lucide/svelte`, `valibot` and `@playwright/test`.
- CI: Playwright browser install and an end-to-end step.
- The root page `/` keeps its greeting until `ui-connections-projects` replaces it with the project list.
