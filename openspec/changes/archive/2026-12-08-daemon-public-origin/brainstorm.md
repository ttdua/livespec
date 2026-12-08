## Design Summary

Issue #77: in the compiled `livespec` binary every `POST` (remote `command`, remote `form`, form actions) is rejected with 403 by SvelteKit's CSRF check. Only `GET` requests work.

Reproduced on `apps/web/build/server --no-open --port 4391` with a valid token cookie:

- `POST /` with `Origin: http://127.0.0.1:4391` → `403 Cross-site POST form submissions are forbidden`.
- Same request with `LIVESPEC_ORIGIN=http://127.0.0.1:4392` (port 4392) → `405`; the CSRF check passes.

Root cause: the forked adapter's handler (`packages/adapter-bun/src/handler.js`, `get_origin`) assumes TLS terminates upstream and rewrites every request URL to `https://<host>` when no `ORIGIN` or `PROTOCOL_HEADER` is configured. SvelteKit then compares the browser's `Origin` (`http://127.0.0.1:<port>`) with `https://127.0.0.1:<port>` and refuses the request. The daemon guard only admits `Origin: http://127.0.0.1:<port>`, so no `Origin` value passes both checks. The entry cannot fix this from outside: `ORIGIN` is read from the environment when the handler module loads, before the port is bound, and any URL rewrite by the guard is overwritten by the handler.

Specified behaviour involved:

- `app-daemon` / "Host and Origin checks", scenario "Same-origin request passes": a request with a valid cookie, `Host: 127.0.0.1:<port>` and `Origin: http://127.0.0.1:<port>` is served by the application. Today this holds for `GET` only; for `POST` it is broken. This change restores it and adds an explicit `POST` scenario.
- `adapter-bun-fork` / "Application-owned entry": the entry receives `handler` and `routes`. This change **alters** that requirement: the entry also receives a way to set the public origin of the handler at run time.
- `adapter-bun-fork` / "Documented divergence from upstream": `src/handler.js` moves from unchanged to changed, so the README and the upstream hashes change with it.

Goal: once the daemon has bound its port, the SvelteKit handler sees the public origin `http://127.0.0.1:<bound port>`, so `event.url` is correct and same-origin `POST` requests are served.

Non-goals: TLS, reverse-proxy support, changing the guard rules, adding remote functions to the app.

Anti-goal: weakening CSRF protection (for example disabling SvelteKit's check or trusting every origin).

## Alternatives Considered

### Alternative A: Entry sets the public origin at run time
- **Approach**: the adapter's `EntryContext` gains a function that sets the handler's public origin; the daemon calls it with `http://127.0.0.1:<bound port>` right after the listener is bound, before any request is served.
- **Pros**: fixes `event.url` as well as CSRF; no env read outside `@livespec/config`; both CSRF layers (guard and SvelteKit) stay on.
- **Cons**: changes the fork's entry contract and its divergence from upstream (one more file differs).
- **Why not chosen**: chosen.

### Alternative B: `kit.csrf.trustedOrigins`
- **Approach**: trust `http://127.0.0.1:*` in SvelteKit's CSRF config and rely on the guard alone.
- **Pros**: no adapter change.
- **Cons**: `event.url` stays `https://…` (wrong absolute redirects, wrong protocol for any URL the app builds); leaves one CSRF layer effectively disabled.
- **Why not chosen**: hides the symptom and keeps the wrong origin inside the app.

### Alternative C: Set `ORIGIN` in the environment before loading the handler
- **Approach**: the entry writes `LIVESPEC_ORIGIN` into the process environment before the handler module is imported.
- **Pros**: no adapter change.
- **Cons**: the port is only known after binding, which happens after the handler is imported; writes env outside `@livespec/config`.
- **Why not chosen**: not feasible with the current start-up order, and breaks the config boundary.

## Agreed Approach

Alternative A, approved by the user in chat. The daemon is the only component that knows the bound port, so it tells the handler its public origin once the port is bound.

## Key Decisions

- The run-time origin set by the entry takes precedence over the `ORIGIN` environment variable (the application owns start-up), but not over the SvelteKit `paths.origin` setting, which upstream already treats as authoritative. (My call: the entry knows the real listener; `paths.origin` is an explicit build-time decision.)
- The daemon sets the origin only on the fresh-start path, after the port is bound and before the URL is printed or the browser is opened.
- The setter validates its input the same way `ORIGIN` is validated (an `http://` or `https://` URL, reduced to its origin).
- Size: a small change, two capabilities touched (`adapter-bun-fork`, `app-daemon`).

## Open Questions

None.
