# livespec

See [crates/pi-acp/README.md](crates/pi-acp/README.md) for `pi-acp`, an ACP adapter for pi.

## Requirements

On macOS and Linux, read-only agent roles (`shaping`, `scout`, `reviewer`, `verifier`) need [`nono`](https://github.com/nolabs-ai/nono) 0.84.x (`brew install nono`); see [the session-pool README](packages/session-pool/README.md#read-only-sandbox).

## Development

Install the dependencies with `bun install`, then `brew install go-task lefthook` and `task setup` to install the git hooks. Run `task` to list the commands; see [AGENTS.md](AGENTS.md) for the gate.

## License

Source-available under the [PolyForm Strict License 1.0.0](LICENSE.md): personal and other noncommercial use only, no distribution, no changes or derived works.
