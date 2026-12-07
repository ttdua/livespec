## Design Summary

Change `app-config` (issue ttdua/livespec#71, decision D29) introduces one typed bootstrap configuration for the workbench. The issue already settles the scope, the out-of-scope items and the acceptance criteria. This brainstorm only resolves the open question it lists (the TOML library) and how the change fits the merged `app-daemon` code.

- A new workspace package owns the `AppConfig` value. Its sections are `server` (port, open), `storage` (database path, busy timeout), `telemetry` (dsn, environment, release, traces sample rate, logs on/off) and `log` (level). The value is parsed once at start and frozen.
- The sources, highest first, are argv > env (`LIVESPEC_*`) > `<data dir>/config.toml` > defaults. The data dir is resolved first, from `LIVESPEC_DATA_DIR` or the OS default as the `app-daemon` spec already defines, because the file lives inside it.
- Validation uses Valibot. An invalid value fails the start with its source and field path, e.g. `config.toml: telemetry.traces_sample_rate must be 0..1`.
- A config file store backs the future settings page. It reads the file and writes it after validation. A write is atomic (temp file + rename), leaves the file at mode `0600`, and keeps unknown keys and comments.
- `app-daemon` stops reading `argv`/`env` itself: `main.ts` passes the raw process inputs to the config loader, and the daemon receives an `AppConfig`.
- No hot reload. A saved file applies after a restart.

Existing requirements touched (`openspec/specs/app-daemon/spec.md`):
- **Command-line arguments**: `--port` and `--no-open` keep their meaning and the exit status 2 on bad input. Parsing and validation move to `app-config`, and **any** invalid configuration value (argv, env or file) now exits with status 2. This is an explicit change to that requirement (MODIFIED); before, only argv errors were specified.
- **Application data directory**: behaviour unchanged. The resolution moves into the config package and becomes the `dataDir` of `AppConfig`.
- **Browser launch**: behaviour unchanged. The `LIVESPEC_BROWSER` override is read by the config package instead of `browser.ts`.

## Alternatives Considered

### Alternative A: `Bun.TOML.parse` plus a small in-house writer
- **Approach**: read with Bun's built-in parser, and write by serialising the merged object with a hand-written TOML emitter.
- **Pros**: no new dependency; parsing is already in the runtime.
- **Cons**: comments are lost on every save; the in-house emitter must handle escaping, nested tables, arrays and dates correctly and preserve unknown keys; it adds bug surface to code that writes a secret-bearing file.
- **Why not chosen**: the issue asks to preserve comments where the library allows, and a writer is exactly the part that is easy to get subtly wrong.

### Alternative B: `smol-toml` (parse + stringify)
- **Approach**: a small, spec-correct TOML parser/serialiser; write by parse → merge → stringify.
- **Pros**: zero dependencies; correct escaping; unknown keys survive the merge.
- **Cons**: comments and formatting are lost on every save.
- **Why not chosen**: it fails the comment-preservation goal that a round-tripping library meets at the same cost.

### Alternative C: `@decimalturn/toml-patch` (chosen)
- **Approach**: one library both parses the file and patches it, keeping comments, whitespace and unknown keys.
- **Pros**: MIT, zero dependencies; one parser for both read and write, so the loader and the store see the same document; comments and the user's layout survive a save.
- **Cons**: one new runtime dependency (pinned exactly, per repo convention).

## Agreed Approach

Alternative C. The config package parses `config.toml` and patches it with `@decimalturn/toml-patch`, validates the merged value with Valibot, and writes atomically with mode `0600`. The user approved this choice and the two proposals below.

## Key Decisions

- **TOML library**: `@decimalturn/toml-patch`, for both reading and writing (the user approved it).
- **`AppConfig` carries `dataDir` and `server.browser`**: the issue's repo invariant says no module outside the config package reads `process.env`/`Bun.env`. The daemon today reads `LIVESPEC_DATA_DIR`, `XDG_DATA_HOME` and `LIVESPEC_BROWSER` directly, so these values join `AppConfig`: `dataDir` (resolved, not settable from the file) and `server.browser` (env only). The user approved this.
- **Exit status 2 for every invalid configuration**, whatever its source, with a message `<source>: <field path> <reason>`. This extends the existing argv rule (approved by the user).
- **Only the composition entry reads process inputs**: `main.ts` hands `argv`, `env`, platform and home to the loader. adapter-bun's `envPrefix` guard is the one allowed exception in the invariant test, as the issue states.
- **The domain does not depend on the config package**: it only provides `AppConfig`, the loader and the file store to the composition root (`composition-root` #72) and the settings page (`ui-settings-library` #64).

## Open Questions

None. Defaults per field, env variable names and the package layout are technical calls recorded in `design.md`.
