//! One `pi --mode rpc` child process and its JSONL RPC channel.
//!
//! Commands go to pi's stdin; pi's stdout carries responses and events.
//! Every [`PiRuntime::call`] gets a fresh id, and the read loop routes
//! each `{"type":"response"}` frame back to its caller by id, so several
//! calls may be outstanding at once and none depends on a turn. Every
//! other frame (agent events and `extension_ui_request`) is forwarded
//! to the events channel returned by [`PiRuntime::spawn`].
//!
//! [`PiRuntime`] is a cheap handle (an `Arc` inside). Writes are
//! serialized on an async mutex. The child is killed when the last
//! handle drops (`kill_on_drop`); [`PiRuntime::reap`] terminates it
//! deterministically.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use agent_client_protocol::v1::schema::Error as AcpError;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{Mutex as AsyncMutex, mpsc, oneshot};
use tokio::time::timeout;

use crate::launch::SpawnSpec;
use crate::rpc::codes;
use crate::runtime_kind::Runtime;

/// Upper bound for one pi RPC command (write plus response) sent before
/// the process answered anything.
pub const START_TIMEOUT: Duration = Duration::from_secs(60);
/// Test-only: start timeout in milliseconds, read once. Absent, empty, zero
/// or non-numeric values keep [`START_TIMEOUT`].
pub const TEST_START_TIMEOUT_ENV: &str = "PI_ACP_TEST_START_TIMEOUT_MS";
/// Upper bound for one pi RPC command (write plus response).
pub const RPC_TIMEOUT: Duration = Duration::from_secs(10);
/// Test-only: RPC timeout in milliseconds, read once. Absent, empty, zero
/// or non-numeric values keep [`RPC_TIMEOUT`].
pub const TEST_RPC_TIMEOUT_ENV: &str = "PI_ACP_TEST_RPC_TIMEOUT_MS";

/// The RPC timeout in force: [`RPC_TIMEOUT`] unless the test-only
/// [`TEST_RPC_TIMEOUT_ENV`] overrides it.
fn rpc_timeout() -> Duration {
    static TIMEOUT: OnceLock<Duration> = OnceLock::new();
    *TIMEOUT.get_or_init(|| env_timeout(TEST_RPC_TIMEOUT_ENV, RPC_TIMEOUT))
}

/// The start timeout in force: [`START_TIMEOUT`] unless the test-only
/// [`TEST_START_TIMEOUT_ENV`] overrides it.
fn start_timeout() -> Duration {
    static TIMEOUT: OnceLock<Duration> = OnceLock::new();
    *TIMEOUT.get_or_init(|| env_timeout(TEST_START_TIMEOUT_ENV, START_TIMEOUT))
}

fn env_timeout(name: &str, default: Duration) -> Duration {
    timeout_from(std::env::var(name).ok().as_deref(), default)
}

fn timeout_from(value: Option<&str>, default: Duration) -> Duration {
    value
        .and_then(|v| v.trim().parse::<u64>().ok())
        .filter(|ms| *ms > 0)
        .map_or(default, Duration::from_millis)
}

/// How long `reap` waits for pi to exit after stdin closes.
const REAP_GRACE: Duration = Duration::from_secs(2);

type Waiter = oneshot::Sender<Value>;

/// The responses of one pi process: who awaits them, and whether any came.
#[derive(Default)]
struct PendingCalls {
    /// Callers awaiting a response, by id. `None` once pi's stdout closed:
    /// no response can arrive, so new calls fail at once.
    waiters: Mutex<Option<HashMap<String, Waiter>>>,
    answered: AtomicBool,
}

type Pending = Arc<PendingCalls>;

impl PendingCalls {
    fn open() -> Pending {
        Arc::new(PendingCalls {
            waiters: Mutex::new(Some(HashMap::new())),
            ..PendingCalls::default()
        })
    }

    /// The limit of a command starting now: the start timeout until pi's
    /// first response, the RPC timeout afterwards.
    fn command_limit(&self) -> Duration {
        if self.answered.load(Ordering::SeqCst) {
            rpc_timeout()
        } else {
            start_timeout()
        }
    }

    /// Register a waiter; `false` when stdout is already closed.
    fn register(&self, id: String, waiter: Waiter) -> bool {
        match lock(&self.waiters).as_mut() {
            Some(map) => {
                map.insert(id, waiter);
                true
            }
            None => false,
        }
    }

    fn take(&self, id: &str) -> Option<Waiter> {
        lock(&self.waiters).as_mut()?.remove(id)
    }

    /// Drop every waiter (their callers see `Closed`) and refuse new ones.
    fn close(&self) {
        lock(&self.waiters).take();
    }
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum RuntimeError {
    #[error("failed to spawn {runtime}: {detail}")]
    Spawn { runtime: Runtime, detail: String },
    #[error("the {runtime} process closed while `{command}` was in flight: {detail}")]
    Closed {
        runtime: Runtime,
        command: String,
        detail: String,
    },
    #[error("timed out waiting for {runtime} to answer `{command}`")]
    Timeout { runtime: Runtime, command: String },
    #[error("{runtime} rejected `{command}`: {message}")]
    CommandFailed {
        runtime: Runtime,
        command: String,
        message: String,
    },
}

impl From<RuntimeError> for AcpError {
    fn from(err: RuntimeError) -> Self {
        AcpError::new(codes::RUNTIME_FAILURE, err.to_string())
    }
}

/// One live pi process, shared by handle.
#[derive(Clone)]
pub struct PiRuntime {
    inner: Arc<RuntimeInner>,
}

struct RuntimeInner {
    /// For error wording only.
    kind: Runtime,
    /// Taken by `reap`, so a second call is a no-op.
    child: Mutex<Option<Child>>,
    /// `None` once `reap` closed it.
    stdin: AsyncMutex<Option<ChildStdin>>,
    pending: Pending,
    next_id: AtomicU64,
    /// Set when pi's stdout closes (pi exited).
    exited: Arc<AtomicBool>,
}

impl PiRuntime {
    /// Spawn pi from `spec` and return the handle plus its events channel.
    ///
    /// # Errors
    /// [`RuntimeError::Spawn`] when the process cannot start.
    pub fn spawn(
        spec: &SpawnSpec,
    ) -> Result<(PiRuntime, mpsc::UnboundedReceiver<Value>), RuntimeError> {
        let mut command = Command::new(&spec.program);
        command
            .args(spec.argv())
            .current_dir(&spec.cwd)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            // pi's own diagnostics pass through to the adapter's stderr.
            .stderr(std::process::Stdio::inherit())
            .kill_on_drop(true);
        let env = spec.env_overrides();
        for key in &env.remove {
            command.env_remove(key);
        }
        command.envs(env.set.iter().map(|(k, v)| (k, v)));

        let mut child = command.spawn().map_err(|e| RuntimeError::Spawn {
            runtime: spec.runtime,
            detail: format!("{}: {e}", spec.program.display()),
        })?;
        let stdin = child.stdin.take().ok_or_else(|| RuntimeError::Spawn {
            runtime: spec.runtime,
            detail: "stdin pipe missing".into(),
        })?;
        let stdout = child.stdout.take().ok_or_else(|| RuntimeError::Spawn {
            runtime: spec.runtime,
            detail: "stdout pipe missing".into(),
        })?;

        let pending = PendingCalls::open();
        let exited = Arc::new(AtomicBool::new(false));
        let (events_tx, events_rx) = mpsc::unbounded_channel();
        tokio::spawn(read_loop(
            stdout,
            Arc::clone(&pending),
            events_tx,
            Arc::clone(&exited),
        ));
        let runtime = PiRuntime {
            inner: Arc::new(RuntimeInner {
                kind: spec.runtime,
                child: Mutex::new(Some(child)),
                stdin: AsyncMutex::new(Some(stdin)),
                pending,
                next_id: AtomicU64::new(0),
                exited,
            }),
        };
        Ok((runtime, events_rx))
    }

    /// Whether pi's stdout has closed (the process exited or is exiting).
    pub fn is_exited(&self) -> bool {
        self.inner.exited.load(Ordering::SeqCst)
    }

    /// Send `command` (with `fields` merged in) and await its response.
    /// Returns the response's `data` (`Null` when absent).
    ///
    /// # Errors
    /// `Closed` when pi went away, `CommandFailed` when pi answered `success: false`,
    /// `Timeout` after the limit fixed when the call starts: [`START_TIMEOUT`] while pi has
    /// answered nothing, [`RPC_TIMEOUT`] afterwards (unless a test overrides them).
    pub async fn call(&self, command: &str, fields: Value) -> Result<Value, RuntimeError> {
        self.call_within(self.inner.pending.command_limit(), command, fields)
            .await
    }

    /// [`PiRuntime::call`] with its own time limit.
    ///
    /// # Errors
    /// As [`PiRuntime::call`], with `Timeout` after `limit`.
    pub async fn call_within(
        &self,
        limit: Duration,
        command: &str,
        fields: Value,
    ) -> Result<Value, RuntimeError> {
        let id = self.next_id();
        let (tx, rx) = oneshot::channel();
        if !self.inner.pending.register(id.clone(), tx) {
            return Err(RuntimeError::Closed {
                runtime: self.inner.kind,
                command: command.to_owned(),
                detail: "stdout closed".into(),
            });
        }
        let outcome = timeout(limit, async {
            self.write(&command_frame(&id, command, fields), command)
                .await?;
            rx.await.map_err(|_| RuntimeError::Closed {
                runtime: self.inner.kind,
                command: command.to_owned(),
                detail: "stdout closed".into(),
            })
        })
        .await;
        // Drop the waiter on every failure path; a no-op on success.
        self.inner.pending.take(&id);
        let response = outcome.map_err(|_| RuntimeError::Timeout {
            runtime: self.inner.kind,
            command: command.to_owned(),
        })??;
        response_data(self.inner.kind, command, response)
    }

    /// Send `command` without awaiting a response.
    ///
    /// # Errors
    /// `Closed` when the write fails, `Timeout` after the RPC timeout ([`RPC_TIMEOUT`] unless a test overrides it).
    pub async fn notify(&self, command: &str, fields: Value) -> Result<(), RuntimeError> {
        self.send(&command_frame(&self.next_id(), command, fields))
            .await
    }

    /// Write `frame` verbatim (for example an `extension_ui_response`,
    /// which carries pi's own id).
    ///
    /// # Errors
    /// `Closed` when the write fails, `Timeout` after the RPC timeout ([`RPC_TIMEOUT`] unless a test overrides it).
    pub async fn send(&self, frame: &Value) -> Result<(), RuntimeError> {
        let command = frame.get("type").and_then(Value::as_str).unwrap_or("frame");
        timeout(rpc_timeout(), self.write(frame, command))
            .await
            .map_err(|_| RuntimeError::Timeout {
                runtime: self.inner.kind,
                command: command.to_owned(),
            })?
    }

    /// Terminate pi: close stdin, wait up to 2 s, then kill and wait.
    /// Idempotent.
    pub async fn reap(&self) {
        // Closing stdin asks pi to exit. A writer stuck past the RPC
        // timeout cannot block the kill below.
        if let Ok(mut stdin) = timeout(rpc_timeout(), self.inner.stdin.lock()).await {
            stdin.take();
        }
        let Some(mut child) = lock(&self.inner.child).take() else {
            return;
        };
        if timeout(REAP_GRACE, child.wait()).await.is_err() {
            let _ = child.kill().await;
            let _ = child.wait().await;
        }
    }

    fn next_id(&self) -> String {
        self.inner
            .next_id
            .fetch_add(1, Ordering::Relaxed)
            .to_string()
    }

    async fn write(&self, frame: &Value, command: &str) -> Result<(), RuntimeError> {
        let closed = |detail: String| RuntimeError::Closed {
            runtime: self.inner.kind,
            command: command.to_owned(),
            detail,
        };
        let mut line = frame.to_string();
        line.push('\n');
        let mut guard = self.inner.stdin.lock().await;
        let stdin = guard
            .as_mut()
            .ok_or_else(|| closed("stdin already closed".into()))?;
        stdin
            .write_all(line.as_bytes())
            .await
            .map_err(|e| closed(e.to_string()))?;
        stdin.flush().await.map_err(|e| closed(e.to_string()))
    }
}

/// Lock a std mutex; poisoning only follows a panic elsewhere, and the
/// guarded maps stay consistent, so the data is used as is.
fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn command_frame(id: &str, command: &str, fields: Value) -> Value {
    let mut frame = json!({"id": id, "type": command});
    if let (Some(target), Value::Object(extra)) = (frame.as_object_mut(), fields) {
        target.extend(extra);
    }
    frame
}

fn response_data(runtime: Runtime, command: &str, response: Value) -> Result<Value, RuntimeError> {
    if response.get("success").and_then(Value::as_bool) == Some(false) {
        return Err(RuntimeError::CommandFailed {
            runtime,
            command: command.to_owned(),
            message: response
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("unknown error")
                .to_owned(),
        });
    }
    Ok(response.get("data").cloned().unwrap_or(Value::Null))
}

/// Route pi's stdout until it closes, then mark the runtime exited.
async fn read_loop<R: AsyncRead + Unpin>(
    stdout: R,
    pending: Pending,
    events: mpsc::UnboundedSender<Value>,
    exited: Arc<AtomicBool>,
) {
    route_frames(stdout, &pending, &events).await;
    exited.store(true, Ordering::SeqCst);
    pending.close();
}

async fn route_frames<R: AsyncRead + Unpin>(
    stdout: R,
    pending: &Pending,
    events: &mpsc::UnboundedSender<Value>,
) {
    let mut reader = BufReader::new(stdout);
    let mut line = String::new();
    loop {
        line.clear();
        match reader.read_line(&mut line).await {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        let text = line.trim_end_matches(['\r', '\n']);
        if text.is_empty() {
            continue;
        }
        let Ok(frame) = serde_json::from_str::<Value>(text) else {
            eprintln!("pi-acp: ignoring non-JSON pi output: {text:?}");
            continue;
        };
        if frame.get("type").and_then(Value::as_str) == Some("response") {
            pending.answered.store(true, Ordering::SeqCst);
            let waiter = frame
                .get("id")
                .and_then(response_id_key)
                .and_then(|key| pending.take(&key));
            if let Some(waiter) = waiter {
                let _ = waiter.send(frame);
            }
            // A response nobody awaits (timed out or `notify`) is dropped.
            continue;
        }
        // Events, including `extension_ui_request`, belong to the session.
        // A dropped receiver must not stop response routing.
        let _ = events.send(frame);
    }
}

/// Normalize a response `id` (number or string) into a correlation key.
fn response_id_key(id: &Value) -> Option<String> {
    match id {
        Value::Number(n) => Some(n.to_string()),
        Value::String(s) => Some(s.clone()),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timeouts_fall_back_to_the_default() {
        for value in [None, Some(""), Some("0"), Some("abc")] {
            assert_eq!(timeout_from(value, RPC_TIMEOUT), RPC_TIMEOUT, "{value:?}");
        }
        assert_eq!(
            timeout_from(Some("200"), RPC_TIMEOUT),
            Duration::from_millis(200)
        );
    }

    #[tokio::test]
    async fn only_a_response_ends_the_start_limit() {
        let pending = PendingCalls::open();
        let (events_tx, _events_rx) = mpsc::unbounded_channel();
        let before = concat!(
            "{\"type\":\"extension_ui_request\",\"id\":\"ui-1\",\"method\":\"select\"}\n",
            "{\"type\":\"message_update\"}\n",
            "not json\n",
        );
        route_frames(before.as_bytes(), &pending, &events_tx).await;
        assert_eq!(pending.command_limit(), Duration::from_secs(60));

        let answer = "{\"type\":\"response\",\"id\":\"0\",\"success\":false}\n";
        route_frames(answer.as_bytes(), &pending, &events_tx).await;
        assert_eq!(pending.command_limit(), Duration::from_secs(10));
    }

    #[test]
    fn command_frames_carry_id_type_and_fields() {
        let frame = command_frame("7", "set_model", json!({"provider": "a", "modelId": "x"}));
        assert_eq!(
            frame,
            json!({"id": "7", "type": "set_model", "provider": "a", "modelId": "x"})
        );
        assert_eq!(
            command_frame("1", "get_state", Value::Null),
            json!({"id": "1", "type": "get_state"})
        );
    }

    #[test]
    fn response_id_keys_accept_numbers_and_strings() {
        assert_eq!(response_id_key(&json!(42)).as_deref(), Some("42"));
        assert_eq!(response_id_key(&json!("r-9")).as_deref(), Some("r-9"));
        assert_eq!(response_id_key(&json!(null)), None);
    }

    #[test]
    fn failed_response_maps_to_command_failed() {
        let err = response_data(
            Runtime::Pi,
            "set_model",
            json!({"type": "response", "success": false, "error": "Model not found"}),
        )
        .unwrap_err();
        assert_eq!(
            err,
            RuntimeError::CommandFailed {
                runtime: Runtime::Pi,
                command: "set_model".into(),
                message: "Model not found".into()
            }
        );
        assert_eq!(i32::from(AcpError::from(err).code), -32005);
        assert_eq!(
            response_data(Runtime::Pi, "x", json!({"success": true})).unwrap(),
            Value::Null
        );
    }

    #[tokio::test]
    async fn read_loop_routes_responses_and_forwards_everything_else() {
        let pending = PendingCalls::open();
        let (tx_a, rx_a) = oneshot::channel();
        let (tx_b, rx_b) = oneshot::channel();
        assert!(pending.register("1".into(), tx_a));
        assert!(pending.register("2".into(), tx_b));
        let input = concat!(
            "{\"type\":\"response\",\"id\":\"2\",\"success\":true}\n",
            "{\"type\":\"extension_ui_request\",\"id\":\"ui-1\",\"method\":\"select\"}\n",
            "not json\n",
            "\r\n",
            "{\"type\":\"response\",\"id\":\"99\",\"success\":true}\n",
            "{\"type\":\"message_update\"}\r\n",
            "{\"type\":\"response\",\"id\":1,\"success\":true}\n",
        );
        let (events_tx, mut events_rx) = mpsc::unbounded_channel();
        let exited = Arc::new(AtomicBool::new(false));
        read_loop(
            input.as_bytes(),
            Arc::clone(&pending),
            events_tx,
            Arc::clone(&exited),
        )
        .await;

        assert_eq!(
            rx_b.await.unwrap()["id"],
            json!("2"),
            "out of order is fine"
        );
        assert_eq!(rx_a.await.unwrap()["id"], json!(1), "numeric id matches");
        let mut events = Vec::new();
        while let Ok(e) = events_rx.try_recv() {
            events.push(e["type"].clone());
        }
        assert_eq!(
            events,
            [json!("extension_ui_request"), json!("message_update")]
        );
        assert!(exited.load(Ordering::SeqCst));
    }

    #[test]
    fn spawn_errors_name_the_runtime() {
        let missing = std::path::PathBuf::from("/nonexistent/pi-acp-test/bin");
        for (runtime, name) in [(Runtime::Pi, "pi"), (Runtime::Pig, "pig")] {
            let spec = SpawnSpec {
                runtime,
                program: missing.clone(),
                cwd: std::env::temp_dir(),
                session_id: "S".into(),
                meta: crate::session_meta::SessionMeta::default(),
                mcp: Vec::new(),
                bridge: None,
            };
            let err = PiRuntime::spawn(&spec).err().unwrap().to_string();
            assert!(
                err.starts_with(&format!("failed to spawn {name}: ")),
                "{err}"
            );
        }
    }

    #[tokio::test]
    async fn call_after_stdout_closed_fails_fast() {
        // pi alive with stdout closed: stdin writes still succeed, so only
        // the pending map can tell the caller nobody will answer.
        let spec = SpawnSpec {
            runtime: Runtime::Pi,
            program: crate::test_scripts::path("closed-stdout.sh"),
            cwd: std::env::temp_dir(),
            session_id: "S".into(),
            meta: crate::session_meta::SessionMeta::default(),
            mcp: Vec::new(),
            bridge: None,
        };
        let (runtime, _events) = PiRuntime::spawn(&spec).unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        while !runtime.is_exited() {
            assert!(std::time::Instant::now() < deadline, "stdout never closed");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        let started = std::time::Instant::now();
        let err = runtime.call("get_state", Value::Null).await.unwrap_err();
        assert!(matches!(err, RuntimeError::Closed { .. }), "{err:?}");
        assert!(started.elapsed() < Duration::from_secs(1));
        runtime.reap().await;
    }

    #[tokio::test]
    async fn read_loop_end_releases_pending_callers() {
        let pending = PendingCalls::open();
        let (tx, rx) = oneshot::channel();
        assert!(pending.register("5".into(), tx));
        let (events_tx, _rx) = mpsc::unbounded_channel();
        read_loop(
            b"".as_slice(),
            Arc::clone(&pending),
            events_tx,
            Arc::default(),
        )
        .await;
        assert!(rx.await.is_err(), "sender dropped → Closed");
        let (late, _late_rx) = oneshot::channel();
        assert!(!pending.register("6".into(), late), "closed map refuses");
    }
}
