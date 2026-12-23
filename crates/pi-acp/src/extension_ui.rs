//! Headless handling of pi `extension_ui_request` frames (design D8):
//! dialogs are cancelled at once and reported as a session warning;
//! fire-and-forget methods are dropped.

use agent_client_protocol::v1::schema::{
    ContentBlock, ContentChunk, Meta, Notice, NoticeSeverity, SessionUpdate, TextContent,
};
use serde_json::{Value, json};

/// Methods that block pi until the user answers.
const DIALOG_METHODS: [&str; 4] = ["select", "confirm", "input", "editor"];
/// The `_meta.piAcp.warning` marker of a cancelled-dialog chunk.
const WARNING_MARKER: &str = "extension_ui_cancelled";
const NOTICE_TITLE: &str = "Extension dialog cancelled";
const UNTITLED: &str = "(untitled)";

/// How an incoming pi event relates to extension UI.
#[derive(Debug, Clone, PartialEq)]
pub enum UiKind {
    /// A blocking dialog (`select`, `confirm`, `input`, `editor`). `id`
    /// is `None` when pi sent none: no reply is possible then.
    Dialog {
        id: Option<Value>,
        method: String,
        title: String,
    },
    /// A fire-and-forget UI method; nothing waits for it.
    Ignored,
    /// Not an `extension_ui_request` at all.
    NotUi,
}

/// Classify one pi event.
pub fn classify(event: &Value) -> UiKind {
    if event.get("type").and_then(Value::as_str) != Some("extension_ui_request") {
        return UiKind::NotUi;
    }
    let method = event
        .get("method")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if !DIALOG_METHODS.contains(&method) {
        return UiKind::Ignored;
    }
    let title = event
        .get("title")
        .and_then(Value::as_str)
        .filter(|t| !t.is_empty())
        .unwrap_or(UNTITLED);
    UiKind::Dialog {
        id: event.get("id").filter(|id| !id.is_null()).cloned(),
        method: method.to_owned(),
        title: title.to_owned(),
    }
}

/// The cancellation written back to pi for dialog `id`.
pub fn cancel_reply(id: &Value) -> Value {
    json!({"type": "extension_ui_response", "id": id, "cancelled": true})
}

/// The warning for a cancelled dialog: a `notice` when the client
/// advertised `session.notices`, else a marked `agent_message_chunk`.
pub fn warning_update(method: &str, title: &str, notices: bool) -> SessionUpdate {
    if notices {
        return SessionUpdate::Notice(
            Notice::new(NoticeSeverity::Warning, NOTICE_TITLE)
                .description(format!("{method}: {title}")),
        );
    }
    let text = format!(
        "⚠️ pi-acp: extension dialog \"{title}\" ({method}) was cancelled; no interactive user is available."
    );
    let mut meta = Meta::new();
    meta.insert(
        "piAcp".into(),
        json!({"warning": WARNING_MARKER, "method": method}),
    );
    SessionUpdate::AgentMessageChunk(
        ContentChunk::new(ContentBlock::Text(TextContent::new(text))).meta(meta),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use agent_client_protocol::v1::schema::{ContentBlock, NoticeSeverity};
    use serde_json::json;

    #[test]
    fn dialogs_classify() {
        for method in ["select", "confirm", "input", "editor"] {
            let event = json!({"type": "extension_ui_request", "id": "ui-1", "method": method, "title": "T"});
            assert_eq!(
                classify(&event),
                UiKind::Dialog {
                    id: Some(json!("ui-1")),
                    method: method.into(),
                    title: "T".into()
                }
            );
        }
        let no_id = json!({"type": "extension_ui_request", "method": "input"});
        assert_eq!(
            classify(&no_id),
            UiKind::Dialog {
                id: None,
                method: "input".into(),
                title: "(untitled)".into()
            }
        );
        assert_eq!(
            cancel_reply(&json!("ui-1")),
            json!({"type": "extension_ui_response", "id": "ui-1", "cancelled": true})
        );
    }

    #[test]
    fn fire_and_forget_ignored() {
        for method in [
            "notify",
            "setStatus",
            "setWidget",
            "setTitle",
            "set_editor_text",
        ] {
            let event = json!({"type": "extension_ui_request", "id": "x", "method": method});
            assert_eq!(classify(&event), UiKind::Ignored, "{method}");
        }
        assert_eq!(classify(&json!({"type": "message_update"})), UiKind::NotUi);
    }

    #[test]
    fn warning_is_notice_when_supported() {
        let SessionUpdate::Notice(notice) = warning_update("select", "Which flavor?", true) else {
            panic!("expected notice");
        };
        assert_eq!(notice.severity, NoticeSeverity::Warning);
        assert_eq!(notice.title, "Extension dialog cancelled");
        assert_eq!(notice.description.as_deref(), Some("select: Which flavor?"));
    }

    #[test]
    fn warning_is_marked_chunk_otherwise() {
        let SessionUpdate::AgentMessageChunk(chunk) = warning_update("confirm", "Sure?", false)
        else {
            panic!("expected agent_message_chunk");
        };
        let ContentBlock::Text(text) = &chunk.content else {
            panic!("expected text");
        };
        assert_eq!(
            text.text,
            "⚠️ pi-acp: extension dialog \"Sure?\" (confirm) was cancelled; no interactive user is available."
        );
        let meta = Value::Object(chunk.meta.expect("_meta"));
        assert_eq!(
            meta,
            json!({"piAcp": {"warning": "extension_ui_cancelled", "method": "confirm"}})
        );
    }
}
