## 1. Adapter run-time public origin

Blocked by: none

- [x] 1.1 Add handler tests in `packages/adapter-bun/test/handler.test.ts` for `set_origin`: rewrite onto the set origin, precedence over `ORIGIN`, `paths.origin` stays in effect, invalid values throw and leave the origin unchanged, upstream `https` derivation without a set origin
- [x] 1.2 Implement `set_origin` in `packages/adapter-bun/src/handler.js` and pass it as `setOrigin` from `src/entry.js`; add `setOrigin` to `EntryContext` in `index.d.ts`
- [x] 1.3 Move `src/handler.js` from `UNCHANGED_SHA256` to the changed set in `test/upstream-data.ts` (pristine hash kept in `UPSTREAM_ORIGINAL`); update the README entry contract, differences table and diff listing

## 2. Daemon sets the loopback origin

Blocked by: 1

- [x] 2.1 Add daemon tests in `tests/web/daemon/daemon.test.ts`: fresh start calls `setOrigin('http://127.0.0.1:<bound>')` once, before the URL is printed; the second-launch path does not call it
- [x] 2.2 Add `setOrigin` to `DaemonDeps`, call it in `serveFresh` where `bound` is set, and wire the adapter's `setOrigin` in `apps/web/src/main.ts`
- [x] 2.3 Add an executable test in `tests/web/executable.test.ts`: an authenticated same-origin `POST` form submission without `LIVESPEC_ORIGIN` is not refused with 403
- [x] 2.4 Run `bun run check` and reproduce issue #77 on the built binary (expect no 403)
