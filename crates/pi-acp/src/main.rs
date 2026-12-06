//! `pi-acp` — ACP (Agent Client Protocol) stdio adapter for the pi coding agent.

mod acp_surface;
mod agent;
mod config_options;
mod discovery;
mod event_tap;
mod extension_ui;
mod launch;
mod mcp_bridge;
mod rpc;
mod runtime;
mod session;
mod session_meta;
mod sessions;
mod sink;
mod translator;
mod transport;
mod turn;
mod usage;

use agent::Adapter;
use tokio::io::{BufReader, BufWriter};

fn main() -> std::io::Result<()> {
    // Flags are answered before any runtime setup or stdio traffic, so
    // `pi-acp --version` works with no stdin and no environment.
    let mut args = std::env::args().skip(1);
    if let Some(arg) = args.next() {
        match arg.as_str() {
            "--version" | "-V" => {
                println!("pi-acp {}", env!("CARGO_PKG_VERSION"));
                return Ok(());
            }
            "--help" | "-h" => {
                print!("{}", help_text());
                return Ok(());
            }
            other => {
                eprintln!("pi-acp: unrecognized argument: {other}\n");
                eprint!("{}", help_text());
                std::process::exit(2);
            }
        }
    }

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;
    runtime.block_on(async {
        let stdin = BufReader::new(tokio::io::stdin());
        let stdout = BufWriter::new(tokio::io::stdout());
        let mut adapter = Adapter::new(discovery::resolve_pi(|k| std::env::var(k).ok()));
        transport::run(stdin, stdout, &mut adapter).await
    })
}

fn help_text() -> String {
    format!(
        "pi-acp {} — ACP (Agent Client Protocol) adapter for the pi coding agent.

Usage:
  pi-acp            Speak ACP JSON-RPC over stdio (spawn it from any ACP client).
  pi-acp --version  Print the version and exit.
  pi-acp --help     Print this help and exit.

The adapter takes no runtime flags. It locates the `pi` executable via
PI_ACP_PI_BIN, then PI_ACP_PI_CANDIDATES and well-known directories,
and spawns one `pi --mode rpc` process per ACP session.
",
        env!("CARGO_PKG_VERSION")
    )
}
