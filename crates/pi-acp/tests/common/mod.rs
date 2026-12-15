//! Shared black-box test harness: drives the real `pi-acp` binary at its
//! stdio boundary and scripts the fake-pi stub via env vars (PRD Testing
//! Decisions). No network, no real pi.

// Each test binary links this module but uses a different subset.
#![allow(dead_code)]

pub mod ingest;

use std::io::{Read, Write};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

pub const ADAPTER_BIN: &str = env!("CARGO_BIN_EXE_pi-acp");
pub const FAKE_PI_BIN: &str = env!("CARGO_BIN_EXE_fake-pi");
pub const FRAME_TIMEOUT: Duration = Duration::from_secs(10);

/// Drives one adapter process: frames in on stdin, raw lines out from
/// stdout (with `\n` kept so framing is assertable), stderr captured
/// for failure diagnostics.
pub struct AdapterProcess {
    pub child: Child,
    stdin: Option<std::process::ChildStdin>,
    lines: mpsc::Receiver<String>,
    stderr: Arc<Mutex<Vec<u8>>>,
}

impl AdapterProcess {
    /// Spawn with a scrubbed environment: only `extra` vars are set and
    /// PATH points nowhere, so discovery can only see `PI_ACP_PI_BIN`.
    pub fn spawn(extra: &[(&str, &str)]) -> Self {
        Self::spawn_with_args(&[], extra)
    }

    /// As [`spawn`](Self::spawn), with command-line `args` (e.g. `--runtime pig`).
    pub fn spawn_with_args(args: &[&str], extra: &[(&str, &str)]) -> Self {
        let mut child = Command::new(ADAPTER_BIN)
            .args(args)
            .env_clear()
            .env("PATH", "/nonexistent-pi-acp-test")
            // Test-only knob: skip /opt/homebrew and /usr/local probing.
            .env("PI_ACP_TEST_NO_SYSTEM_DIRS", "1")
            .envs(extra.iter().map(|(k, v)| (*k, *v)))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("spawn pi-acp");

        let stdin = child.stdin.take().expect("adapter stdin");
        let stdout = child.stdout.take().expect("adapter stdout");
        let stderr = child.stderr.take().expect("adapter stderr");

        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let mut stdout = stdout;
            let mut buf = Vec::new();
            loop {
                buf.clear();
                // Read a full line including its terminator so tests can
                // assert on exact framing.
                let mut byte = [0u8; 1];
                loop {
                    match stdout.read(&mut byte) {
                        Ok(0) => return,
                        Ok(_) if byte[0] == b'\n' => {
                            buf.push(b'\n');
                            let _ = tx.send(String::from_utf8_lossy(&buf).into_owned());
                            break;
                        }
                        Ok(_) => buf.push(byte[0]),
                        Err(_) => return,
                    }
                }
            }
        });

        let stderr_shared = Arc::new(Mutex::new(Vec::new()));
        let stderr_sink = Arc::clone(&stderr_shared);
        std::thread::spawn(move || {
            let mut stderr = stderr;
            let mut chunk = [0u8; 4096];
            loop {
                match stderr.read(&mut chunk) {
                    Ok(0) | Err(_) => return,
                    Ok(n) => stderr_sink.lock().unwrap().extend_from_slice(&chunk[..n]),
                }
            }
        });

        Self {
            child,
            stdin: Some(stdin),
            lines: rx,
            stderr: stderr_shared,
        }
    }

    /// Send one frame (a JSON value) as a single LF-terminated line.
    pub fn send_json(&mut self, frame: &Value) {
        self.send(&frame.to_string());
    }

    pub fn send(&mut self, line: &str) {
        self.send_raw(line.as_bytes());
        self.send_raw(b"\n");
    }

    pub fn send_raw(&mut self, bytes: &[u8]) {
        self.stdin
            .as_mut()
            .expect("adapter stdin already closed")
            .write_all(bytes)
            .and_then(|_| self.stdin.as_mut().unwrap().flush())
            .expect("write frame to adapter stdin");
    }

    /// Read one output line (raw, terminator included) or panic with the
    /// captured stderr.
    pub fn next_line(&self) -> String {
        match self.lines.recv_timeout(FRAME_TIMEOUT) {
            Ok(line) => line,
            Err(_) => panic!(
                "timed out waiting for adapter frame; stderr so far: {:?}",
                String::from_utf8_lossy(&self.stderr.lock().unwrap())
            ),
        }
    }

    /// Like [`Self::next_frame`] with a caller-chosen deadline (real-model turns).
    pub fn next_frame_within(&self, timeout: Duration) -> Value {
        let line = self.lines.recv_timeout(timeout).unwrap_or_else(|_| {
            panic!(
                "timed out after {timeout:?}; stderr: {:?}",
                self.stderr_text()
            )
        });
        serde_json::from_str(line.trim_end_matches('\n'))
            .unwrap_or_else(|e| panic!("frame is not JSON ({e}): {line:?}"))
    }

    pub fn next_frame(&self) -> Value {
        let line = self.next_line();
        serde_json::from_str(line.trim_end_matches('\n'))
            .unwrap_or_else(|e| panic!("frame is not JSON ({e}): {line:?}"))
    }

    pub fn assert_no_frame_soon(&self) {
        assert!(
            self.lines.recv_timeout(Duration::from_millis(300)).is_err(),
            "expected no frame, got: {:?}",
            self.lines.try_recv()
        );
    }

    pub fn close_stdin(&mut self) {
        // Dropping the pipe handle closes stdin.
        self.stdin = None;
    }

    /// Wait for the child to exit, with a test deadline.
    pub fn wait_exit(&mut self) -> std::process::ExitStatus {
        let child = &mut self.child;
        let (done_tx, done_rx) = mpsc::channel();
        std::thread::scope(|s| {
            s.spawn(move || {
                let _ = done_tx.send(child.wait().expect("wait adapter"));
            });
            done_rx
                .recv_timeout(FRAME_TIMEOUT)
                .expect("adapter did not exit after stdin EOF")
        })
    }

    /// Poll the captured stderr until it contains `needle`, then return
    /// the full text so far (startup diagnostics land before any frame
    /// is answered, so waiting on a first frame first is deterministic).
    pub fn wait_stderr_contains(&self, needle: &str) -> String {
        let deadline = Instant::now() + FRAME_TIMEOUT;
        loop {
            let text = String::from_utf8_lossy(&self.stderr.lock().unwrap()).into_owned();
            if text.contains(needle) {
                return text;
            }
            if Instant::now() >= deadline {
                panic!(
                    "timed out waiting for adapter stderr to contain {needle:?}; stderr: {text:?}"
                );
            }
            std::thread::sleep(Duration::from_millis(25));
        }
    }

    /// Snapshot the captured stderr text so far.
    pub fn stderr_text(&self) -> String {
        String::from_utf8_lossy(&self.stderr.lock().unwrap()).into_owned()
    }
}

impl Drop for AdapterProcess {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Standard `initialize` params used by every test session flow.
pub fn initialize_params() -> Value {
    json!({
        "protocolVersion": 1,
        "clientCapabilities": {"fs": {"readTextFile": true, "writeTextFile": true}},
    })
}

/// Per-test scratch directory (unique per test + run).
pub fn temp_dir(tag: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "pi-acp-{tag}-{}-{}",
        std::process::id(),
        unique_counter()
    ));
    std::fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

fn unique_counter() -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    COUNTER.fetch_add(1, Ordering::Relaxed)
}

/// Env vars pointing the adapter's pi Runtime at the fake-pi stub with
/// per-process (`{pid}`-templated) logs under `dir` and the given fixture.
pub fn fake_pi_env(dir: &std::path::Path, fixture: &std::path::Path) -> Vec<(String, String)> {
    [
        ("PI_ACP_PI_BIN", FAKE_PI_BIN.to_string()),
        (
            "FAKE_PI_STDIN_LOG",
            dir.join("stdin-{pid}.log").display().to_string(),
        ),
        (
            "FAKE_PI_ARGS_LOG",
            dir.join("args-{pid}.log").display().to_string(),
        ),
        (
            "FAKE_PI_CWD_LOG",
            dir.join("cwd-{pid}.log").display().to_string(),
        ),
        ("FAKE_PI_FIXTURE", fixture.display().to_string()),
    ]
    .map(|(k, v)| (k.to_string(), v))
    .to_vec()
}

/// Poll a file until it exists and contains `needle`, or panic.
pub fn wait_for_file_contains(path: &std::path::Path, needle: &str) -> String {
    let deadline = Instant::now() + FRAME_TIMEOUT;
    loop {
        if let Ok(content) = std::fs::read_to_string(path)
            && content.contains(needle)
        {
            return content;
        }
        if Instant::now() >= deadline {
            let content = std::fs::read_to_string(path).unwrap_or_default();
            panic!(
                "timed out waiting for {:?} to contain {needle:?}; content: {content:?}",
                path.display()
            );
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Resolve the single `{pid}`-templated log file in `dir` matching
/// `prefix` + digits + `suffix`, asserting exactly one match exists.
pub fn sole_log_path(dir: &std::path::Path, prefix: &str, suffix: &str) -> std::path::PathBuf {
    let matches: Vec<_> = std::fs::read_dir(dir)
        .expect("read log dir")
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(|n| {
                    n.starts_with(prefix)
                        && n.ends_with(suffix)
                        && n[prefix.len()..n.len() - suffix.len()]
                            .chars()
                            .all(|c| c.is_ascii_digit())
                })
                .unwrap_or(false)
        })
        .collect();
    assert_eq!(
        matches.len(),
        1,
        "expected exactly one {prefix}*{suffix} log in {}: {matches:?}",
        dir.display()
    );
    matches[0].clone()
}

/// Read one `{pid}`-templated log file in `dir` matching `prefix`
/// + `suffix` (e.g. "stdin-"), asserting exactly one match exists.
pub fn sole_log(dir: &std::path::Path, prefix: &str, suffix: &str) -> String {
    std::fs::read_to_string(sole_log_path(dir, prefix, suffix)).expect("read log")
}

/// Borrow owned env pairs for [`AdapterProcess::spawn`].
pub fn env_refs(pairs: &[(String, String)]) -> Vec<(&str, &str)> {
    pairs
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect()
}

/// Spawn the adapter on fake pi (argv/env/cwd/stdin logs under `dir`,
/// `FAKE_PI_ENV_LOG` included) plus `extra` env, and initialize it.
pub fn spawn_initialized(
    dir: &std::path::Path,
    fixture: &str,
    extra: &[(&str, &str)],
) -> AdapterProcess {
    let mut env = fake_pi_env(dir, &fixture_path(fixture));
    env.push((
        "FAKE_PI_ENV_LOG".to_string(),
        dir.join("env-{pid}.log").display().to_string(),
    ));
    let mut all = env_refs(&env);
    all.extend_from_slice(extra);
    let mut p = AdapterProcess::spawn(&all);
    initialize(&mut p);
    p
}

/// As [`spawn_initialized`], running `pi-acp --runtime pig` on the fake
/// (`PI_ACP_PIG_BIN`), with a `servers-file-{pid}.log` report of the PiG
/// server file each spawn saw.
pub fn spawn_pig(dir: &std::path::Path, fixture: &str, extra: &[(&str, &str)]) -> AdapterProcess {
    let mut env = fake_pi_env(dir, &fixture_path(fixture));
    env.retain(|(k, _)| k != "PI_ACP_PI_BIN");
    env.push((
        "FAKE_PI_ENV_LOG".to_string(),
        dir.join("env-{pid}.log").display().to_string(),
    ));
    env.push((
        "FAKE_PI_SERVERS_FILE_LOG".to_string(),
        dir.join("servers-file-{pid}.log").display().to_string(),
    ));
    let mut all = env_refs(&env);
    all.push(("PI_ACP_PIG_BIN", FAKE_PI_BIN));
    all.extend_from_slice(extra);
    let mut p = AdapterProcess::spawn_with_args(&["--runtime", "pig"], &all);
    initialize(&mut p);
    p
}

/// Send one request and return its response frame (asserting the id).
pub fn call(p: &mut AdapterProcess, id: u64, method: &str, params: Value) -> Value {
    p.send_json(&request(id, method, params));
    let frame = p.next_frame();
    assert_eq!(frame["id"], json!(id), "unexpected frame: {frame}");
    frame
}

/// Send `initialize` and assert success.
pub fn initialize(p: &mut AdapterProcess) {
    p.send_json(&request(1, "initialize", initialize_params()));
    let frame = p.next_frame();
    assert!(frame.get("result").is_some(), "initialize failed: {frame}");
}

/// The pid encoded in the single `<prefix><pid><suffix>` log in `dir`.
pub fn sole_log_pid(dir: &std::path::Path, prefix: &str, suffix: &str) -> u32 {
    let path = sole_log_path(dir, prefix, suffix);
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .expect("log file name");
    name[prefix.len()..name.len() - suffix.len()]
        .parse()
        .expect("pid in log name")
}

/// Every `<prefix><pid><suffix>` log in `dir` as `(pid, content)`.
pub fn logs_by_pid(dir: &std::path::Path, prefix: &str, suffix: &str) -> Vec<(u32, String)> {
    let mut out: Vec<(u32, String)> = std::fs::read_dir(dir)
        .expect("read log dir")
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let pid = name
                .strip_prefix(prefix)?
                .strip_suffix(suffix)?
                .parse::<u32>()
                .ok()?;
            Some((pid, std::fs::read_to_string(e.path()).ok()?))
        })
        .collect();
    out.sort_by_key(|(pid, _)| *pid);
    out
}

/// Whether any `<prefix>*` file exists in `dir`.
pub fn has_log(dir: &std::path::Path, prefix: &str) -> bool {
    std::fs::read_dir(dir)
        .expect("read log dir")
        .flatten()
        .any(|e| e.file_name().to_string_lossy().starts_with(prefix))
}

/// Poll `ps` until `pid` no longer exists (or is a zombie), or panic.
pub fn wait_pid_gone(pid: u32) {
    let deadline = Instant::now() + FRAME_TIMEOUT;
    loop {
        let out = Command::new("/bin/ps")
            .args(["-o", "stat=", "-p", &pid.to_string()])
            .output()
            .expect("run ps");
        let stat = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if stat.is_empty() || stat.starts_with('Z') {
            return;
        }
        if Instant::now() >= deadline {
            panic!("pid {pid} still running (stat {stat:?})");
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Parse a log line holding one JSON value.
pub fn json_line(content: &str) -> Value {
    serde_json::from_str(content.trim()).unwrap_or_else(|e| panic!("bad JSON log {content:?}: {e}"))
}

/// Build a JSON-RPC 2.0 request frame.
pub fn request(id: u64, method: &str, params: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params})
}

/// Absolute path of a file under `tests/fixtures/`.
pub fn fixture_path(name: &str) -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("fixtures")
        .join(name)
}

/// Read a JSONL file into values (blank lines skipped).
pub fn read_json_lines(path: &std::path::Path) -> Vec<Value> {
    std::fs::read_to_string(path)
        .unwrap_or_else(|e| panic!("read {}: {e}", path.display()))
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| serde_json::from_str(l).unwrap_or_else(|e| panic!("bad JSON line {l:?}: {e}")))
        .collect()
}

/// Collect `{pid}`-templated stdin logs (`stdin-<pid>.log`) in `dir` as
/// `(pid, lines)`, sorted by pid. Each line is parsed as JSON.
pub fn pid_logs(dir: &std::path::Path) -> Vec<(u32, Value)> {
    let mut out = Vec::new();
    for entry in std::fs::read_dir(dir).expect("read log dir").flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some(pid) = name
            .strip_prefix("stdin-")
            .and_then(|r| r.strip_suffix(".log"))
            .and_then(|p| p.parse::<u32>().ok())
        else {
            continue;
        };
        for line in read_json_lines(&entry.path()) {
            out.push((pid, line));
        }
    }
    out.sort_by_key(|(pid, _)| *pid);
    out
}

/// Spawn the adapter on fake pi and initialize it with `client_capabilities`.
pub fn spawn_with_capabilities(
    dir: &std::path::Path,
    fixture: &str,
    client_capabilities: Value,
) -> AdapterProcess {
    let env = fake_pi_env(dir, &fixture_path(fixture));
    let mut p = AdapterProcess::spawn(&env_refs(&env));
    let frame = call(
        &mut p,
        1,
        "initialize",
        json!({"protocolVersion": 1, "clientCapabilities": client_capabilities}),
    );
    assert!(frame.get("result").is_some(), "initialize failed: {frame}");
    p
}

/// `session/new` in `cwd`; returns the session id.
pub fn open_session(p: &mut AdapterProcess, id: u64, cwd: &std::path::Path) -> String {
    let frame = call(p, id, "session/new", json!({"cwd": cwd, "mcpServers": []}));
    frame["result"]["sessionId"]
        .as_str()
        .unwrap_or_else(|| panic!("session/new failed: {frame}"))
        .to_string()
}

/// The `session/prompt` params for one text block.
pub fn prompt_params(session_id: &str, text: &str) -> Value {
    json!({"sessionId": session_id, "prompt": [{"type": "text", "text": text}]})
}

/// Read frames until the response with `id`; returns the frames before
/// it (in order) and the response.
pub fn frames_until_response(p: &AdapterProcess, id: u64) -> (Vec<Value>, Value) {
    let mut before = Vec::new();
    loop {
        let frame = p.next_frame();
        if frame.get("id") == Some(&json!(id)) && frame.get("method").is_none() {
            return (before, frame);
        }
        before.push(frame);
    }
}

/// Send a prompt and collect its turn: the `session/update` params
/// streamed before the response, and the response.
pub fn run_turn(
    p: &mut AdapterProcess,
    id: u64,
    session_id: &str,
    text: &str,
) -> (Vec<Value>, Value) {
    p.send_json(&request(
        id,
        "session/prompt",
        prompt_params(session_id, text),
    ));
    let (frames, response) = frames_until_response(p, id);
    let updates = frames
        .into_iter()
        .map(|f| {
            assert_eq!(
                f["method"],
                json!("session/update"),
                "unexpected frame: {f}"
            );
            f["params"].clone()
        })
        .collect();
    (updates, response)
}

/// The `sessionUpdate` discriminators of `updates`, in order.
pub fn update_kinds(updates: &[Value]) -> Vec<String> {
    updates
        .iter()
        .map(|u| {
            u["update"]["sessionUpdate"]
                .as_str()
                .unwrap_or_default()
                .to_string()
        })
        .collect()
}

/// Send a JSON-RPC notification.
pub fn notify(p: &mut AdapterProcess, method: &str, params: Value) {
    p.send_json(&json!({"jsonrpc": "2.0", "method": method, "params": params}));
}

/// Every stdin line of the single fake pi in `dir`, parsed as JSON.
pub fn stdin_lines(dir: &std::path::Path) -> Vec<Value> {
    read_json_lines(&sole_log_path(dir, "stdin-", ".log"))
}

/// The stdin command types of the single fake pi in `dir`, in order.
pub fn stdin_types(dir: &std::path::Path) -> Vec<String> {
    stdin_lines(dir)
        .iter()
        .map(|l| l["type"].as_str().unwrap_or_default().to_string())
        .collect()
}
