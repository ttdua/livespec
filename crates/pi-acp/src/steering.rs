//! `_session/steering`: request parsing and the per-session steering
//! gate that serializes steers against the end of a turn (design D1,
//! D3, D4, D6, D9).

use agent_client_protocol::v1::schema::{
    ContentBlock, ContentChunk, Error as AcpError, SessionUpdate, TextContent,
};
use serde_json::{Value, json};
use tokio::sync::Mutex;

use crate::rpc::codes;
use crate::runtime::{PiRuntime, RuntimeError};
use crate::sink::SessionSink;
use crate::turn::{is_handled, prompt_text};

/// A validated `_session/steering` request.
#[derive(Debug, PartialEq, Eq)]
pub struct SteerRequest {
    pub session_id: String,
    pub message: String,
}

/// How a steer ended.
#[derive(Debug)]
pub enum SteerOutcome {
    /// No turn is running (or pi is gone): the client must send a prompt.
    NotRunning,
    /// pi queued the steer; it takes it at its next step.
    Queued,
    /// An input handler in pi consumed the steer.
    Handled,
    /// pi refused the `steer` command.
    Refused(RuntimeError),
}

fn invalid(field: &str, why: &str) -> AcpError {
    AcpError::new(
        codes::INVALID_PARAMS,
        format!("invalid params: `{field}` {why}"),
    )
}

/// Validate the params of `_session/steering` (D6).
///
/// # Errors
/// `-32602` naming the offending field.
pub fn parse_steer_request(params: Value) -> Result<SteerRequest, AcpError> {
    let session_id = params
        .get("sessionId")
        .and_then(Value::as_str)
        .ok_or_else(|| invalid("sessionId", "must be a string"))?
        .to_owned();
    let blocks: Vec<ContentBlock> = match params.get("prompt") {
        Some(prompt @ Value::Array(_)) => serde_json::from_value(prompt.clone())
            .map_err(|e| invalid("prompt", &format!("has an invalid content block: {e}")))?,
        _ => return Err(invalid("prompt", "must be an array of content blocks")),
    };
    if !blocks.iter().any(|b| matches!(b, ContentBlock::Text(_))) {
        return Err(invalid("prompt", "must contain a text block"));
    }
    let idle = params
        .pointer("/_meta/steering/idleBehavior")
        .filter(|v| !v.is_null());
    if let Some(idle) = idle
        && idle.as_str() != Some("promptRequired")
    {
        return Err(invalid(
            "_meta.steering.idleBehavior",
            "only `promptRequired` is supported",
        ));
    }
    Ok(SteerRequest {
        session_id,
        message: prompt_text(&blocks),
    })
}

#[derive(Debug, Default)]
struct GateState {
    open: bool,
    /// Steers pi queued and has not yet taken.
    outstanding: usize,
    /// A `steer` timed out: pi may still queue it later.
    uncertain: bool,
    /// Token of the current turn; see [`SteeringGate::open`].
    turn: u64,
}

impl GateState {
    /// Record a failed `steer`. A timeout leaves the queue state unknown.
    fn note_failed_steer(&mut self, error: &RuntimeError) {
        if matches!(error, RuntimeError::Timeout { .. }) {
            self.uncertain = true;
        }
    }

    /// Close the gate; returns whether pi's queue must be cleared.
    fn close(&mut self) -> bool {
        self.open = false;
        let needs_clear = self.outstanding > 0 || self.uncertain;
        self.outstanding = 0;
        self.uncertain = false;
        needs_clear
    }
}

/// Per-session gate: steers are sent only while a turn runs, and the
/// turn closes it before it answers.
#[derive(Debug, Default)]
pub struct SteeringGate {
    inner: Mutex<GateState>,
}

impl SteeringGate {
    /// A turn starts: open the gate with no outstanding steer and return
    /// the turn's token.
    pub async fn open(&self) -> u64 {
        let mut state = self.inner.lock().await;
        state.open = true;
        state.outstanding = 0;
        state.uncertain = false;
        state.turn += 1;
        state.turn
    }

    /// Send one `steer` to pi while the gate is open. The lock is held
    /// across the call, so a turn cannot close the gate in between.
    pub async fn steer(
        &self,
        runtime: &PiRuntime,
        sink: &SessionSink,
        message: &str,
    ) -> SteerOutcome {
        let mut state = self.inner.lock().await;
        if !state.open {
            return SteerOutcome::NotRunning;
        }
        match runtime.call("steer", json!({"message": message})).await {
            Ok(accepted) if is_handled(&accepted) => {
                // Sent under the lock: the turn cannot answer in between.
                sink.send(&SessionUpdate::UserMessageChunk(ContentChunk::new(
                    ContentBlock::Text(TextContent::new(message)),
                )));
                SteerOutcome::Handled
            }
            Ok(_) => {
                state.outstanding += 1;
                SteerOutcome::Queued
            }
            Err(RuntimeError::Closed { .. }) => SteerOutcome::NotRunning,
            Err(e) => {
                state.note_failed_steer(&e);
                SteerOutcome::Refused(e)
            }
        }
    }

    /// pi took one queued steer. Returns `false` when none was pending.
    pub async fn take_one(&self) -> bool {
        let mut state = self.inner.lock().await;
        if state.outstanding == 0 {
            return false;
        }
        state.outstanding -= 1;
        true
    }

    /// The turn of `token` ends: close the gate, then clear the steers pi
    /// did not take. A stale token or a closed gate is a no-op.
    pub async fn finish(
        &self,
        token: u64,
        runtime: &PiRuntime,
        sink: &SessionSink,
        pi_exited: bool,
    ) {
        let needs_clear = {
            let mut state = self.inner.lock().await;
            if state.turn != token || !state.open {
                return;
            }
            state.close()
        };
        if needs_clear && !pi_exited && !sink.is_closed() {
            clear_queue(runtime).await;
        }
    }
}

/// Empty pi's queues; follow-ups (never queued by pi-acp) go back.
async fn clear_queue(runtime: &PiRuntime) {
    let cleared = match runtime.call("clear_queue", Value::Null).await {
        Ok(cleared) => cleared,
        Err(e) => {
            eprintln!("pi-acp: cannot clear pi's steering queue: {e}");
            return;
        }
    };
    let follow_ups = cleared
        .get("followUp")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str);
    for message in follow_ups {
        if let Err(e) = runtime.call("follow_up", json!({"message": message})).await {
            eprintln!("pi-acp: cannot restore a follow-up: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::launch::SpawnSpec;
    use std::time::Duration;

    fn parse(params: Value) -> Result<SteerRequest, AcpError> {
        parse_steer_request(params)
    }

    fn code(result: Result<SteerRequest, AcpError>) -> (i32, String) {
        let e = result.expect_err("must be rejected");
        (i32::from(e.code), e.message)
    }

    fn text(t: &str) -> Value {
        json!({"type": "text", "text": t})
    }

    #[test]
    fn valid_request_joins_text_blocks() {
        let request = parse(json!({
            "sessionId": "s",
            "prompt": [text("a"), {"type": "resource_link", "uri": "file:///x", "name": "x"}, text("b")],
        }))
        .unwrap();
        assert_eq!(
            request,
            SteerRequest {
                session_id: "s".into(),
                message: "a\nb".into()
            }
        );
    }

    #[test]
    fn null_meta_null_steering_and_opt_in_are_accepted() {
        for meta in [
            json!(null),
            json!({"steering": null}),
            json!({"steering": {"idleBehavior": "promptRequired"}}),
            json!({"steering": {}}),
        ] {
            let params = json!({"sessionId": "s", "prompt": [text("x")], "_meta": meta});
            assert!(parse(params).is_ok(), "{meta}");
        }
    }

    #[test]
    fn invalid_params_are_rejected_naming_the_field() {
        let cases = [
            (json!({"prompt": [text("x")]}), "sessionId"),
            (json!({"sessionId": 3, "prompt": [text("x")]}), "sessionId"),
            (json!({"sessionId": "s"}), "prompt"),
            (json!({"sessionId": "s", "prompt": "x"}), "prompt"),
            (json!({"sessionId": "s", "prompt": []}), "prompt"),
            (
                json!({"sessionId": "s", "prompt": [{"type": "resource_link", "uri": "file:///x", "name": "x"}]}),
                "prompt",
            ),
            (json!({"sessionId": "s", "prompt": [{"nope": 1}]}), "prompt"),
            (
                json!({"sessionId": "s", "prompt": [text("x")], "_meta": {"steering": {"idleBehavior": "startNewTurn"}}}),
                "idleBehavior",
            ),
        ];
        for (params, field) in cases {
            let (code, message) = code(parse(params.clone()));
            assert_eq!(code, -32602, "{params}");
            assert!(message.contains(field), "{message} should name {field}");
        }
    }

    /// A pi whose stdout is closed but whose stdin still accepts writes.
    async fn exited_runtime() -> PiRuntime {
        let dir = std::env::temp_dir().join(format!("pi-acp-gate-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("closed-stdout.sh");
        std::fs::write(&script, "#!/bin/sh\nexec >&-\nexec sleep 30\n").unwrap();
        std::fs::set_permissions(&script, std::os::unix::fs::PermissionsExt::from_mode(0o755))
            .unwrap();
        let spec = SpawnSpec {
            program: script,
            cwd: std::env::temp_dir(),
            session_id: "S".into(),
            meta: crate::session_meta::SessionMeta::default(),
            mcp: Vec::new(),
            bridge_path: None,
        };
        let (runtime, _events) = PiRuntime::spawn(&spec).unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        while !runtime.is_exited() {
            assert!(std::time::Instant::now() < deadline, "stdout never closed");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        runtime
    }

    fn sink() -> SessionSink {
        let (tx, _rx) = tokio::sync::mpsc::unbounded_channel();
        SessionSink::new("s".into(), tx, false)
    }

    #[tokio::test]
    async fn steer_is_not_running_while_the_gate_is_closed() {
        let runtime = exited_runtime().await;
        let gate = SteeringGate::default();
        let outcome = gate.steer(&runtime, &sink(), "x").await;
        assert!(matches!(outcome, SteerOutcome::NotRunning), "{outcome:?}");
        runtime.reap().await;
    }

    #[tokio::test]
    async fn steer_to_a_gone_pi_in_an_open_gate_is_not_running() {
        let runtime = exited_runtime().await;
        let gate = SteeringGate::default();
        gate.open().await;
        let outcome = gate.steer(&runtime, &sink(), "x").await;
        assert!(matches!(outcome, SteerOutcome::NotRunning), "{outcome:?}");
        assert!(!gate.take_one().await, "nothing counted");
        runtime.reap().await;
    }

    #[tokio::test]
    async fn open_resets_outstanding_and_take_one_stops_at_zero() {
        let gate = SteeringGate::default();
        gate.open().await;
        gate.inner.lock().await.outstanding = 2;
        assert!(gate.take_one().await);
        assert!(gate.take_one().await);
        assert!(!gate.take_one().await);
        gate.inner.lock().await.outstanding = 3;
        gate.open().await;
        assert_eq!(gate.inner.lock().await.outstanding, 0);
    }

    #[test]
    fn a_timed_out_steer_makes_finish_clear_the_queue() {
        let mut state = GateState::default();
        state.note_failed_steer(&RuntimeError::Timeout {
            command: "steer".into(),
        });
        assert!(state.uncertain);
        assert!(state.close(), "cleanup despite outstanding == 0");
        assert!(!state.uncertain && !state.open);
    }

    #[test]
    fn other_failures_and_empty_queues_need_no_cleanup() {
        let mut state = GateState::default();
        state.note_failed_steer(&RuntimeError::Closed {
            command: "steer".into(),
            detail: "gone".into(),
        });
        assert!(!state.uncertain);
        assert!(!state.close());
        state.outstanding = 1;
        assert!(state.close());
        assert_eq!(state.outstanding, 0);
    }

    #[tokio::test]
    async fn open_resets_uncertain() {
        let gate = SteeringGate::default();
        gate.open().await;
        gate.inner.lock().await.uncertain = true;
        gate.open().await;
        assert!(!gate.inner.lock().await.uncertain);
    }

    #[tokio::test]
    async fn finish_with_a_stale_token_is_a_no_op() {
        let runtime = exited_runtime().await;
        let gate = SteeringGate::default();
        let old = gate.open().await;
        let current = gate.open().await;
        assert_ne!(old, current);
        gate.finish(old, &runtime, &sink(), true).await;
        assert!(gate.inner.lock().await.open, "stale finish left it open");
        gate.finish(current, &runtime, &sink(), true).await;
        assert!(!gate.inner.lock().await.open);
        // A second finish with the same token changes nothing.
        gate.finish(current, &runtime, &sink(), true).await;
        runtime.reap().await;
    }
}
