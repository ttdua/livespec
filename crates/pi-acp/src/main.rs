//! `pi-acp` — ACP (Agent Client Protocol) stdio adapter for the pi coding agent.

mod acp_surface;
mod agent;
mod config_options;
mod discovery;
mod event_tap;
mod extension_ui;
mod launch;
mod mcp_bridge;
mod notice;
mod rpc;
mod runtime;
mod runtime_kind;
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
use runtime_kind::Runtime;
use tokio::io::{BufReader, BufWriter};

/// What the command line asks for.
#[derive(Debug, PartialEq, Eq)]
enum Command {
    Version,
    Help,
    Serve(Runtime),
}

/// Parse argv (without the program name); `Err` means usage error.
fn parse_args(args: &[String]) -> Result<Command, ()> {
    match args {
        [] => Ok(Command::Serve(Runtime::Pi)),
        [flag] if flag == "--version" || flag == "-V" => Ok(Command::Version),
        [flag] if flag == "--help" || flag == "-h" => Ok(Command::Help),
        [flag, value] if flag == "--runtime" => Runtime::parse(value).map(Command::Serve).ok_or(()),
        [joined] => joined
            .strip_prefix("--runtime=")
            .and_then(Runtime::parse)
            .map(Command::Serve)
            .ok_or(()),
        _ => Err(()),
    }
}

fn main() -> std::io::Result<()> {
    // Flags are answered before any runtime setup or stdio traffic, so
    // `pi-acp --version` works with no stdin and no environment.
    let args: Vec<String> = std::env::args().skip(1).collect();
    let runtime_kind = match parse_args(&args) {
        Ok(Command::Version) => {
            println!("pi-acp {}", env!("CARGO_PKG_VERSION"));
            return Ok(());
        }
        Ok(Command::Help) => {
            print!("{}", help_text());
            return Ok(());
        }
        Ok(Command::Serve(runtime)) => runtime,
        Err(()) => {
            eprintln!("pi-acp: unrecognized arguments: {}\n", args.join(" "));
            eprint!("{}", help_text());
            std::process::exit(2);
        }
    };

    // Held until `main` returns, after the runtime: dropping it drains
    // the queued telemetry.
    let _telemetry = start_telemetry();
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;
    let served = runtime.block_on(async {
        let stdin = BufReader::new(tokio::io::stdin());
        let stdout = BufWriter::new(tokio::io::stdout());
        let mut adapter = Adapter::new(
            runtime_kind,
            discovery::resolve(runtime_kind, |k| std::env::var(k).ok()),
        );
        transport::run(stdin, stdout, &mut adapter).await
    });
    drop(runtime);
    served
}

/// Telemetry from `PI_ACP_SENTRY_*`; an invalid value turns it off with
/// one stderr line and the adapter keeps serving.
fn start_telemetry() -> Option<telemetry::Guard> {
    match telemetry::prepare(|k| std::env::var(k).ok(), scrub::Scrubber::new) {
        Ok(started) => started.map(|(settings, scrubber)| telemetry::init(settings, scrubber)),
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
  pi-acp                         Speak ACP JSON-RPC over stdio (runtime pi).
  pi-acp --runtime <pi|pig>      Choose the agent runtime (also --runtime=<pi|pig>).
  pi-acp --version               Print the version and exit.
  pi-acp --help                  Print this help and exit.

The adapter locates the runtime executable and spawns one
`<runtime> --mode rpc` process per ACP session:
  pi   PI_ACP_PI_BIN, then PATH, well-known directories, PI_ACP_PI_CANDIDATES.
  pig  PI_ACP_PIG_BIN, then PATH, well-known directories, PI_ACP_PIG_CANDIDATES.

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

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(args: &[&str]) -> Result<Command, ()> {
        let owned: Vec<String> = args.iter().map(|a| (*a).to_owned()).collect();
        parse_args(&owned)
    }

    #[test]
    fn no_args_serves_pi() {
        assert_eq!(parse(&[]), Ok(Command::Serve(Runtime::Pi)));
    }

    #[test]
    fn runtime_flag_selects_pig_in_both_forms() {
        assert_eq!(
            parse(&["--runtime", "pig"]),
            Ok(Command::Serve(Runtime::Pig))
        );
        assert_eq!(parse(&["--runtime=pig"]), Ok(Command::Serve(Runtime::Pig)));
    }

    #[test]
    fn flags_and_bad_runtime_args() {
        assert_eq!(parse(&["--version"]), Ok(Command::Version));
        assert_eq!(parse(&["--help"]), Ok(Command::Help));
        assert_eq!(parse(&["--runtime"]), Err(()));
        assert_eq!(parse(&["--runtime", "node"]), Err(()));
        assert_eq!(parse(&["--runtime", "pig", "--x"]), Err(()));
    }
}
