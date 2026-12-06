//! The outbound side of one session: `session/update` notifications and
//! the cancel-and-warn handling of extension dialogs.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use agent_client_protocol::v1::schema::{ContentBlock, ContentChunk, SessionUpdate, TextContent};
use serde_json::{Value, json};
use tokio::sync::mpsc;

use crate::extension_ui;
use crate::rpc;
use crate::runtime::PiRuntime;

/// Queue of frames (responses and notifications) destined for stdout.
/// One queue for everything keeps a turn's updates ahead of its response.
pub type Outbound = mpsc::UnboundedSender<Value>;

#[derive(Clone)]
pub struct SessionSink {
    session_id: String,
    outbound: Outbound,
    /// The client advertised `clientCapabilities.session.notices`.
    notices: bool,
    /// Set by `session/close`; shared by every clone of the sink.
    closed: Arc<AtomicBool>,
}

impl SessionSink {
    pub fn new(session_id: String, outbound: Outbound, notices: bool) -> Self {
        Self {
            session_id,
            outbound,
            notices,
            closed: Arc::new(AtomicBool::new(false)),
        }
    }

    /// Mark the session closed: no `session/update` follows. Responses
    /// to requests already accepted still go out.
    pub fn close(&self) {
        self.closed.store(true, Ordering::SeqCst);
    }

    pub fn is_closed(&self) -> bool {
        self.closed.load(Ordering::SeqCst)
    }

    /// Queue a plain-text `agent_message_chunk` (adapter notices).
    pub fn send_text(&self, text: &str) {
        self.send(&SessionUpdate::AgentMessageChunk(ContentChunk::new(
            ContentBlock::Text(TextContent::new(text)),
        )));
    }

    /// Queue one `session/update`; dropped once the session is closed or
    /// the transport is gone.
    pub fn send(&self, update: &SessionUpdate) {
        if self.is_closed() {
            return;
        }
        let update = match serde_json::to_value(update) {
            Ok(update) => update,
            Err(e) => {
                eprintln!("pi-acp: dropping unserializable session update: {e}");
                return;
            }
        };
        let params = json!({"sessionId": self.session_id, "update": update});
        let _ = self
            .outbound
            .send(rpc::notification("session/update", params));
    }

    /// Queue a response frame.
    pub fn respond(&self, frame: Value) {
        let _ = self.outbound.send(frame);
    }

    /// Cancel a dialog in pi (when it has an id) and warn the client.
    pub async fn cancel_dialog(
        &self,
        runtime: &PiRuntime,
        id: Option<&Value>,
        method: &str,
        title: &str,
    ) {
        if let Some(id) = id
            && let Err(e) = runtime.send(&extension_ui::cancel_reply(id)).await
        {
            eprintln!("pi-acp: cannot cancel extension dialog {id}: {e}");
        }
        self.send(&extension_ui::warning_update(method, title, self.notices));
    }
}
