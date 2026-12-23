# livespec

See [crates/pi-acp/README.md](crates/pi-acp/README.md) for `pi-acp`, an ACP adapter for pi.

## Requirements

On Linux, read-only agent roles (`shaping`, `scout`, `reviewer`, `verifier`) need `bwrap` (package `bubblewrap`) and permission to create user namespaces; see [the session-pool README](packages/session-pool/README.md#linux).

## Development

Install the dependencies with `bun install`, then `brew install go-task lefthook` and `task setup` to install the git hooks. Run `task` to list the commands; see [AGENTS.md](AGENTS.md) for the gate.

## License

Source-available under the [PolyForm Strict License 1.0.0](LICENSE.md): personal and other noncommercial use only, no distribution, no changes or derived works.
