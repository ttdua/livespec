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
mod scrub;
mod session;
mod session_meta;
mod sessions;
mod sink;
mod steering;
mod telemetry;
#[cfg(test)]
mod test_scripts;
mod translator;
mod transport;
mod turn;
mod turn_trace;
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

    // Held until `main` returns, after the runtime: dropping it drains
    // the queued telemetry.
    let _telemetry = start_telemetry();
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;
    let served = runtime.block_on(async {
        let stdin = BufReader::new(tokio::io::stdin());
        let stdout = BufWriter::new(tokio::io::stdout());
        let mut adapter = Adapter::new(discovery::resolve_pi(|k| std::env::var(k).ok()));
        transport::run(stdin, stdout, &mut adapter).await
    });
    drop(runtime);
    served
}

/// Telemetry from `PI_ACP_SENTRY_*`; an invalid value turns it off with
/// one stderr line and the adapter keeps serving.
fn start_telemetry() -> Option<telemetry::Guard> {
    match telemetry::parse(|k| std::env::var(k).ok()) {
        Ok(settings) => settings.map(telemetry::init),
        Err(e) => {
            eprintln!("pi-acp: telemetry disabled: {e}");
            None
        }
    }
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

Telemetry (set by the spawning daemon; off without a DSN):
  PI_ACP_SENTRY_DSN, PI_ACP_SENTRY_ENVIRONMENT, PI_ACP_SENTRY_RELEASE,
  PI_ACP_SENTRY_TRACES_SAMPLE_RATE (0..1), PI_ACP_SENTRY_LOGS (true|false).
  They are removed from the environment of the pi processes.

Test-only: PI_ACP_TEST_PANIC_ON_PROMPT=1 makes a prompt of exactly
`__panic__` panic inside the turn (telemetry tests); never set it otherwise.
",
        env!("CARGO_PKG_VERSION")
    )
}
