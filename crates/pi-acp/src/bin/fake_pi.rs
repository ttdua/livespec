//! `fake-pi` — test-only pi runtime stub. Never shipped.
//!
//! Black-box tests point `PI_ACP_PI_BIN` at this executable. It is
//! configured by env vars (log paths may contain `{pid}`):
//!
//! - `FAKE_PI_VERSION` (default `1.8.0`): `--version` prints `pi <value>`.
//! - `FAKE_PI_ARGS_LOG` / `FAKE_PI_ENV_LOG` / `FAKE_PI_CWD_LOG`: argv (JSON
//!   array), environment (JSON object) and cwd, one line each.
//! - `FAKE_PI_STDIN_LOG`: every stdin line, appended verbatim.
//! - `FAKE_PI_FIXTURE`: JSONL fixture, line forms:
//!   - `{"on": cmd, "data": {...}}` / `{"on": cmd, "error": "..."}`: scripted
//!     response queue per command; Nth call gets Nth entry, the last repeats.
//!     `"delay_ms": N` holds that response back for N milliseconds.
//!   - `{"__on_start__": [event...]}`: written after the first command is
//!     answered.
//!   - `{"__turn__": [event|marker...]}`: one turn block, replayed in order
//!     each time the trigger command arrives.
//!   - markers: `{"__exit_gate__": true}`, `{"__wait_for__": "<command>"}`.
//! - `FAKE_PI_EVENT_TRIGGER` (default `prompt`): command that replays a turn.
//! - `FAKE_PI_EXIT_GATE` (path): at an exit-gate marker, if the file exists it
//!   is deleted and the stub exits with `FAKE_PI_EXIT_CODE` (default 1).
//! - `FAKE_PI_EXIT_CODE`: exit code at the gate and on stdin EOF (default 0
//!   on EOF).
//! - `FAKE_PI_SERVERS_FILE_LOG`: at startup, one JSON line
//!   `{"path", "exists", "mode"}` for the file named by
//!   `PI_ACP_MCP_SERVERS_FILE` (`mode` is octal text such as `"600"`);
//!   `null` when the variable is unset.
//! - `FAKE_PI_FAIL_START_GATE` (path): at startup, after the argv/env/cwd
//!   logs, if the file exists it is deleted and the stub exits 1 before
//!   reading stdin. One-shot across processes, so a respawn fails once.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{Value, json};

/// One scripted response entry.
struct Scripted {
    data: Option<Value>,
    error: Option<String>,
    delay: Duration,
}

/// Parsed fixture.
#[derive(Default)]
struct Fixture {
    responses: HashMap<String, Vec<Scripted>>,
    calls: HashMap<String, usize>,
    on_start: Vec<Vec<Value>>,
    turns: Vec<Vec<Value>>,
    next_turn: usize,
}

impl Fixture {
    fn parse(content: &str) -> Self {
        let mut fixture = Self::default();
        for value in content
            .lines()
            .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        {
            if let Some(on) = value.get("on").and_then(Value::as_str) {
                fixture
                    .responses
                    .entry(on.to_owned())
                    .or_default()
                    .push(Scripted {
                        data: value.get("data").cloned(),
                        error: value
                            .get("error")
                            .and_then(Value::as_str)
                            .map(str::to_owned),
                        delay: Duration::from_millis(
                            value.get("delay_ms").and_then(Value::as_u64).unwrap_or(0),
                        ),
                    });
            } else if let Some(events) = value.get("__on_start__").and_then(Value::as_array) {
                fixture.on_start.push(events.clone());
            } else if let Some(events) = value.get("__turn__").and_then(Value::as_array) {
                fixture.turns.push(events.clone());
            }
        }
        fixture
    }

    /// Scripted response for `command`: the Nth call gets the Nth entry,
    /// the last entry repeats. `None` when the command is not scripted.
    fn respond(&mut self, command: &str, id: Option<&Value>) -> Option<(Value, Duration)> {
        let queue = self.responses.get(command)?;
        let calls = self.calls.entry(command.to_owned()).or_default();
        let entry = &queue[(*calls).min(queue.len() - 1)];
        *calls += 1;
        let mut response = json!({
            "type": "response",
            "command": command,
            "success": entry.error.is_none(),
        });
        if let Some(id) = id {
            response["id"] = id.clone();
        }
        if let Some(data) = &entry.data {
            response["data"] = data.clone();
        }
        if let Some(error) = &entry.error {
            response["error"] = json!(error);
        }
        Some((response, entry.delay))
    }

    fn take_turn(&mut self) -> Vec<Value> {
        let turn = self.turns.get(self.next_turn).cloned().unwrap_or_default();
        self.next_turn += 1;
        turn
    }
}

struct Config {
    trigger: String,
    exit_gate: Option<PathBuf>,
    exit_code: Option<i32>,
}

/// Why the stub loop ended.
#[derive(Debug, PartialEq, Eq)]
enum Flow {
    Eof,
    Exit(i32),
}

struct Stub<R: BufRead, W: Write> {
    input: R,
    out: W,
    stdin_log: Option<File>,
    fixture: Fixture,
    config: Config,
    started: bool,
}

impl<R: BufRead, W: Write> Stub<R, W> {
    /// Read, log and answer one stdin line. `None` on EOF.
    fn next_command(&mut self) -> Option<(String, String)> {
        let mut line = String::new();
        match self.input.read_line(&mut line) {
            Ok(0) | Err(_) => return None,
            Ok(_) => {}
        }
        let line = line.trim_end_matches(['\n', '\r']).to_owned();
        if let Some(log) = self.stdin_log.as_mut() {
            let _ = writeln!(log, "{line}");
        }
        let parsed: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
        let command = parsed
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        let id = parsed.get("id").filter(|v| !v.is_null());
        if let Some((response, delay)) = self.fixture.respond(&command, id) {
            std::thread::sleep(delay);
            self.emit(&response);
        }
        Some((command, line))
    }

    fn emit(&mut self, value: &Value) {
        let _ = writeln!(self.out, "{value}");
        let _ = self.out.flush();
    }

    fn run(&mut self) -> Flow {
        while let Some((command, _)) = self.next_command() {
            if !self.started {
                self.started = true;
                for events in std::mem::take(&mut self.fixture.on_start) {
                    for event in events {
                        self.emit(&event);
                    }
                }
            }
            if command == self.config.trigger {
                let turn = self.fixture.take_turn();
                if let Some(code) = self.replay(turn) {
                    return Flow::Exit(code);
                }
            }
        }
        self.config.exit_code.map_or(Flow::Eof, Flow::Exit)
    }

    /// Replay one turn block; `Some(code)` when an exit gate fired.
    fn replay(&mut self, turn: Vec<Value>) -> Option<i32> {
        for item in turn {
            if item.get("__exit_gate__").is_some() {
                if let Some(code) = self.consume_exit_gate() {
                    return Some(code);
                }
            } else if let Some(wanted) = item.get("__wait_for__").and_then(Value::as_str) {
                // Commands read meanwhile are logged and answered.
                while let Some((command, _)) = self.next_command() {
                    if command == wanted {
                        break;
                    }
                }
            } else {
                self.emit(&item);
            }
        }
        None
    }

    fn consume_exit_gate(&self) -> Option<i32> {
        let gate = self.config.exit_gate.as_ref()?;
        std::fs::remove_file(gate).ok()?;
        Some(self.config.exit_code.unwrap_or(1))
    }
}

/// Consume the one-shot start gate; `true` when the stub must fail now.
fn consume_start_gate(gate: Option<&Path>) -> bool {
    gate.is_some_and(|gate| std::fs::remove_file(gate).is_ok())
}

fn log_path(var: &str, pid: &str) -> Option<PathBuf> {
    std::env::var_os(var)
        .filter(|v| !v.is_empty())
        .map(|v| PathBuf::from(v.to_string_lossy().replace("{pid}", pid)))
}

fn write_log(var: &str, pid: &str, line: &str) {
    if let Some(path) = log_path(var, pid)
        && let Ok(mut file) = File::create(path)
    {
        let _ = writeln!(file, "{line}");
    }
}

/// State of the PiG server file at startup, for the test harness.
fn servers_file_report() -> Value {
    use std::os::unix::fs::PermissionsExt;
    let Some(path) = std::env::var_os("PI_ACP_MCP_SERVERS_FILE") else {
        return Value::Null;
    };
    let meta = std::fs::metadata(&path).ok();
    json!({
        "path": path.to_string_lossy(),
        "exists": meta.is_some(),
        "mode": meta.map(|m| format!("{:o}", m.permissions().mode() & 0o777)),
    })
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("--version") {
        let version = std::env::var("FAKE_PI_VERSION").unwrap_or_else(|_| "1.8.0".to_owned());
        println!("pi {version}");
        return;
    }

    let pid = std::process::id().to_string();
    write_log(
        "FAKE_PI_ARGS_LOG",
        &pid,
        &serde_json::to_string(&args).unwrap_or_default(),
    );
    let cwd = std::env::current_dir().map(|p| p.display().to_string());
    write_log("FAKE_PI_CWD_LOG", &pid, &cwd.unwrap_or_default());
    let env: std::collections::BTreeMap<String, String> = std::env::vars().collect();
    write_log(
        "FAKE_PI_ENV_LOG",
        &pid,
        &serde_json::to_string(&env).unwrap_or_default(),
    );

    write_log(
        "FAKE_PI_SERVERS_FILE_LOG",
        &pid,
        &servers_file_report().to_string(),
    );

    let start_gate = std::env::var_os("FAKE_PI_FAIL_START_GATE").map(PathBuf::from);
    if consume_start_gate(start_gate.as_deref()) {
        std::process::exit(1);
    }

    let stdin_log = log_path("FAKE_PI_STDIN_LOG", &pid).and_then(|path| File::create(path).ok());
    let fixture = std::env::var_os("FAKE_PI_FIXTURE")
        .and_then(|p| std::fs::read_to_string(p).ok())
        .map(|content| Fixture::parse(&content))
        .unwrap_or_default();
    let config = Config {
        trigger: std::env::var("FAKE_PI_EVENT_TRIGGER")
            .ok()
            .filter(|t| !t.trim().is_empty())
            .unwrap_or_else(|| "prompt".to_owned()),
        exit_gate: std::env::var_os("FAKE_PI_EXIT_GATE").map(PathBuf::from),
        exit_code: std::env::var("FAKE_PI_EXIT_CODE")
            .ok()
            .and_then(|c| c.trim().parse().ok()),
    };

    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    let mut stub = Stub {
        input: stdin.lock(),
        out: stdout.lock(),
        stdin_log,
        fixture,
        config,
        started: false,
    };
    match stub.run() {
        Flow::Exit(code) => std::process::exit(code),
        Flow::Eof => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn stub(fixture: &str, input: &str, config: Config) -> Stub<Cursor<Vec<u8>>, Vec<u8>> {
        Stub {
            input: Cursor::new(input.as_bytes().to_vec()),
            out: Vec::new(),
            stdin_log: None,
            fixture: Fixture::parse(fixture),
            config,
            started: false,
        }
    }

    fn config() -> Config {
        Config {
            trigger: "prompt".into(),
            exit_gate: None,
            exit_code: None,
        }
    }

    fn lines(stub: &Stub<Cursor<Vec<u8>>, Vec<u8>>) -> Vec<Value> {
        String::from_utf8_lossy(&stub.out)
            .lines()
            .filter_map(|l| serde_json::from_str(l).ok())
            .collect()
    }

    #[test]
    fn scripted_queue_advances_then_repeats_last() {
        let fixture = r#"{"on":"get_state","data":{"n":1}}
{"on":"get_state","data":{"n":2}}"#;
        let input = (1..=3)
            .map(|i| format!("{{\"type\":\"get_state\",\"id\":{i}}}\n"))
            .collect::<String>();
        let mut s = stub(fixture, &input, config());
        assert_eq!(s.run(), Flow::Eof);
        let out = lines(&s);
        let ns: Vec<_> = out.iter().map(|v| v["data"]["n"].clone()).collect();
        assert_eq!(ns, [json!(1), json!(2), json!(2)]);
        assert_eq!(out[2]["id"], json!(3), "request id is echoed");
    }

    #[test]
    fn turn_blocks_replay_in_order() {
        let fixture = r#"{"__turn__":[{"e":"a1"},{"e":"a2"}]}
{"__turn__":[{"e":"b1"}]}"#;
        let input = "{\"type\":\"prompt\"}\n{\"type\":\"prompt\"}\n{\"type\":\"prompt\"}\n";
        let mut s = stub(fixture, input, config());
        s.run();
        let events: Vec<_> = lines(&s).iter().map(|v| v["e"].clone()).collect();
        assert_eq!(events, [json!("a1"), json!("a2"), json!("b1")]);
    }

    #[test]
    fn wait_for_pauses_until_command() {
        let fixture = r#"{"on":"get_state","data":{}}
{"__turn__":[{"e":"before"},{"__wait_for__":"abort"},{"e":"after"}]}"#;
        let input =
            "{\"type\":\"prompt\"}\n{\"type\":\"get_state\",\"id\":1}\n{\"type\":\"abort\"}\n";
        let mut s = stub(fixture, input, config());
        s.run();
        let out = lines(&s);
        assert_eq!(out[0]["e"], json!("before"));
        assert_eq!(
            out[1]["command"],
            json!("get_state"),
            "answered while paused"
        );
        assert_eq!(out[2]["e"], json!("after"));
    }

    #[test]
    fn start_gate_fails_exactly_once() {
        let gate = std::env::temp_dir().join(format!("fake-pi-start-{}", std::process::id()));
        assert!(!consume_start_gate(None), "no gate configured");
        assert!(!consume_start_gate(Some(&gate)), "gate file absent");
        std::fs::write(&gate, "").unwrap();
        assert!(consume_start_gate(Some(&gate)), "armed gate fails");
        assert!(!gate.exists(), "gate file consumed");
        assert!(!consume_start_gate(Some(&gate)), "next start succeeds");
    }

    #[test]
    fn exit_gate_consumes_file_once() {
        let gate = std::env::temp_dir().join(format!("fake-pi-gate-{}", std::process::id()));
        std::fs::write(&gate, "").unwrap();
        let fixture = r#"{"__turn__":[{"e":"x"},{"__exit_gate__":true},{"e":"y"}]}
{"__turn__":[{"__exit_gate__":true},{"e":"z"}]}"#;
        let cfg = || Config {
            trigger: "prompt".into(),
            exit_gate: Some(gate.clone()),
            exit_code: Some(7),
        };
        let input = "{\"type\":\"prompt\"}\n{\"type\":\"prompt\"}\n";
        let mut first = stub(fixture, input, cfg());
        assert_eq!(first.run(), Flow::Exit(7));
        assert!(!gate.exists(), "gate file consumed");
        assert_eq!(lines(&first).len(), 1, "stops before `y`");

        // Gate gone: the marker is skipped and the stream continues.
        let mut second = stub(
            fixture,
            "{\"type\":\"prompt\"}\n{\"type\":\"prompt\"}\n",
            cfg(),
        );
        assert_eq!(second.run(), Flow::Exit(7), "EOF exit code applies");
        let events: Vec<_> = lines(&second).iter().map(|v| v["e"].clone()).collect();
        assert_eq!(events, [json!("x"), json!("y"), json!("z")]);
    }
}
