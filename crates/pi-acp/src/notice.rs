//! The `agent_message_chunk` notices the adapter writes itself, marked in
//! `_meta.piAcp.warning` so a client can tell them from the agent's text.

use agent_client_protocol::v1::schema::{
    ContentBlock, ContentChunk, Meta, SessionUpdate, TextContent,
};
use serde_json::{Map, Value};

/// Which notice a marked chunk is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoticeKind {
    /// pi exited during a turn.
    RuntimeExited,
    /// A respawned pi could not restore the conversation.
    ContextLost,
    /// An extension dialog was cancelled.
    ExtensionUiCancelled,
}

impl NoticeKind {
    /// The `_meta.piAcp.warning` value.
    fn marker(self) -> &'static str {
        match self {
            Self::RuntimeExited => "runtime_exited",
            Self::ContextLost => "context_lost",
            Self::ExtensionUiCancelled => "extension_ui_cancelled",
        }
    }
}

/// The `agent_message_chunk` for a notice: `text`, marked with `kind`, with
/// the `extra` fields beside the marker in `_meta.piAcp`.
pub fn chunk(kind: NoticeKind, text: &str, extra: &[(&str, &str)]) -> SessionUpdate {
    let mut fields = Map::new();
    fields.insert("warning".into(), Value::from(kind.marker()));
    for &(key, value) in extra {
        fields.insert(key.into(), Value::from(value));
    }
    let mut meta = Meta::new();
    meta.insert("piAcp".into(), Value::Object(fields));
    SessionUpdate::AgentMessageChunk(
        ContentChunk::new(ContentBlock::Text(TextContent::new(text))).meta(meta),
    )
}
