# UI Shell and Dialogs Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`ui-shell-dialogs`, `composition-root`) and `design.md`.

**Goal:** Ship the web UI shell (design system, project navigation, waiting-for-you badge, shortcuts) and the two-panel dialog stack (registry, breadcrumb, kept state, drafts, deep links, live content) that later UI changes extend.

**Architecture:** Pure domain for the stack and its URL codec; the URL is the stack's source of truth. Server data goes through remote functions over ports bound in the composition root (`ItemSource` map, `DialogDrafts`, `AttentionSource`); live data uses `query.live` generators fed by a `signalStream` over `EventBus` or a source's own watcher. Svelte components only render; hooks hold logic (svelte-coding-standards R1–R5).

**Tech Stack:** SvelteKit 3.5 (remote functions, `query.live`), Svelte 5 runes, Tailwind CSS 4, shadcn-svelte (bits-ui), Valibot, Kysely on SQLite, `bun test`, Playwright.

## Global Constraints

- Bun only (`bun`, `bunx`); exact versions, no ranges (`tests/repo/versions.test.ts`).
- `#lib` imports in `apps/web`, never `$lib`; no `svelte.config.*`.
- Components never import `*.remote.ts`; hooks export one `useX()` with an exported `interface X`; every remote argument has a Valibot schema (no `'unchecked'`).
- Each `.svelte` / `.svelte.ts` passes `bunx @sveltejs/mcp svelte-autofixer <file> --async`; run `bun ~/.agents/skills/svelte-coding-standards/scripts/check-structure.ts apps/web` before each commit touching `apps/web/src`.
- Live queries (`query.live`) never touch `locals.scope` (disposed when kit returns the streaming response); they resolve services through `appScope()` and pass `getRequestEvent().request.signal` to `signalStream`/`liveValue`. `query`/`form`/`command` use `locals.scope`.
- Vendored shadcn files under `apps/web/src/lib/shared/components/ui/` are exempt from the structure check's R4 naming only; `svelte-check --fail-on-warnings` and `oxlint --deny-warnings` still apply.
- E2E runs with one Playwright worker; each test uses its own fixture ids where it mutates state.
- Draft key: `<kind>:<id>`, kind `[a-z][a-z0-9-]*`, id non-empty; draft value JSON ≤ 65536 serialised UTF-8 bytes.
- Badge copy: `<n> waiting for you`; hidden at 0. Banner copy: `Content changed`, action `Reload`. Not-found copy: `Not found` with kind and id. 404 page copy: `Project not found`. Empty related group: `None`.
- `LIVE_RECONNECT_LIMIT = 16`; draft save debounce 500 ms.
- English for code, comments, commits; Conventional Commits.

## Review Focus

- A dialog id containing `/`, `:` or spaces (file excerpts like `src/a.ts:12`) must round-trip through the URL → pinned in Task 2 (`stack-url.test.ts` "ids with separators round-trip").
- A live stream whose client disconnects while `next()` is pending must still unsubscribe → Task 4 (`signal-stream.test.ts` "abort while waiting unsubscribes") and Task 9 (`live.e2e.ts` "stream released after the page closes").
- `Esc` pressed while focus is in the notes textarea of the top dialog still closes the top dialog only (bits-ui), but a plain-key shortcut must not fire → Task 9 (`live.e2e.ts` "typing does not trigger shortcuts").
- Opening the same item twice in a row (double click on a related row) must not push two dialogs → Task 2 (`stack.test.ts` "open of the current top is a no-op") and Task 7 hook uses it.
- A draft value that is valid JSON but not an object (e.g. a string) is accepted; `undefined`, functions, `NaN`, `bigint` and cyclic values are rejected → Task 5 (`draft.schema.test.ts` "non-JSON values fail").
- A change between a live query's first read and its subscription is not lost → Task 4 (`live-value.test.ts` "subscribes before the first read").

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `DialogRef` | new | `type DialogRef = Readonly<{ kind: string; id: string }>` in `apps/web/src/lib/features/dialogs/domain/dialog-ref.ts`; `parseDialogRef(raw: string): DialogRef \| null` (`<kind>:<id>`, split at the first `:`), `formatDialogRef(ref: DialogRef): string`, `KIND_PATTERN = /^[a-z][a-z0-9-]*$/` | yes (later UI changes) |
| `DialogStack` | new | `type DialogStack = readonly DialogRef[]`; `openDialog(s, ref): DialogStack`, `closeTop(s): DialogStack`, `closeAbove(s, index: number): DialogStack` in `domain/stack.ts` | yes |
| Stack URL format | new | repeated search param `d=<kind>:<id>` bottom→top; `stackFromUrl(url: URL): DialogStack`, `stackToUrl(url: URL, s: DialogStack): URL` in `domain/stack-url.ts` | yes (deep links) |
| `RelatedRow` | new | `Readonly<{ ref: DialogRef; kind: string; title: string; state: string }>` in `features/dialogs/domain/item-view.ts` | yes |
| `ItemView<B = unknown>` | new | `Readonly<{ ref: DialogRef; title: string; version: string; related: Readonly<Record<string, readonly RelatedRow[]>>; body: B }>` in `domain/item-view.ts` | yes |
| `DialogItemSource` | new | `interface DialogItemSource { readonly kind: string; load(id: string): Promise<ItemView \| null>; watch(id: string, onChange: () => void): () => void }` in `features/dialogs/server/item-source.ts` (prefix avoids the references module's `ItemSource`) | yes |
| `DialogItemSources` | new | `type DialogItemSources = ReadonlyMap<string, DialogItemSource>` | yes |
| `planClose`, `isStale` | new | `planClose(length: number, index: number, pushed: number): { kind: "back"; steps: number } \| { kind: "replace" } \| { kind: "none" }` (closing everything above `index`; `index = -1` closes all; `back` when `0 < steps <= pushed`); `isStale(rendered: string \| undefined, latest: string \| null \| undefined): boolean` (true when `latest !== undefined` and `rendered !== undefined` and they differ) in `features/dialogs/domain/{close-plan,staleness}.ts` | no |
| `appScope` | new | `appScope(): Promise<Scope>` in `apps/web/src/lib/server/composition/app-scope.ts`: installed app (`currentApp()`) or, in dev, the dev holder now in `hooks.server.ts` (moved here; `hooks.server.ts` calls it) | no |
| `DialogKind` | new | `interface DialogKind { readonly kind: string; readonly groups: readonly { id: string; label: string }[]; readonly Main: Component<MainPanelProps> }`; `MainPanelProps = { item: ItemView; stale: boolean; dialogKey: string }` in `features/dialogs/dialog-kind.ts` | yes |
| `#dev-extensions`, `#dev-adapters` | new | `apps/web/package.json` `imports` point to `./src/dev/none.ts` (`devExtensions: { dialogKinds: readonly DialogKind[] }`, client-safe) and `./src/dev/adapters-none.server.ts` (`devAdapters: { adapters(): { dialogItemSources?; attention? } }`, server-only); `vite.config.ts` resolves them to `extensions.ts` / `adapters.server.ts` when `command === "serve"`; `adapters.server.ts` statically imports `fixture.remote.ts`. Split in two because kit's server-only guard rejects a client-imported module that reaches `server/` code (types in `src/dev/dev-extensions.ts`) | no |
| Kind registration point | new | `apps/web/src/routes/dialog-kinds.ts`: `export async function registerAppDialogKinds(): Promise<void>` registering product kinds (none yet) and `devExtensions.dialogKinds` from `#dev-extensions` (D11; superseded the earlier `if (dev)` dynamic import); awaited once at the top of the root `+layout.svelte` script (runs on server and client) | yes |
| `registerDialogKinds` | new | `registerDialogKinds(kinds: readonly DialogKind[]): void`, `dialogKind(kind: string): DialogKind \| undefined` in `features/dialogs/kinds.ts` | yes |
| `DialogDrafts` | new | `interface DialogDrafts { get(key: string): Promise<unknown \| undefined>; save(key: string, value: unknown): Promise<void>; clear(key: string): Promise<void> }` | yes |
| `dialog_drafts` table | new | `key text primary key, value text not null, updated_at integer not null`; `dialogsMigrations` module `dialogs`, migration `202612120000_dialogs_create_drafts`; `DialogDraftsTables = { dialog_drafts: { key: string; value: string; updated_at: number } }` | no |
| `draftKeySchema`, `saveDraftSchema` | new | Valibot: key string matching `KIND_PATTERN` + `:` + ≥1 char; `saveDraftSchema = object({ key, value: unknown() })` with a check that `JSON.stringify(value)` returns a string without throwing, `JSON.parse` of it deep-equals `value` (rejects `NaN`, functions, `Date`, `Map`), and its UTF-8 byte length is ≤ 65536; also `isSaveDraft(input): boolean` (deviation, internal: lets tests validate without importing valibot, which only apps/web depends on) | no |
| `AttentionSource` | new | `interface AttentionSource { waitingCount(projectId: ProjectId): Promise<number> }`; `noAttention: AttentionSource` (always 0) in `features/shell/server/attention.ts` | yes (rebound by `requests`) |
| `signalStream` | new | `signalStream(subscribe: (onSignal: () => void) => () => void, abort: AbortSignal): AsyncIterableIterator<void>` (abort or `return()` → unsubscribe once, pending `next()` resolves `done`) in `apps/web/src/lib/server/live/signal-stream.ts` | no |
| `watchEvents` | new | `watchEvents(bus: EventBus, types: readonly EventType[], concerns: (e: DomainEvent) => boolean): (onSignal: () => void) => () => void` in `server/live/watch-events.ts` | yes (real item sources) |
| `liveValue` | new | `liveValue<T>(read: () => Promise<T>, subscribe: (onSignal: () => void) => () => void, abort: AbortSignal, equal: (a: T, b: T) => boolean = Object.is): AsyncGenerator<T>` (subscribes before the first read) in `server/live/live-value.ts` | no |
| Remote functions | new | `getItem(ref: DialogRef): ItemView \| null` (`query`), `watchItems(refs: DialogRef[]): Record<string, string \| null>` (`query.live`, versions keyed by `formatDialogRef`, at most `MAX_WATCHED_DIALOGS = 32` refs per call; the stack splits its distinct refs bottom→top with `chunkRefs(stack, 32)` and holds one stream per chunk, ⌈n/32⌉ streams, exactly one up to 32 dialogs; deviation, final review: replaces the per-dialog `watchItem(ref)`, since one stream per layer exhausted the browser's per-host connections) in `features/dialogs/remote/item.remote.ts`; `getDraft(key): unknown \| null` (`query`), `saveDraft({key,value})`, `clearDraft(key)` (`command`) in `remote/draft.remote.ts`; `waitingForYou(projectId: string): number` (`query.live`) in `features/shell/remote/attention.remote.ts`; `getProject(projectId: string): { id: string; name: string }` (`query`, `error(404, 'Project not found')`) in `features/shell/remote/project.remote.ts` | no |
| Shortcut registry | new | `parseKeySpec(spec: string, isMac: boolean): KeySpec` (`"r"`, `"mod+k"`, `"shift+?"`), `matches(spec: KeySpec, e: KeyboardEventLike): boolean` (deviation, internal: structural subset of `KeyboardEvent` so the pure part is testable without a DOM; `new ShortcutTable(isMac)` keeps platform detection in the hook), `isTextTarget(t: EventTarget \| null): boolean` in `lib/shared/utils/shortcuts.ts`; hook `useShortcuts(): Shortcuts` with `bind(scope: string, spec: string, run: () => void): () => void`, `setTopScope(scope: string \| null)`; `[getShortcuts, setShortcuts] = createContext<Shortcuts>()` | yes |
| Dialog stack context | new | `[getDialogStack, setDialogStack] = createContext<DialogStackHook>()` in `features/dialogs/hooks/use-dialog-stack.svelte.ts`; root layout calls `setDialogStack(useDialogStack())`; other code calls `getDialogStack()` | yes |
| Composition tokens | new | `DialogDraftsToken`, `DialogItemSourcesToken`, `AttentionSourceToken` in `tokens.ts`; `AppAdapters.dialogItemSources?: DialogItemSources`, `AppAdapters.attention?: AttentionSource`; `composeApp` deps gain `ui?: { dialogItemSources?: DialogItemSources; attention?: AttentionSource }` | no |
| `AppDatabase` | modified | adds `& DialogDraftsTables` | no |
| Scripts / CI | new | root `package.json` script `"test:e2e": "playwright test"`; `playwright.config.ts` projects `dev` (dev server, `tests/e2e/*.e2e.ts` except `binary.e2e.ts`) and `binary` (`binary.e2e.ts`, starts the compiled server itself); `workers: 1`; `.github/workflows/ci.yml` steps `bunx playwright install --with-deps chromium` and `bun run test:e2e` after `bun run check` | no |
| `apps/web/components.json` | new | shadcn-svelte config: `tailwind.css: "src/app.css"`, `baseColor: "neutral"`, aliases `components: "#lib/shared/components"`, `ui: "#lib/shared/components/ui"`, `utils: "#lib/shared/utils/cn"`, `hooks: "#lib/shared/hooks"`, `lib: "#lib"` | no |
| Dev fixture commands | new | dev-only `command`s in `features/dev-fixture/remote/fixture.remote.ts`: `seedProject(): string` (project id), `setAttention({ projectId, count })` (publishes `request.opened` with `kind: "question"`), `bumpFixture(id)`, `removeFixture(id)`, `resetFixture()`, `editFixture(id)` (bumps and calls `requested(watchItems, LIVE_RECONNECT_LIMIT).reconnectAll()`; the client calls it as `editFixture(id).updates(...chunks.map(watchItems))`, one update per chunk of the page's stack; deviation, final review: follows the `watchItems` multiplexing), `liveSubscribers(): number` (current fixture watchers); served only on the development server (`#dev-adapters`, design D11); fixture ids are `[a-z0-9-]+`, any id loads (`Fixture <id>`) unless removed | no |

---

## Task 1: Design system and Playwright harness — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5, 1.6
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `apps/web/package.json`, `package.json`, `apps/web/vite.config.ts`, `.github/workflows/ci.yml`, `tests/repo/web.test.ts`, `tests/repo/ci.test.ts`, `bun.lock`, `.gitignore`
- Create: `apps/web/src/app.css`, `apps/web/src/routes/+layout.svelte`, `apps/web/components.json`, `apps/web/src/lib/shared/utils/cn.ts`, `apps/web/src/lib/shared/components/ui/**`, `playwright.config.ts`, `tests/e2e/theme.e2e.ts`, `scripts/check-web-structure.ts`

**Interfaces:** Produces `cn(...inputs: ClassValue[]): string`; UI components `Button`, `Dialog.*`, `Badge`, `Breadcrumb.*`, `ScrollArea`, `Collapsible.*`, `DropdownMenu.*`, `RadioGroup.*`, `Textarea` from `#lib/shared/components/ui/<name>/index.ts`; `playwright.config.ts` with projects `dev` and `binary` (Contracts); `scripts/check-web-structure.ts` (runs `~/.agents/skills/svelte-coding-standards/scripts/check-structure.ts` on `apps/web` when that file exists, drops R4 findings under `src/lib/shared/components/ui/`, exits non-zero on any other finding; a local pre-commit step, not part of `bun run check` or CI, because the skill is not in the repo).

- [ ] **Step 1:** Add to `tests/repo/web.test.ts`: `test("apps/web/src never imports $lib")` scanning `apps/web/src/**/*.{ts,svelte}` for `from "$lib` / `from '$lib` → none. Add to `tests/repo/ci.test.ts`: `test("ci runs e2e after check")` → steps contain `bunx playwright install --with-deps chromium` and `bun run test:e2e`, both after `bun run check`. Run `bun test tests/repo` → the CI test FAILS.
- [ ] **Step 2:** `bun add -E` in `apps/web` (dev): `tailwindcss @tailwindcss/vite bits-ui tailwind-variants tailwind-merge clsx tw-animate-css @lucide/svelte valibot`; root: `bun add -dE @playwright/test`. Run `bun test tests/repo` to see whether `workspace.test.ts` needs root mirrors.
- [ ] **Step 3:** Add `tailwindcss()` before `sveltekit(...)` in `vite.config.ts`. `src/app.css`: `@import "tailwindcss"; @import "tw-animate-css";`, shadcn `neutral` tokens in `:root` and in `@media (prefers-color-scheme: dark) { :root { ... } }`, `@theme inline` mapping, `@layer base { body { @apply bg-background text-foreground; } }`. `+layout.svelte` imports `../app.css` and renders `children`.
- [ ] **Step 4 (spike):** Write `components.json` (Contracts), then run the shadcn-svelte CLI pinned to its current release (`bunx shadcn-svelte@<x.y.z> add button dialog badge breadcrumb scroll-area collapsible dropdown-menu radio-group textarea`, version recorded in the commit message). If it cannot resolve `#lib` aliases, copy the same components from the shadcn-svelte registry by hand. Rewrite every `$lib` import to `#lib`. Add `cn.ts`.
- [ ] **Step 5:** `playwright.config.ts`: at config load `process.env.LIVESPEC_E2E_DATA ??= mkdtempSync(join(tmpdir(), "livespec-e2e-"))` (Playwright re-evaluates the config per worker; the env var keeps one dir); top-level `webServer` `{ command: "bun run --cwd apps/web dev --host 127.0.0.1 --port 4399 --strictPort", url: "http://127.0.0.1:4399/", env: { LIVESPEC_DATA_DIR: process.env.LIVESPEC_E2E_DATA } }`; `workers: 1`; project `dev` (`baseURL http://127.0.0.1:4399`, `testIgnore: "binary.e2e.ts"`); project `binary` (`testMatch: "binary.e2e.ts"`). `.gitignore` adds `test-results/`, `playwright-report/`. Root script `test:e2e`; CI steps.
- [ ] **Step 6:** `tests/e2e/theme.e2e.ts`: "dark tokens" (`colorScheme: "dark"`) and "light tokens": insert a probe `div` with `background: var(--background)` and compare its computed `backgroundColor` with `document.body`'s; then assert dark and light body colours differ.
- [ ] **Step 7:** `scripts/check-web-structure.ts`; run it, `bun run check` and `bun run test:e2e` → PASS (`tests/web/executable.test.ts` greeting still passes).
- [ ] **Step 8:** Commit `feat(web): tailwind 4 and shadcn-svelte design system with playwright harness`.

---

## Task 2: Dialog stack domain and URL codec — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/features/dialogs/domain/{dialog-ref,stack,stack-url,item-view,close-plan,staleness}.ts`, `apps/web/src/lib/features/dialogs/domain.ts`, `tests/web/dialogs/{dialog-ref,stack,stack-url,close-plan,staleness}.test.ts`

**Interfaces:** Produces `DialogRef`, `parseDialogRef`, `formatDialogRef`, `KIND_PATTERN`, `DialogStack`, `openDialog`, `closeTop`, `closeAbove`, `stackFromUrl`, `stackToUrl`, `ItemView`, `RelatedRow`, `planClose`, `isStale` (Contracts), all re-exported from `features/dialogs/domain.ts`.

- [ ] **Step 1:** Tests: `parseDialogRef("fixture:a")` → `{kind:"fixture",id:"a"}`; `parseDialogRef("file:src/a.ts:12")` → id `src/a.ts:12`; `null` for `"bad"`, `"Fixture:a"`, `"fixture:"`, `":a"`. Stack: `openDialog([], a)` → `[a]`; "open of the current top is a no-op" → same array; `openDialog([a], b)` → `[a,b]`; `closeTop([a,b])` → `[a]`; `closeTop([])` → `[]`; `closeAbove([a,b,c], 0)` → `[a]`. URL: "malformed entries are dropped" (`?d=fixture:a&d=bad&d=fixture:b&q=1` → `[a,b]`); `stackToUrl` keeps path and `q=1` and replaces every `d`; "ids with separators round-trip" for id `src/a b.ts:12`. `planClose(3, 1, 2)` → `{kind:"back",steps:1}`; `planClose(3, -1, 2)` → `{kind:"replace"}` (3 > 2); `planClose(2, 1, 0)` → `{kind:"none"}`; `planClose(2, 0, 0)` → `{kind:"replace"}`. `isStale("1","2")` true; `isStale("1","1")` false; `isStale("1", null)` true; `isStale(undefined,"1")` false; `isStale("1", undefined)` false.
- [ ] **Step 2:** Run `bun test tests/web/dialogs` → FAIL.
- [ ] **Step 3:** Implement per Contracts (pure TS, no runes, no IO).
- [ ] **Step 4:** Run → PASS. Commit `feat(web): dialog stack domain and URL codec`.

---

## Task 3: Keyboard shortcut registry — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/shared/utils/shortcuts.ts`, `apps/web/src/lib/shared/hooks/use-shortcuts.svelte.ts`, `tests/web/shared/shortcuts.test.ts`

**Interfaces:** Produces `parseKeySpec`, `matches`, `isTextTarget`, `ShortcutTable { add(scope, spec, run): () => void; dispatch(e: KeyboardEventLike, topScope: string | null): boolean }`, `useShortcuts(): Shortcuts`, `getShortcuts`/`setShortcuts` (Contracts). `KeyboardEventLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "target">`.

- [ ] **Step 1:** Tests: `matches(parseKeySpec("r", false), ev("r"))` true, with `ctrlKey` false; `parseKeySpec("mod+k", true)` matches `metaKey`, `parseKeySpec("mod+k", false)` matches `ctrlKey`; `isTextTarget` true for stubs `{tagName:"INPUT",type:"text"}`, `{tagName:"TEXTAREA"}`, `{isContentEditable:true}`, false for `{tagName:"INPUT",type:"checkbox"}`. `ShortcutTable`: "duplicate binding throws" (`add("s1","r")` twice); "top scope only" (`r` in `d1` and `d2`, `dispatch(r,"d2")` runs only d2's; a `global` `g` runs with any top); "text target ignores plain keys" (plain `r` from a textarea runs nothing; `mod+k` does).
- [ ] **Step 2:** Run → FAIL. Implement in `shortcuts.ts`; run → PASS.
- [ ] **Step 3:** Hook: class implementing `Shortcuts` over a `ShortcutTable`; `isMac` from `navigator.platform` read in the browser only; one `window` `keydown` listener registered in `$effect` (removed on teardown) that calls `preventDefault()` when `dispatch` returns true; `setTopScope` stores `$state`. Autofixer.
- [ ] **Step 4:** Commit `feat(web): keyboard shortcut registry`.

---

## Task 4: Live stream helper — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/server/live/{signal-stream,watch-events,live-value}.ts`, `apps/web/src/lib/server/composition/app-scope.ts`, `tests/web/live/{signal-stream,watch-events,live-value}.test.ts`, `tests/web/composition/app-scope.test.ts`
- Modify: `apps/web/src/hooks.server.ts` (use `appScope()`; the dev holder moves to `app-scope.ts`)

**Interfaces:** Produces `signalStream`, `watchEvents`, `liveValue`, `appScope` (Contracts). `app-scope.ts` takes its dev composer lazily: `appScope(composeForDev?: () => Promise<Scope>)` is not public; it exports `appScope(): Promise<Scope>` and `setDevComposer(fn: () => Promise<Scope>): void` called once by `hooks.server.ts` in dev.

- [ ] **Step 1:** Tests: "coalesces" (three signals while not reading → one item); "return unsubscribes" (unsubscribe called once after `it.return()`); "abort while waiting unsubscribes" (pending `next()`, then `controller.abort()` → unsubscribe called once and the pending `next()` resolves `{done:true}`); an already-aborted signal yields nothing and never subscribes. `watchEvents` with `InMemoryEventBus`: subscribed to `["request.opened"]`, `concerns = e => e.projectId === p1`; an event of `p2` → no signal; of `p1` → one; "no handler left after unsubscribe" (publish reports `delivered: 0`). `liveValue`: "subscribes before the first read" (the subscribe stub fires a signal synchronously during subscription and `read` returns 1 then 2 → yields `[1, 2]`); same value is not repeated; abort ends it and unsubscribes. `app-scope.test.ts`: with an installed app, `appScope()` returns it; without one and without a dev composer it rejects with `App container is not installed`; with a dev composer it is called once across two calls.
- [ ] **Step 2:** Run → FAIL; implement; run → PASS. Update `hooks.server.ts` to `setDevComposer(composeForDev)` in dev and `createHandle(appScope)`; `bun test tests/web/composition` → PASS.
- [ ] **Step 3:** Commit `feat(web): live signal streams and app scope for query.live`.

---

## Task 5: Drafts storage and composition wiring — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5, 5.6
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `apps/web/src/lib/features/dialogs/server/{drafts.store,drafts.repository,item-source}.ts`, `apps/web/src/lib/features/dialogs/schemas/draft.schema.ts`, `apps/web/src/lib/features/shell/server/attention.ts`, `tests/web/dialogs/{drafts.repository,draft.schema}.test.ts`
- Modify: `apps/web/src/lib/server/composition/{tokens,wire,compose}.ts`, `tests/web/composition/{compose,wire}.test.ts`

**Interfaces:** Consumes `KIND_PATTERN`, `ItemView` (Task 2). Produces `dialogsMigrations: ModuleMigrations`, `DialogDraftsTables`, `createDialogDrafts(db: Kysely<DialogDraftsTables>, clock: Clock): DialogDrafts`, `draftKeySchema`, `saveDraftSchema`, `DialogItemSource`, `DialogItemSources`, `AttentionSource`, `noAttention`, tokens (Contracts).

- [ ] **Step 1:** Tests: repository on `createTestStore({ modules: [dialogsMigrations] })` (also proves the module name passes `validateMigrationNames`) — missing key → `undefined`; `save("fixture:a", {notes:"x"})` then `get` → `{notes:"x"}`; second `save` overwrites; `clear` → `undefined`. Schema — `{key:"fixture:a", value:"str"}` passes; "malformed keys fail" for `"Fixture:"`, `"fixture"`, `"fixture:"`; "oversized value fails" for `"é".repeat(32769)` (65538 bytes, 32769 chars); "non-JSON values fail" for `undefined`, `() => 1`, `NaN`, `1n`, `new Date(0)`, a cyclic object.
- [ ] **Step 2:** Run → FAIL; implement migration, repository (upsert `on conflict(key) do update`, `updated_at = clock.now().getTime()`), schemas; run → PASS.
- [ ] **Step 3:** Composition tests: extend `compose.test.ts` "container from AppConfig" with `dialogs` in the migrated modules and `DialogDraftsToken`, `DialogItemSourcesToken`, `AttentionSourceToken` resolving; add `test("Default attention source reports nothing")` → `waitingCount(idOf("project","project-1"))` is 0; extend `wire.test.ts` `MODULES` with `dialogsMigrations`, resolve the three tokens, and passing `dialogItemSources` in `AppAdapters` makes `DialogItemSourcesToken` return it. Run → FAIL.
- [ ] **Step 4:** Add tokens and `DialogDraftsTables` to `AppDatabase`; bind in `wire.ts` after the model pools binding (`DialogDraftsToken` singleton over the store and clock; `DialogItemSourcesToken` `value(a.dialogItemSources ?? new Map())`; `AttentionSourceToken` `value(a.attention ?? noAttention)`); `compose.ts` adds `dialogsMigrations` and forwards `deps.ui`. Run `bun test tests/web/composition tests/web/dialogs` → PASS.
- [ ] **Step 5:** Commit `feat(web): dialog drafts store and shell ports in the composition root`.

---

## Task 6: Remote functions — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5
**Difficulty:** Hard
**Blocked by:** Task 1, Task 4, Task 5

**Files:**
- Create: `apps/web/src/lib/features/dialogs/server/{item.service,draft.service}.ts`, `apps/web/src/lib/features/dialogs/remote/{item,draft}.remote.ts`, `apps/web/src/lib/features/dialogs/schemas/dialog-ref.schema.ts`, `apps/web/src/lib/features/shell/server/{attention.service,project.service}.ts`, `apps/web/src/lib/features/shell/remote/{attention,project}.remote.ts`, `tests/web/dialogs/{item.service,draft.service}.test.ts`, `tests/web/shell/{attention.service,project.service}.test.ts`

**Interfaces:** Consumes Tasks 4–5. Produces the remote functions (Contracts) and services: `loadItem(sources: DialogItemSources, ref): Promise<ItemView | null>`; `itemVersions(sources, ref, abort: AbortSignal): AsyncGenerator<string | null>`; `waitingCounts(attention: AttentionSource, bus: EventBus, projectId: ProjectId, abort: AbortSignal): AsyncGenerator<number>`; `projectSummary(projects: ProjectService, raw: string): Promise<{ id: string; name: string } | null>` (`parseId` → `null` when malformed or unknown; name `owner/name`); `readDraft(drafts, key): Promise<unknown | null>`.

- [ ] **Step 1:** Service tests with fakes: `loadItem` unknown kind → `null`; known kind and missing id → `null`; found → view. `itemVersions` over a stub source with a manual `watch` trigger: yields `"1"`, then `"2"` after a bump, `null` after removal; abort unsubscribes. `waitingCounts` with `InMemoryEventBus` and a counting fake attention source: yields the initial count; `request.opened` for the project → re-read and yield; "other projects' events are ignored" (event for another project → read count unchanged). `projectSummary` → `null` for `"not-an-id"` and for an unknown valid id; `acme/demo` for a seeded fake project.
- [ ] **Step 2:** Run → FAIL; implement services; run → PASS.
- [ ] **Step 3:** Remotes (no logic beyond resolve → call service): `getItem(dialogRefSchema)` via `locals.scope`; `watchItem(dialogRefSchema)` = `query.live` that first reads `const abort = getRequestEvent().request.signal` synchronously, then yields from `itemVersions((await appScope()).resolve(DialogItemSourcesToken), ref, abort)` (same order in `waitingForYou`); `getDraft(draftKeySchema)`; `saveDraft(saveDraftSchema)` saves then `getDraft(key).set(value)`; `clearDraft(draftKeySchema)` clears then `getDraft(key).set(null)`; `waitingForYou(string())` → `error(404, "Project not found")` if the id does not parse, else `query.live` over `waitingCounts` with the app scope's `AttentionSourceToken` and `EventBusToken`; `getProject(string())` → `error(404, "Project not found")` on `null`. `dialogRefSchema = object({ kind: pipe(string(), regex(KIND_PATTERN)), id: pipe(string(), minLength(1)) })`.
- [ ] **Step 4:** `bun run typecheck` → PASS. Commit `feat(web): item, draft, attention and project remote functions`.

---

## Task 7: Dialog host, layout and registry — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4, 7.5, 7.6
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2, Task 3, Task 6

**Files:**
- Create: `apps/web/src/lib/features/dialogs/{dialog-kind,kinds,index}.ts`, `apps/web/src/lib/features/dialogs/hooks/{use-dialog-stack,use-dialog-item,use-dialog-draft}.svelte.ts`, `apps/web/src/lib/features/dialogs/components/{DialogHost,DialogFrame,DialogBreadcrumb,RelatedPanel,RelatedRow,ContentChangedBanner,NotFoundDialog}.svelte`, `apps/web/src/routes/dialog-kinds.ts`, `tests/web/dialogs/kinds.test.ts`
- Modify: `apps/web/src/routes/+layout.svelte`

**Interfaces:** Consumes Tasks 1–3, 6. Produces `DialogKind`, `MainPanelProps`, `registerDialogKinds`, `dialogKind`, `registerAppDialogKinds`, `getDialogStack`/`setDialogStack` (Contracts); `useDialogStack(): DialogStackHook { readonly stack: DialogStack; open(ref): void; closeTop(): void; closeAbove(index): void }`; `useDialogItem(ref: () => DialogRef): DialogItem { readonly item: ItemView | null; readonly stale: boolean; reload(): Promise<void> }`; `useDialogDraft<T>(key: () => string): DialogDraft<T> { readonly value: T | undefined; set(v: T): void; clear(): Promise<void> }`. `features/dialogs/index.ts` exports `getDialogStack`, `useDialogDraft`, `registerDialogKinds`, `DialogKind`, `MainPanelProps`, `watchItem` (client-safe remote re-export for other features).

- [ ] **Step 1:** `kinds.test.ts`: `registerDialogKinds([k])` then `dialogKind("fixture")` → `k`; registering the same kind again throws; unknown → `undefined`. Implement `kinds.ts` (module-level `Map` holding static code, not user data). Run → PASS.
- [ ] **Step 2:** `useDialogStack` (class): `stack = $derived(stackFromUrl(page.url))`; `#pushed = $state(0)`; `open(ref)` → no-op if `openDialog` returns the same array, else `goto(stackToUrl(...), { noScroll: true, keepFocus: true })`, `#pushed++`; `closeAbove(i)` → `planClose(stack.length, i, #pushed)`: `back` → `history.go(-steps)`, `#pushed -= steps`; `replace` → `goto(..., { replaceState: true, noScroll: true })`, `#pushed = 0`; `closeTop()` = `closeAbove(stack.length - 2)`. A `popstate` listener (in `$effect`) lowers `#pushed` by the number of dialogs removed, not below 0. *(Superseded by the final-review fix: kit 3 `goto` uses `reset: false` / `replace: true`, and `pushed` is read from `page.state.dialogsPushed` stored on each pushed entry instead of a counter with popstate deltas; see design D3 and apply.md.)*
- [ ] **Step 3:** `DialogHost` gets the stack from `getDialogStack()` and renders `{#each stack as ref, i (formatDialogRef(ref) + '@' + i)}` a `Dialog.Root open` with `interactOutsideBehavior="ignore"`, `onEscapeKeydown`/`onOpenChange(false)` → `closeAbove(i - 1)` only for the top; lower ones get `inert`, the overlay dim and a translate offset of `depth * 12px`; it calls `getShortcuts().setTopScope(formatDialogRef(top))`. `DialogFrame`: `DialogBreadcrumb` (titles joined by `›`, crumb click → `closeAbove(i)`), main panel via `dialogKind(ref.kind)?.Main` or `NotFoundDialog` (`Not found`, kind, id), `RelatedPanel` iterating `kind.groups` in order as `Collapsible`s open by default with rows (kind, title, state) or `None`; a row click → `open(row.ref)`. Both panels in `ScrollArea`.
- [ ] **Step 4:** `useDialogItem`: `getItem(ref)`; iterate `watchItem(ref)` and set `stale = isStale(item?.version, latest)`; `reload()` → `await getItem(ref).refresh()`, `stale = false`. `ContentChangedBanner` shows `Content changed` + `Reload` when `stale`. After a reload with a `null` item the frame renders `NotFoundDialog`.
- [ ] **Step 5:** `useDialogDraft`: reads `getDraft(key)`; `set` updates a local `$state` and debounces `saveDraft` by 500 ms; its `$effect` teardown flushes a pending save (the dialog unmounts on close); `clear()` cancels the timer and calls `clearDraft`.
- [ ] **Step 6:** `dialog-kinds.ts` (Contracts; no product kinds yet). Root layout: `await registerAppDialogKinds()` (module-level promise, once), `setShortcuts(useShortcuts())`, `setDialogStack(useDialogStack())`, `<DialogHost />` after `children`. Autofixer on every new file, `bun scripts/check-web-structure.ts`, `bun run typecheck` → PASS. Behaviour is proven by Task 9 e2e.
- [ ] **Step 7:** Commit `feat(web): two-panel dialog stack host`.

---

## Task 8: Project shell — implements 8

**Covers:** 8.1, 8.2
**Difficulty:** Normal
**Blocked by:** Task 1, Task 6, Task 7

**Files:**
- Create: `apps/web/src/lib/features/shell/components/{ProjectHeader,ProjectNav,WaitingBadge,ViewPlaceholder}.svelte`, `apps/web/src/lib/features/shell/hooks/{use-project,use-waiting-for-you}.svelte.ts`, `apps/web/src/lib/features/shell/index.ts`, `apps/web/src/routes/projects/[project]/{+layout.svelte,+page.svelte,shapings/+page.svelte,specs/+page.svelte}`, `apps/web/src/routes/+error.svelte`

**Interfaces:** Consumes `getProject`, `waitingForYou` (Task 6). Produces `useProject(id: () => string): ProjectView { readonly project: { id: string; name: string } }`, `useWaitingForYou(id: () => string): WaitingForYou { readonly count: number }`.

- [ ] **Step 1:** `ProjectNav` links built with `resolve()`: `Shapings` → `/projects/[project]/shapings`, `Changes` → `/projects/[project]`, `Specs` → `/projects/[project]/specs`, `aria-current="page"` when `page.url.pathname` equals the link. `WaitingBadge` renders nothing at 0, else `Badge` with `{count} waiting for you`. Header shows the repo name.
- [ ] **Step 2:** Project layout composes header + nav + `children`; it awaits `useProject(...)`'s project at the top level (the hook calls `getProject`), so an `error(404)` during SSR becomes the route error; `+error.svelte` shows `Project not found` for status 404. Pages render `ViewPlaceholder` with the view name.
- [ ] **Step 3:** Run the Task 9 shell e2e "unknown project" early: it asserts `response.status() === 404`. If the async render error does not set 404, add the fallback: a `handle` guard in `hooks.server.ts` composing `createHandle` that, for `/projects/<id>` paths, resolves `ProjectsToken` from the request scope and returns `error(404, "Project not found")` before rendering (keep the remote check).
- [ ] **Step 4:** Autofixer, `bun scripts/check-web-structure.ts`, `bun run typecheck` → PASS. Commit `feat(web): project shell with navigation and waiting badge`.

---

## Task 9: Development fixture kind and end-to-end acceptance — implements 9

**Covers:** 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9
**Difficulty:** Hard
**Blocked by:** Task 1, Task 5, Task 7, Task 8

**Files:**
- Create: `apps/web/src/lib/features/dev-fixture/server/{fixture-source,fixture-attention,handles}.ts`, `apps/web/src/lib/features/dev-fixture/remote/fixture.remote.ts`, `apps/web/src/lib/features/dev-fixture/components/FixtureMain.svelte`, `apps/web/src/lib/features/dev-fixture/hooks/{use-fixture-answer,use-fixture-actions}.svelte.ts`, `apps/web/src/lib/features/dev-fixture/index.ts`, `tests/e2e/{dialogs,deep-links,drafts,live,shell,binary}.e2e.ts`, `tests/e2e/support/fixture.ts`, `tests/web/dev-fixture/{fixture-source,fixture-attention}.test.ts`
- Modify: `apps/web/src/hooks.server.ts` (dev only, both dynamic so fixture code stays out of the production graph: `composeForDev` does `const { devFixtureAdapters } = await import("#lib/features/dev-fixture/server/handles.ts")` and passes `ui: devFixtureAdapters()`; `if (dev) await import("#lib/features/dev-fixture/remote/fixture.remote.ts")` so kit emits the remote file), `apps/web/src/routes/dialog-kinds.ts` (dev import of the fixture kind) *(Superseded by Task 10 / design D11: the fixture is selected at build time through `#dev-extensions` / `#dev-adapters`; no `devOnly()` or `if (dev)` imports.)*

**Interfaces:** Consumes everything above; reaches dialogs only through `#lib/features/dialogs/index.ts` and `domain.ts`. Produces `createFixtureSource(): FixtureSource` (a `DialogItemSource` plus `bump(id)`, `remove(id)`, `reset()`, `watchers(): number`); any id loads as `Fixture <id>` with related `Spec: [<id>-spec]`, `Work: []`, `Origin: [<id>-origin]` and body `{ paragraphs: 60 }` unless removed. `createFixtureAttention(): { source: AttentionSource; set(projectId: ProjectId, n: number): void }`. `devFixtureAdapters()` keeps both on `globalThis[Symbol.for("livespec.dev-fixture")]` (survives HMR) and returns `{ dialogItemSources: new Map([["fixture", source]]), attention }`. `fixtureKind: DialogKind` with groups `spec`/`Spec`, `work`/`Work`, `origin`/`Origin`. `FixtureMain` uses `useFixtureAnswer` (draft `{ option: "A" | "B" | null; notes: string }`), a `RadioGroup`, a notes `Textarea`, a `DropdownMenu` (`Esc` target), `Submit` (disabled when `stale`; clears the draft and the form), and binds `r` in its dialog scope incrementing a visible `r pressed: <n>`. `tests/e2e/support/fixture.ts` calls fixture remotes from the page with `page.evaluate(() => import("/src/lib/features/dev-fixture/remote/fixture.remote.ts").then(m => m.<fn>(...)))`.

- [ ] **Step 1:** Unit tests: `load("a")` has groups in order and empty `work`; `bump("a")` changes the version and calls watchers; `remove("a")` → `null` and watchers called; unsubscribe stops calls and `watchers()` drops; `reset()` restores removed items. Attention: `set(p, 2)` → `waitingCount(p)` 2, other projects 0. Run → FAIL; implement; → PASS.
- [ ] **Step 2:** Fixture remotes (Contracts); each `error(404)` unless `dev`; `setAttention` resolves `EventBusToken`/`IdGeneratorToken` from `locals.scope` and publishes `request.opened` (`kind: "question"`); `seedProject` adds `acme/demo` (`forge "github"`, host `github.com`) via `ProjectsToken` and returns the existing id on `project-exists`. Wire `devFixtureAdapters()` into `composeForDev`; dev import of `fixtureKind` in `dialog-kinds.ts`; `hooks.server.ts` imports `fixture.remote.ts` dynamically in dev. If kit does not emit a remote file reached only through a dynamic import, fall back to a static import (every fixture command already answers 404 outside dev) and record it in apply.md. *(Superseded by Task 10 / design D11: the fixture is selected at build time through `#dev-extensions` / `#dev-adapters`; no `devOnly()` or `if (dev)` imports.)*
- [ ] **Step 3:** E2E tests, one `test(...)` per scenario named as in the Scenario → test map. Each test uses its own fixture ids (e.g. `test-<n>`) and `beforeEach` calls `resetFixture()`. Back via `page.goBack()`; other tab via `context.newPage()`; "mutation reconnects live queries" calls `editFixture(id).updates(watchItem(ref))` from the page and asserts the banner; "update arrives without polling" records `page.on("request")` from just after `bumpFixture` until the banner shows and asserts no request URL containing `/_app/remote/`; "stream released after the page closes" opens `d=fixture:<id>` in a second page, reads `liveSubscribers()` (≥ 1), closes that page, and polls `liveSubscribers()` from the first page until it drops back (timeout 5 s). If it never drops, the adapter does not forward the client disconnect to `request.signal`: stop and report it (fix in `@livespec/adapter-bun`), do not weaken the test.
- [ ] **Step 4:** `tests/e2e/binary.e2e.ts` ("built binary has no fixture kind"): no build inside the test; it uses `apps/web/build/server` produced by `bun run build` (CI runs `check` first) and fails with `run bun run build first` when it is missing. Start the compiled server on a free port with a temp data dir, read `Listening on …` and the token from the printed URL or the instance file, `page.goto("/?t=<token>&d=fixture:a")`, expect `Not found` with `fixture` and `a`. *(Updated after merging main: the daemon no longer issues a browser token (#110); the test reads `Listening on http://127.0.0.1:<port>/` and opens `/?d=fixture:a`.)*
- [ ] **Step 5:** Run `bun run check`, `bun scripts/check-web-structure.ts` and `bun run test:e2e` → PASS. Commit `test(web): fixture dialog kind and end-to-end acceptance`.

---

## Task 10: Build-time development extensions — implements 10

**Covers:** 10.1, 10.2, 10.3
**Difficulty:** Normal
**Blocked by:** Task 9

**Files:**
- Create: `apps/web/src/dev/{dev-extensions,extensions,none}.ts`
- Modify: `apps/web/package.json` (`imports`), `apps/web/vite.config.ts`, `apps/web/src/routes/dialog-kinds.ts`, `apps/web/src/hooks.server.ts`, `apps/web/src/lib/features/dev-fixture/remote/fixture.remote.ts` (drop `devOnly`), `tests/web/executable.test.ts` or `tests/repo/web.test.ts`, `scripts/check-web-structure.ts` if `src/dev/` needs an allowance

**Interfaces:** Consumes `fixtureKind`, `devFixtureAdapters()` (Task 9), `DialogKind`, `DialogItemSources`, `AttentionSource`. Produces `#dev-extensions` (Contracts).

- [ ] **Step 0 (spike):** confirm kit serves `fixture.remote.ts` when it reaches the dev graph only through the aliased `#dev-extensions` module (run one fixture e2e). If not, stop and report.
- [ ] **Step 1:** Failing test: built server contains none of `bumpFixture`, `createFixtureSource`, `dev-fixture`, `r pressed` (read `apps/web/build/server` after `bun run build`; reuse the build of `executable.test.ts`). Run → FAIL (today they are present).
- [ ] **Step 2:** Implement `src/dev/*`, the `imports` entry and a `vite.config.ts` resolver plugin (`resolveId` for `#dev-extensions`, `enforce: "pre"`, chooses by `config.command`); `dialog-kinds.ts` registers `devExtensions.dialogKinds`; `hooks.server.ts` `composeForDev` passes `ui: devExtensions.adapters()`; remove the dynamic fixture imports, the `if (dev)` fixture branch, `devOnly()`, and the `draft.remote.ts` import (it reaches the graph through `useDialogDraft`; verified by build output).
- [ ] **Step 3:** `bun run check`, `bun scripts/check-web-structure.ts`, `bun run test:e2e` (dev + binary) → PASS. Commit `refactor(web): select development extensions at build time`.

---

## Scenario → test

**ui-shell-dialogs**
- Tokens drive the theme → `tests/e2e/theme.e2e.ts` "dark tokens", "light tokens"
- No `$lib` imports → `tests/repo/web.test.ts` "apps/web/src never imports $lib"
- Default view is Changes → `shell.e2e.ts` "default view is Changes"
- Switching views → `shell.e2e.ts` "switching views"
- Unknown project → `shell.e2e.ts` "unknown project"
- Malformed project id → `shell.e2e.ts` "malformed project id"
- Badge shows the count → `shell.e2e.ts` "badge shows the count"
- Badge hidden at zero → `shell.e2e.ts` "badge hidden at zero"
- Badge updates live → `live.e2e.ts` "badge updates live"
- Other projects' events are ignored → `tests/web/shell/attention.service.test.ts` "other projects' events are ignored"
- Related groups in fixed order → `dialogs.e2e.ts` "related groups in fixed order"
- Related row content → `dialogs.e2e.ts` "related row content"
- Unknown kind → `dialogs.e2e.ts` "unknown kind"
- Missing item → `dialogs.e2e.ts` "missing item"
- Development fixture kind → `dialogs.e2e.ts` "fixture kind on the dev server" + `tests/e2e/binary.e2e.ts` "built binary has no fixture kind"
- Related item stacks on top → `dialogs.e2e.ts` "related item stacks on top"
- Lower dialogs are inert → `dialogs.e2e.ts` "lower dialogs are inert"
- Crumbs list the stack → `dialogs.e2e.ts` "crumbs list the stack"
- Crumb returns to a dialog → `dialogs.e2e.ts` "crumb returns to a dialog"
- Escape closes only the top → `dialogs.e2e.ts` "escape closes only the top"
- Back closes the top → `dialogs.e2e.ts` "back closes the top"
- Closing a deep-linked stack → `deep-links.e2e.ts` "closing a deep-linked stack"
- Escape inside a menu → `dialogs.e2e.ts` "escape inside a menu"
- Closing the top restores the one below → `dialogs.e2e.ts` "closing the top restores the one below"
- Draft survives closing → `drafts.e2e.ts` "draft survives closing"
- Draft survives a reload → `drafts.e2e.ts` "draft survives a reload"
- Draft in another tab → `drafts.e2e.ts` "draft in another tab"
- Submit clears the draft → `drafts.e2e.ts` "submit clears the draft"
- Oversized draft is rejected → `tests/web/dialogs/draft.schema.test.ts` "oversized value fails" + `drafts.e2e.ts` "oversized draft is rejected" (calls `saveDraft` from the page, expects rejection and `getDraft` unchanged)
- Malformed draft key is rejected → `draft.schema.test.ts` "malformed keys fail" + `drafts.e2e.ts` "malformed draft key is rejected"
- Reloading a deep link reopens the stack → `deep-links.e2e.ts` "reloading a deep link reopens the stack"
- Shared link in another tab → `deep-links.e2e.ts` "shared link in another tab"
- Malformed entries are ignored → `tests/web/dialogs/stack-url.test.ts` "malformed entries are dropped" + `deep-links.e2e.ts` "malformed entries are ignored"
- Opening adds a history entry → `deep-links.e2e.ts` "opening adds a history entry"
- Update arrives without polling → `live.e2e.ts` "update arrives without polling"
- Mutation reconnects live queries → `live.e2e.ts` "mutation reconnects live queries"
- Disconnect releases the subscription → `tests/web/live/signal-stream.test.ts` "abort while waiting unsubscribes" + `live.e2e.ts` "stream released after the page closes"
- Banner on change → `live.e2e.ts` "banner on change"
- Item removed while open → `live.e2e.ts` "item removed while open"
- Reload clears the banner → `live.e2e.ts` "reload clears the banner"
- Top dialog scope only → `tests/web/shared/shortcuts.test.ts` "top scope only" + `live.e2e.ts` "top dialog scope only"
- Typing does not trigger shortcuts → `shortcuts.test.ts` "text target ignores plain keys" + `live.e2e.ts` "typing does not trigger shortcuts"
- Duplicate binding → `shortcuts.test.ts` "duplicate binding throws"

**composition-root** (existing scenarios keep their tests in `tests/web/composition/*.test.ts`)
- Container from AppConfig → `compose.test.ts` "container from AppConfig" (extended)
- Default attention source reports nothing → `compose.test.ts` "Default attention source reports nothing"
- App settings default from the home directory → `compose.test.ts` "app settings default from the home directory"
- Settings reach the adapters → `compose.test.ts` "settings reach the adapters"
- Store is closed last → `wire.test.ts` "store is closed last"
- Container from fakes → `wire.test.ts` "container from fakes"
- Wired item sources feed the index → `wire.test.ts` "wired item sources feed the index"
- Input queue from fakes → `wire.test.ts` "Input queue from fakes"
- Tea config path reaches the forge services → `compose.test.ts` "Tea config path reaches the forge services"
- No DSN binds the no-op tracer → `compose.test.ts` "No DSN binds the no-op tracer"
- DSN binds the Sentry adapters → `compose.test.ts` "DSN binds the Sentry adapters"
- Durable docs service uses the app store → `compose.test.ts` "Durable docs service uses the app store"
- Model pools service uses the app store and limits → `compose.test.ts` "Model pools service uses the app store and limits"

## Contract deviations

- Task 8 (internal): `ProjectView` gains `loaded(): Promise<{ id: string; name: string }>`; hooks cannot top-level `await`, so the project layout awaits it to turn `error(404)` into the route error.
- Task 9 (internal): `devFixtureAdapters()` and the remotes share handles through `fixtureHandles()` in `dev-fixture/server/handles.ts` (the plan only named `devFixtureAdapters`); `fixture.remote.ts` is still emitted into the production bundle (`if (dev)` is not folded away for the remote registration), so each command answers 404 outside dev, as specified. Superseded by Task 10 (D11): the fixture is selected at build time through `#dev-extensions` / `#dev-adapters`; `devOnly()` is gone and the binary contains no fixture code.
- Final review (internal): `watchItem(ref)` → `watchItems(refs)` (one `query.live` stream per stack, `stackVersions` in `item.service.ts` replaces `itemVersions`; the host's `useStackVersions` hands each layer its version, so the internal `useDialogItem` takes a second argument `latest: () => string | null | undefined`); every layer held its own stream before, so a deep stack or two tabs used up HTTP/1.1's per-host connections. The stack is watched in chunks of 32 refs (`chunkRefs`), one stream per chunk, so every dialog of a deeper stack still gets its banner (an earlier cap at the top 32 violated "without limit"). `editFixture` reconnects `watchItems`.
- Final review (internal): the stack hook stores `dialogsPushed` in the `page.state` of each history entry it pushes (`App.PageState`) instead of counting pushes and popstate length deltas, so `pushed` stays right after leaving the page and coming back; `planClose` is unchanged.

- Task 10 (internal): `#dev-extensions` split into `#dev-extensions` (client-safe `dialogKinds`) and `#dev-adapters` (server-only `adapters()` and the `fixture.remote.ts` import), because kit's server-only import guard rejects a layout-imported module that reaches `server/` code.
