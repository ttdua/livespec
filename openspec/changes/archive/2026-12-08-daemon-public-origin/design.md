## Context

`packages/adapter-bun/src/handler.js` computes `public_origin` once at module load from the SvelteKit `paths.origin` setting or the `ORIGIN` environment variable. Otherwise `get_origin` builds the origin per request, defaulting the scheme to `https`. `normalize_request` rewrites every request onto that origin before `server.respond`. The daemon (`apps/web/src/lib/server/daemon/daemon.ts`) learns its port only after `Bun.serve` binds it, long after the handler module loaded. Its guard already admits only `Host: 127.0.0.1:<port>` and `Origin: http://127.0.0.1:<port>`.

## Goals / Non-Goals

**Goals:**
- SvelteKit sees `http://127.0.0.1:<bound port>` as its origin in the binary, so same-origin `POST` passes its CSRF check and `event.url` is correct.
- Keep the fork's upstream behaviour when no entry sets an origin.

**Non-Goals:**
- TLS or reverse-proxy deployments.
- Changes to the guard rules or to SvelteKit's CSRF config.

## Decisions

1. **`setOrigin` on `EntryContext` (public contract of the fork).** `src/handler.js` exports `set_origin(value)`; `src/entry.js` passes it to the entry as `setOrigin`. *Why:* the entry already owns the listener, so it is the only party that knows the real origin. Rejected: `kit.csrf.trustedOrigins` (keeps a wrong `event.url`), and writing `ORIGIN` into the environment (the port is unknown at module load, and env access belongs to `@livespec/config`).
2. **Precedence: `paths.origin` > `setOrigin` > `ORIGIN` env > per-request derivation.** `paths.origin` is an explicit build-time setting that upstream already treats as authoritative. When it is set, `setOrigin` still validates its argument, then is ignored with the same kind of warning upstream prints for `ORIGIN` (the warning is diagnostic, not part of the contract). The entry overrides `ORIGIN` because it knows the real listener.
3. **Validation like `ORIGIN`.** `setOrigin` accepts only an `http:` or `https:` URL and stores its `.origin`. Any other value throws a `TypeError` naming the value. *Why:* an invalid origin would make every request fail later and less visibly.
4. **Daemon wiring.** `DaemonDeps` gains `setOrigin: (origin: string) => void`, and `main.ts` passes the adapter's function. `serveFresh` calls it in the same synchronous step that sets `bound = server.port`. Before that step the guard answers 403 to every request because `bound` is 0, so no request reaches SvelteKit with the wrong origin. The second-launch path (`reportRunning`) serves nothing and does not call it.
5. **Fork bookkeeping.** `src/handler.js` leaves `UNCHANGED_SHA256` and moves to the changed set in `UPSTREAM_ORIGINAL` with its pristine hash; the README lists `src/handler.js` and `src/entry.js` with the reason.

## Risks / Trade-offs

- [Larger upstream divergence] → One small, documented hunk in `handler.js`; README rebase steps already cover conflicts in changed files.
- [A request between bind and `setOrigin`] → Impossible to reach SvelteKit: the guard compares against `bound`, which is set in the same step.
- [Origin changes on a later rebind] → The daemon binds once per process; `setOrigin` may be called again and the last value wins.
