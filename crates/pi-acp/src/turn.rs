//! One detached `session/prompt` turn: send `prompt`, stream pi's
//! events as `session/update` until `agent_settled`, then report usage
//! and answer with the stop reason (design D7, D8, D10).

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use agent_client_protocol::v1::schema::{
    ContentBlock, ContentChunk, Error as AcpError, SessionUpdate, StopReason, TextContent,
};
use sentry::protocol::SpanStatus;
use serde_json::{Value, json};

use crate::event_tap::TurnLease;
use crate::extension_ui::{self, UiKind};
use crate::rpc;
use crate::runtime::{PiRuntime, RuntimeError};
use crate::sink::SessionSink;
use crate::steering::SteeringGate;
use crate::translator::Translator;
use crate::turn_trace::TurnTrace;
use crate::usage::{self, TurnUsage};

/// Best-effort limit for the end-of-turn `get_session_stats`.
const STATS_TIMEOUT: Duration = Duration::from_secs(2);

/// Test-only: with this variable set to `1`, a prompt whose text is
/// [`TEST_PANIC_PROMPT`] panics inside the turn (telemetry tests).
pub const TEST_PANIC_ENV: &str = "PI_ACP_TEST_PANIC_ON_PROMPT";
pub const TEST_PANIC_PROMPT: &str = "__panic__";

/// Sent when pi exits mid-turn (design D10); the next prompt respawns it.
pub const CRASH_NOTICE: &str = "⚠️ The pi runtime exited unexpectedly during this turn; ending the turn. The next message restarts pi and resumes this session.";

/// Cross-turn state of one session, shared with its turns.
#[derive(Debug, Default)]
pub struct TurnState {
    /// Set by `session/cancel`; reset when a turn starts.
    pub cancel_requested: AtomicBool,
    /// pi reported, or a turn produced, at least one assistant message.
    pub had_messages: AtomicBool,
    /// Serializes `_session/steering` against the end of a turn.
    pub steering: SteeringGate,
}

pub struct Turn {
    pub request_id: Value,
    pub message: String,
    pub runtime: PiRuntime,
    pub lease: TurnLease,
    pub state: Arc<TurnState>,
    pub cwd: PathBuf,
    pub sink: SessionSink,
    pub trace: TurnTrace,
    /// Token from [`SteeringGate::open`] for this turn.
    pub steer_token: u64,
}

/// How the event stream of a turn ended.
#[derive(Default)]
struct Outcome {
    aborted: bool,
    /// pi's stdout closed before `agent_settled`.
    pi_exited: bool,
    usage: TurnUsage,
    /// At least one assistant `message_end` arrived.
    replied: bool,
}

impl Turn {
    pub async fn run(mut self) {
        let result = self.drive().await;
        let pi_exited = matches!(&result, Ok(ended) if ended.pi_exited);
        // Close the steering gate on every path, before the answer.
        self.state
            .steering
            .finish(self.steer_token, &self.runtime, &self.sink, pi_exited)
            .await;
        let Turn {
            request_id,
            lease,
            sink,
            mut trace,
            ..
        } = self;
        trace.finish(match &result {
            Ok(outcome) => outcome.status,
            Err(_) => SpanStatus::InternalError,
        });
        let result = result.map(|outcome| outcome.response);
        // Free the session before answering, so a prompt sent right after
        // the response is never refused as "turn in flight".
        drop(lease);
        sink.respond(match result {
            Ok(result) => rpc::ok_response(&request_id, result),
            Err(e) => rpc::error_response(request_id, e),
        });
    }

    async fn drive(&mut self) -> Result<Ended, AcpError> {
        self.lease.acquire().await;
        panic_if_test_trigger(&self.message);
        let accepted = self
            .runtime
            .call("prompt", json!({"message": self.message}))
            .await;
        let outcome = match accepted {
            Ok(accepted) if is_handled(&accepted) => Outcome::default(),
            Ok(_) => self.stream().await,
            // pi went away before answering: the same as exiting mid-turn.
            Err(RuntimeError::Closed { .. }) => Outcome {
                pi_exited: true,
                ..Outcome::default()
            },
            Err(e) => return Err(e.into()),
        };
        // Close the steering gate now: the usage wait below must not let a
        // steer through. `Turn::run` repeats this as a no-op safety net.
        self.state
            .steering
            .finish(
                self.steer_token,
                &self.runtime,
                &self.sink,
                outcome.pi_exited,
            )
            .await;
        if outcome.replied {
            self.state.had_messages.store(true, Ordering::SeqCst);
        }
        if outcome.pi_exited {
            self.report_exit();
        } else {
            self.send_usage_update().await;
        }
        let cancelled = outcome.aborted || self.state.cancel_requested.load(Ordering::SeqCst);
        let (stop_reason, status) = match (cancelled, outcome.pi_exited) {
            (true, _) => (StopReason::Cancelled, SpanStatus::Cancelled),
            (false, true) => (StopReason::EndTurn, SpanStatus::InternalError),
            (false, false) => (StopReason::EndTurn, SpanStatus::Ok),
        };
        Ok(Ended {
            pi_exited: outcome.pi_exited,
            response: json!({
                "stopReason": stop_reason,
                "_meta": {"piAcp": {"usage": outcome.usage.to_meta()}},
            }),
            status,
        })
    }

    /// Stream events until `agent_settled` or the end of pi's stdout.
    async fn stream(&mut self) -> Outcome {
        let mut translator = Translator::new(self.cwd.clone());
        let mut outcome = Outcome::default();
        let mut prompt_seen = false;
        while let Some(event) = self.lease.recv().await {
            if event.get("type").and_then(Value::as_str) == Some("agent_settled") {
                outcome.aborted = event.get("aborted").and_then(Value::as_bool) == Some(true);
                return outcome;
            }
            if is_user_message_end(&event) {
                self.report_user_message(&event, &mut prompt_seen).await;
                continue;
            }
            match extension_ui::classify(&event) {
                UiKind::Dialog { id, method, title } => {
                    self.sink
                        .cancel_dialog(&self.runtime, id.as_ref(), &method, &title)
                        .await;
                }
                UiKind::Ignored => {}
                UiKind::NotUi => {
                    trace_tool(&mut self.trace, &event);
                    if usage::is_assistant_message_end(&event) {
                        outcome.replied = true;
                        outcome.usage.add_message_end(&event);
                    }
                    for update in translator.translate(&event) {
                        self.sink.send(&update);
                    }
                }
            }
        }
        outcome.pi_exited = true;
        outcome
    }

    /// A user message ended. The first is the turn's own prompt; each
    /// later one is a steer pi took, reported while one is outstanding.
    async fn report_user_message(&self, event: &Value, prompt_seen: &mut bool) {
        if !std::mem::replace(prompt_seen, true) {
            return;
        }
        if !self.state.steering.take_one().await {
            return;
        }
        let text = event
            .get("message")
            .map(user_message_text)
            .unwrap_or_default();
        self.sink
            .send(&SessionUpdate::UserMessageChunk(ContentChunk::new(
                ContentBlock::Text(TextContent::new(text)),
            )));
    }

    /// pi's stdout closed mid-turn. After `session/close` that is the
    /// expected end and stays silent; otherwise pi crashed.
    fn report_exit(&self) {
        if self.sink.is_closed() {
            return;
        }
        eprintln!("pi-acp: pi exited mid-turn; the next prompt respawns it");
        self.sink.send_text(CRASH_NOTICE);
    }

    async fn send_usage_update(&self) {
        let stats = self
            .runtime
            .call_within(STATS_TIMEOUT, "get_session_stats", Value::Null)
            .await;
        match stats {
            Ok(stats) => {
                if let Some(update) = usage::usage_update(&stats) {
                    self.sink.send(&update);
                }
            }
            Err(e) => eprintln!("pi-acp: no usage update: {e}"),
        }
    }
}

/// A settled turn: the `session/prompt` result and the trace status.
struct Ended {
    pi_exited: bool,
    response: Value,
    status: SpanStatus,
}

/// Open or close the `acp.tool` span of a tool execution event.
fn trace_tool(trace: &mut TurnTrace, event: &Value) {
    let field = |key| event.get(key).and_then(Value::as_str);
    let Some(id) = field("toolCallId") else {
        return;
    };
    match field("type") {
        Some("tool_execution_start") => trace.tool_started(id, field("toolName").unwrap_or("tool")),
        Some("tool_execution_end") => {
            let failed = event.get("isError").and_then(Value::as_bool) == Some(true);
            trace.tool_ended(id, failed);
        }
        _ => {}
    }
}

/// Test-only panic trigger (see [`TEST_PANIC_ENV`]); inert unless set.
fn panic_if_test_trigger(message: &str) {
    if message == TEST_PANIC_PROMPT && std::env::var(TEST_PANIC_ENV).as_deref() == Ok("1") {
        panic!("pi-acp test panic ({TEST_PANIC_ENV})");
    }
}

/// An extension consumed the prompt; no run starts.
pub(crate) fn is_handled(accepted: &Value) -> bool {
    accepted.get("disposition").and_then(Value::as_str) == Some("handled")
}

fn is_user_message_end(event: &Value) -> bool {
    event.get("type").and_then(Value::as_str) == Some("message_end")
        && event.pointer("/message/role").and_then(Value::as_str) == Some("user")
}

/// The text blocks of a pi user `message`, joined by `\n`; a plain
/// string content is returned as is.
fn user_message_text(message: &Value) -> String {
    match message.get("content") {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Array(blocks)) => blocks
            .iter()
            .filter(|b| b.get("type").and_then(Value::as_str) == Some("text"))
            .filter_map(|b| b.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

/// The pi `prompt` message: the prompt's text blocks joined by `\n`;
/// other block kinds are ignored.
pub fn prompt_text(blocks: &[ContentBlock]) -> String {
    blocks
        .iter()
        .filter_map(|block| match block {
            ContentBlock::Text(text) => Some(text.text.as_str()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use agent_client_protocol::v1::schema::{ResourceLink, TextContent};

    #[test]
    fn prompt_text_joins_text_blocks_only() {
        let blocks = [
            ContentBlock::Text(TextContent::new("a")),
            ContentBlock::ResourceLink(ResourceLink::new("x", "file:///x")),
            ContentBlock::Text(TextContent::new("b")),
        ];
        assert_eq!(prompt_text(&blocks), "a\nb");
        assert_eq!(prompt_text(&[]), "");
    }

    #[test]
    fn user_message_text_joins_text_blocks() {
        let message = json!({"role": "user", "content": [
            {"type": "text", "text": "a"},
            {"type": "image", "data": "x"},
            {"type": "text", "text": "b"}
        ]});
        assert_eq!(user_message_text(&message), "a\nb");
        assert_eq!(user_message_text(&json!({"content": "plain"})), "plain");
        assert_eq!(user_message_text(&json!({})), "");
    }

    #[test]
    fn handled_disposition_is_detected() {
        assert!(is_handled(&json!({"disposition": "handled"})));
        assert!(!is_handled(&json!({"disposition": "started"})));
        assert!(!is_handled(&Value::Null));
    }
}
