//! Event translator: pi RPC agent events → ACP `session/update`
//! payloads. Ported from buzz-pi-acp with the mapping unchanged.
//!
//! Mapping:
//! - `message_update` `text_delta` → `agent_message_chunk`
//! - `message_update` `thinking_delta` → `agent_thought_chunk`
//! - `message_update` `toolcall_start` → `tool_call` create (status
//!   pending; the call id registers with the translator)
//! - `tool_execution_start` → `tool_call_update` in_progress (title
//!   refined from args; creates the call if `toolcall_start` was absent)
//! - `tool_execution_update` → `tool_call_update` in_progress with the
//!   accumulated partial output as text content
//! - `tool_execution_end` → `tool_call_update` completed/failed with
//!   bash output as text content and write/edit args as diff content
//!   (fsPath resolved against the session cwd, oldText/newText from the
//!   tool call arguments), followed by the tool's text result
//! - everything else (start/end markers, snapshots, queue/compaction/
//!   retry bookkeeping) has no ACP surface and is dropped
//!
//! `agent_settled` is not translated here — the turn loop treats it as
//! the turn-completion signal (→ `stopReason: end_turn`).

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use agent_client_protocol::v1::schema::{
    ContentBlock, ContentChunk, Diff, SessionUpdate, TextContent, ToolCall, ToolCallContent,
    ToolCallId, ToolCallStatus, ToolCallUpdate, ToolCallUpdateFields, ToolKind,
};
use serde_json::Value;

/// Translates one turn's event stream. Holds per-tool-call state (tool
/// name + arguments) captured at execution start so completion content
/// can carry write/edit diffs derived from the call arguments.
pub struct Translator {
    /// Session cwd: relative paths in tool args resolve against it.
    cwd: PathBuf,
    /// toolCallId → (toolName, args) seen so far this turn.
    tools: HashMap<String, (String, Option<Value>)>,
}

impl Translator {
    pub fn new(cwd: PathBuf) -> Self {
        Self {
            cwd,
            tools: HashMap::new(),
        }
    }

    /// Translate one pi event into zero or more session updates.
    pub fn translate(&mut self, event: &Value) -> Vec<SessionUpdate> {
        let Some(event_type) = event.get("type").and_then(Value::as_str) else {
            return Vec::new();
        };
        match event_type {
            "message_update" => self.message_update(event),
            "tool_execution_start" => self.tool_execution_start(event).into_iter().collect(),
            "tool_execution_update" => self.tool_execution_update(event).into_iter().collect(),
            "tool_execution_end" => self.tool_execution_end(event),
            _ => Vec::new(),
        }
    }

    fn message_update(&mut self, event: &Value) -> Vec<SessionUpdate> {
        let Some(delta) = event.get("assistantMessageEvent") else {
            return Vec::new();
        };
        match delta.get("type").and_then(Value::as_str) {
            Some("text_delta") => text_chunk(delta, "delta", SessionUpdate::AgentMessageChunk)
                .into_iter()
                .collect(),
            Some("thinking_delta") => text_chunk(delta, "delta", SessionUpdate::AgentThoughtChunk)
                .into_iter()
                .collect(),
            Some("toolcall_start") => {
                let Some(id) = delta.get("id").and_then(Value::as_str) else {
                    return Vec::new();
                };
                let tool_name = delta
                    .get("toolName")
                    .and_then(Value::as_str)
                    .unwrap_or("tool")
                    .to_owned();
                self.tools
                    .entry(id.to_owned())
                    .or_insert((tool_name.clone(), None));
                let call = ToolCall::new(ToolCallId::new(id), tool_name.clone())
                    .kind(tool_kind(&tool_name))
                    .status(ToolCallStatus::Pending);
                vec![SessionUpdate::ToolCall(call)]
            }
            // text/thinking start+end, toolcall_delta/end (argument
            // streaming) have no ACP chunk surface and must never leak
            // as assistant message text.
            _ => Vec::new(),
        }
    }

    fn tool_execution_start(&mut self, event: &Value) -> Option<SessionUpdate> {
        let id = event.get("toolCallId").and_then(Value::as_str)?;
        let tool_name = event
            .get("toolName")
            .and_then(Value::as_str)
            .unwrap_or("tool")
            .to_owned();
        let args = event.get("args").filter(|a| a.is_object()).cloned();
        let known = self
            .tools
            .insert(id.to_owned(), (tool_name.clone(), args.clone()));

        let title = tool_title(&tool_name, args.as_ref());
        if known.is_none() {
            // Fixture/runtime without a prior toolcall_start: create the
            // call directly at in_progress.
            let call = ToolCall::new(ToolCallId::new(id), title)
                .kind(tool_kind(&tool_name))
                .status(ToolCallStatus::InProgress);
            return Some(SessionUpdate::ToolCall(call));
        }
        Some(SessionUpdate::ToolCallUpdate(ToolCallUpdate::new(
            ToolCallId::new(id),
            ToolCallUpdateFields::new()
                .status(ToolCallStatus::InProgress)
                .title(title),
        )))
    }

    fn tool_execution_update(&mut self, event: &Value) -> Option<SessionUpdate> {
        let id = event.get("toolCallId").and_then(Value::as_str)?;
        let content = result_content(event.get("partialResult"));
        Some(SessionUpdate::ToolCallUpdate(ToolCallUpdate::new(
            ToolCallId::new(id),
            ToolCallUpdateFields::new()
                .status(ToolCallStatus::InProgress)
                .content(content),
        )))
    }

    fn tool_execution_end(&mut self, event: &Value) -> Vec<SessionUpdate> {
        let Some(id) = event.get("toolCallId").and_then(Value::as_str) else {
            return Vec::new();
        };
        let (tool_name, args) = self
            .tools
            .get(id)
            .cloned()
            .unwrap_or_else(|| ("tool".to_owned(), None));
        let is_error = event
            .get("isError")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let status = if is_error {
            ToolCallStatus::Failed
        } else {
            ToolCallStatus::Completed
        };

        // A completed write/edit → diff content derived from the call
        // arguments, then the tool's own text result; a failed one and
        // every other tool → text only.
        let mut content = if is_error {
            Vec::new()
        } else {
            diff_content(&tool_name, args.as_ref(), &self.cwd)
        };
        content.extend(result_content(event.get("result")));

        vec![SessionUpdate::ToolCallUpdate(ToolCallUpdate::new(
            ToolCallId::new(id),
            ToolCallUpdateFields::new().status(status).content(content),
        ))]
    }
}

/// One text chunk update (message or thought) from a delta event.
fn text_chunk(
    delta: &Value,
    field: &str,
    wrap: impl Fn(ContentChunk) -> SessionUpdate,
) -> Option<SessionUpdate> {
    let text = delta.get(field)?.as_str()?;
    Some(wrap(ContentChunk::new(ContentBlock::Text(
        TextContent::new(text),
    ))))
}

/// pi tool name → ACP tool kind (client icon/UI treatment).
fn tool_kind(tool_name: &str) -> ToolKind {
    match tool_name {
        "bash" => ToolKind::Execute,
        "read" => ToolKind::Read,
        "write" | "edit" => ToolKind::Edit,
        "grep" | "find" | "ls" => ToolKind::Search,
        _ => ToolKind::Other,
    }
}

/// Human-readable tool call title: the command or file path when the
/// args carry one, else the tool name.
fn tool_title(tool_name: &str, args: Option<&Value>) -> String {
    let Some(args) = args else {
        return tool_name.to_owned();
    };
    for key in ["command", "path"] {
        if let Some(value) = args.get(key).and_then(Value::as_str) {
            return value.to_owned();
        }
    }
    tool_name.to_owned()
}

/// Diff content blocks for write/edit calls, derived from the recorded
/// tool call arguments: write is one new-file diff (no oldText); edit
/// is one diff per `edits[]` entry with its oldText/newText.
fn diff_content(tool_name: &str, args: Option<&Value>, cwd: &Path) -> Vec<ToolCallContent> {
    let Some(args) = args else {
        return Vec::new();
    };
    let Some(path) = args.get("path").and_then(Value::as_str) else {
        return Vec::new();
    };
    let path = resolve_path(cwd, path);
    match tool_name {
        "write" => {
            let Some(content) = args.get("content").and_then(Value::as_str) else {
                return Vec::new();
            };
            vec![ToolCallContent::Diff(Diff::new(path, content))]
        }
        "edit" => args
            .get("edits")
            .and_then(Value::as_array)
            .map(|edits| {
                edits
                    .iter()
                    .filter_map(|edit| {
                        let old = edit.get("oldText")?.as_str()?;
                        let new = edit.get("newText")?.as_str()?;
                        Some(ToolCallContent::Diff(
                            Diff::new(path.clone(), new).old_text(old),
                        ))
                    })
                    .collect()
            })
            .unwrap_or_default(),
        _ => Vec::new(),
    }
}

/// Text content blocks from a pi tool result / partial result. Only
/// text blocks are carried (image output has no ACP surface here).
fn result_content(result: Option<&Value>) -> Vec<ToolCallContent> {
    let Some(blocks) = result
        .and_then(|r| r.get("content"))
        .and_then(Value::as_array)
    else {
        return Vec::new();
    };
    blocks
        .iter()
        .filter(|block| block.get("type").and_then(Value::as_str) == Some("text"))
        .filter_map(|block| block.get("text").and_then(Value::as_str))
        .map(|text| ToolCallContent::from(ContentBlock::Text(TextContent::new(text))))
        .collect()
}

/// Resolve a tool-arg path against the session cwd: absolute paths pass
/// through, relative ones join the cwd (ACP diff paths are absolute).
fn resolve_path(cwd: &Path, path: &str) -> PathBuf {
    let path = Path::new(path);
    if path.is_absolute() {
        path.to_path_buf()
    } else {
        cwd.join(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn updates(t: &mut Translator, event: Value) -> Vec<SessionUpdate> {
        t.translate(&event)
    }

    fn text_of(update: &SessionUpdate) -> (String, String) {
        let (kind, block) = match update {
            SessionUpdate::AgentMessageChunk(c) => ("message", c.content.clone()),
            SessionUpdate::AgentThoughtChunk(c) => ("thought", c.content.clone()),
            other => panic!("expected text chunk, got {other:?}"),
        };
        let ContentBlock::Text(text) = block else {
            panic!("expected text block");
        };
        (kind.to_owned(), text.text)
    }

    #[test]
    fn text_and_thinking_deltas_map_to_chunks() {
        let mut t = Translator::new(PathBuf::from("/w"));
        let out = updates(
            &mut t,
            json!({"type":"message_update","assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":"Hi "}}),
        );
        assert_eq!(text_of(&out[0]), ("message".into(), "Hi ".into()));

        let out = updates(
            &mut t,
            json!({"type":"message_update","assistantMessageEvent":{"type":"thinking_delta","contentIndex":1,"delta":"Hmm"}}),
        );
        assert_eq!(text_of(&out[0]), ("thought".into(), "Hmm".into()));
    }

    #[test]
    fn markers_snapshots_and_foreign_events_produce_nothing() {
        let mut t = Translator::new(PathBuf::from("/w"));
        for event in [
            json!({"type":"agent_start"}),
            json!({"type":"message_start","message":{}}),
            json!({"type":"message_end","message":{"stopReason":"stop"}}),
            json!({"type":"agent_end","messages":[],"willRetry":false}),
            json!({"type":"queue_update","steering":[]}),
            json!({"type":"compaction_start","reason":"threshold"}),
            json!({"type":"message_update","assistantMessageEvent":{"type":"text_start","contentIndex":0}}),
            json!({"type":"message_update","assistantMessageEvent":{"type":"text_end","contentIndex":0,"content":"full"}}),
            json!({"type":"message_update","assistantMessageEvent":{"type":"thinking_start","contentIndex":0}}),
            json!({"type":"message_update","assistantMessageEvent":{"type":"toolcall_delta","contentIndex":1,"delta":"{\"command\":\"rm -rf\"}"}}),
            json!({"type":"message_update","assistantMessageEvent":{"type":"toolcall_end","contentIndex":1,"toolCall":{}}}),
            json!({"type":"totally_unknown","weird":{"shape":true}}),
            json!({"type":"message_update"}), // no assistantMessageEvent
        ] {
            assert!(
                t.translate(&event).is_empty(),
                "event produced output: {event}"
            );
        }
    }

    #[test]
    fn toolcall_start_creates_pending_call() {
        let mut t = Translator::new(PathBuf::from("/w"));
        let out = updates(
            &mut t,
            json!({"type":"message_update","assistantMessageEvent":{"type":"toolcall_start","contentIndex":1,"id":"c1","toolName":"bash"}}),
        );
        let SessionUpdate::ToolCall(call) = &out[0] else {
            panic!("expected tool_call, got {:?}", out[0]);
        };
        assert_eq!(call.tool_call_id.to_string(), "c1");
        assert_eq!(call.title, "bash");
        assert_eq!(call.kind, ToolKind::Execute);
        assert_eq!(call.status, ToolCallStatus::Pending);
    }

    #[test]
    fn execution_lifecycle_transitions_statuses() {
        let mut t = Translator::new(PathBuf::from("/w"));
        t.translate(&json!({"type":"message_update","assistantMessageEvent":{"type":"toolcall_start","id":"c1","toolName":"bash"}}));

        let start = updates(
            &mut t,
            json!({"type":"tool_execution_start","toolCallId":"c1","toolName":"bash","args":{"command":"ls"}}),
        );
        let SessionUpdate::ToolCallUpdate(u) = &start[0] else {
            panic!("expected update");
        };
        assert_eq!(u.fields.status, Some(ToolCallStatus::InProgress));
        assert_eq!(u.fields.title.as_deref(), Some("ls"));

        let partial = updates(
            &mut t,
            json!({"type":"tool_execution_update","toolCallId":"c1","partialResult":{"content":[{"type":"text","text":"part"}]}}),
        );
        let SessionUpdate::ToolCallUpdate(u) = &partial[0] else {
            panic!("expected update");
        };
        assert_eq!(u.fields.status, Some(ToolCallStatus::InProgress));
        assert_eq!(u.fields.content.as_ref().unwrap().len(), 1);

        let end = updates(
            &mut t,
            json!({"type":"tool_execution_end","toolCallId":"c1","result":{"content":[{"type":"text","text":"done"},{"type":"image","data":"x"}]},"isError":false}),
        );
        let SessionUpdate::ToolCallUpdate(u) = &end[0] else {
            panic!("expected update");
        };
        assert_eq!(u.fields.status, Some(ToolCallStatus::Completed));
        assert_eq!(u.fields.content.as_ref().unwrap().len(), 1, "image dropped");
    }

    #[test]
    fn execution_without_toolcall_start_creates_call_in_progress() {
        let mut t = Translator::new(PathBuf::from("/w"));
        let out = updates(
            &mut t,
            json!({"type":"tool_execution_start","toolCallId":"orphan","toolName":"read","args":{"path":"a.rs"}}),
        );
        let SessionUpdate::ToolCall(call) = &out[0] else {
            panic!("expected tool_call create, got {:?}", out[0]);
        };
        assert_eq!(call.tool_call_id.to_string(), "orphan");
        assert_eq!(call.title, "a.rs");
        assert_eq!(call.status, ToolCallStatus::InProgress);
    }

    #[test]
    fn error_results_map_to_failed_status() {
        let mut t = Translator::new(PathBuf::from("/w"));
        t.translate(&json!({"type":"tool_execution_start","toolCallId":"c2","toolName":"bash","args":{"command":"boom"}}));
        let out = updates(
            &mut t,
            json!({"type":"tool_execution_end","toolCallId":"c2","result":{"content":[{"type":"text","text":"exit 1"}]},"isError":true}),
        );
        let SessionUpdate::ToolCallUpdate(u) = &out[0] else {
            panic!("expected update");
        };
        assert_eq!(u.fields.status, Some(ToolCallStatus::Failed));
    }

    #[test]
    fn write_args_become_new_file_diff() {
        let mut t = Translator::new(PathBuf::from("/w"));
        t.translate(&json!({"type":"tool_execution_start","toolCallId":"w1","toolName":"write","args":{"path":"src/a.rs","content":"fn a() {}"}}));
        let out = updates(
            &mut t,
            json!({"type":"tool_execution_end","toolCallId":"w1","result":{"content":[{"type":"text","text":"ok"}]},"isError":false}),
        );
        let SessionUpdate::ToolCallUpdate(u) = &out[0] else {
            panic!("expected update");
        };
        let content = u.fields.content.as_ref().unwrap();
        let ToolCallContent::Diff(diff) = &content[0] else {
            panic!("expected diff first, got {:?}", content[0]);
        };
        assert_eq!(diff.path, PathBuf::from("/w/src/a.rs"));
        assert_eq!(diff.old_text, None);
        assert_eq!(diff.new_text, "fn a() {}");
        assert!(
            matches!(&content[1], ToolCallContent::Content(_)),
            "text result follows"
        );
    }

    #[test]
    fn edit_args_become_one_diff_per_edit() {
        let mut t = Translator::new(PathBuf::from("/w"));
        t.translate(&json!({"type":"tool_execution_start","toolCallId":"e1","toolName":"edit","args":{"path":"/abs/b.rs","edits":[
            {"oldText":"x","newText":"y"},
            {"oldText":"p","newText":"q"},
            {"oldText":"malformed"} // no newText: skipped
        ]}}));
        let out = updates(
            &mut t,
            json!({"type":"tool_execution_end","toolCallId":"e1","result":{"content":[]},"isError":false}),
        );
        let SessionUpdate::ToolCallUpdate(u) = &out[0] else {
            panic!("expected update");
        };
        let content = u.fields.content.as_ref().unwrap();
        assert_eq!(content.len(), 2, "two diffs, malformed skipped");
        let ToolCallContent::Diff(d0) = &content[0] else {
            panic!()
        };
        assert_eq!(
            d0.path,
            PathBuf::from("/abs/b.rs"),
            "absolute path untouched"
        );
        assert_eq!(d0.old_text.as_deref(), Some("x"));
        assert_eq!(d0.new_text, "y");
        let ToolCallContent::Diff(d1) = &content[1] else {
            panic!()
        };
        assert_eq!(d1.old_text.as_deref(), Some("p"));
        assert_eq!(d1.new_text, "q");
    }

    fn failed_content(tool: &str, args: Value) -> Vec<ToolCallContent> {
        let mut t = Translator::new(PathBuf::from("/w"));
        t.translate(
            &json!({"type":"tool_execution_start","toolCallId":"f1","toolName":tool,"args":args}),
        );
        let out = updates(
            &mut t,
            json!({"type":"tool_execution_end","toolCallId":"f1","result":{"content":[{"type":"text","text":"boom"}]},"isError":true}),
        );
        let SessionUpdate::ToolCallUpdate(u) = &out[0] else {
            panic!("expected update");
        };
        assert_eq!(u.fields.status, Some(ToolCallStatus::Failed));
        u.fields.content.clone().unwrap()
    }

    #[test]
    fn failed_edit_carries_no_diff() {
        let content = failed_content(
            "edit",
            json!({"path":"a.rs","edits":[{"oldText":"x","newText":"y"}]}),
        );
        assert_eq!(content.len(), 1, "text result only");
        assert!(matches!(&content[0], ToolCallContent::Content(_)));
    }

    #[test]
    fn failed_write_carries_no_diff() {
        let content = failed_content("write", json!({"path":"a.rs","content":"z"}));
        assert_eq!(content.len(), 1, "text result only");
        assert!(matches!(&content[0], ToolCallContent::Content(_)));
    }

    #[test]
    fn end_for_unknown_tool_id_still_completes_as_text() {
        let mut t = Translator::new(PathBuf::from("/w"));
        let out = updates(
            &mut t,
            json!({"type":"tool_execution_end","toolCallId":"ghost","toolName":"bash","result":{"content":[{"type":"text","text":"out"}]},"isError":false}),
        );
        let SessionUpdate::ToolCallUpdate(u) = &out[0] else {
            panic!("expected update");
        };
        assert_eq!(u.fields.status, Some(ToolCallStatus::Completed));
        assert_eq!(u.fields.content.as_ref().unwrap().len(), 1);
    }

    #[test]
    fn kind_and_title_mapping_table() {
        assert_eq!(tool_kind("bash"), ToolKind::Execute);
        assert_eq!(tool_kind("read"), ToolKind::Read);
        assert_eq!(tool_kind("write"), ToolKind::Edit);
        assert_eq!(tool_kind("edit"), ToolKind::Edit);
        assert_eq!(tool_kind("grep"), ToolKind::Search);
        assert_eq!(tool_kind("custom-mcp-tool"), ToolKind::Other);

        assert_eq!(
            tool_title("bash", Some(&json!({"command":"ls -la"}))),
            "ls -la"
        );
        assert_eq!(tool_title("read", Some(&json!({"path":"a.rs"}))), "a.rs");
        assert_eq!(tool_title("bash", None), "bash");
        assert_eq!(tool_title("bash", Some(&json!({}))), "bash");
    }
}
