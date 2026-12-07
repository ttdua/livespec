//! Black-box tests: `session/prompt` streaming, diffs, cancellation and
//! thought-level changes around turns.

mod common;

use std::path::Path;

use common::{
    AdapterProcess, call, frames_until_response, logs_by_pid, notify, open_session, prompt_params,
    request, run_turn, spawn_initialized, stdin_lines, stdin_types, temp_dir, update_kinds,
    wait_for_file_contains,
};
use serde_json::{Value, json};

fn start(tag: &str, fixture: &str) -> (AdapterProcess, std::path::PathBuf, String) {
    let dir = temp_dir(tag);
    let mut p = spawn_initialized(&dir, fixture, &[]);
    let session = open_session(&mut p, 2, &dir);
    (p, dir, session)
}

fn stop_reason(response: &Value) -> &Value {
    &response["result"]["stopReason"]
}

fn text(update: &Value) -> &str {
    update["update"]["content"]["text"]
        .as_str()
        .unwrap_or_default()
}

fn stdin_log(dir: &Path) -> std::path::PathBuf {
    common::sole_log_path(dir, "stdin-", ".log")
}

#[test]
fn text_and_thoughts_stream_before_end_turn() {
    let (mut p, _dir, session) = start("turn-text", "turn-text-thinking.jsonl");
    let (updates, response) = run_turn(&mut p, 3, &session, "hi");
    assert_eq!(
        update_kinds(&updates),
        [
            "agent_thought_chunk",
            "agent_thought_chunk",
            "agent_message_chunk",
            "agent_message_chunk"
        ]
    );
    let texts: Vec<&str> = updates.iter().map(text).collect();
    assert_eq!(
        texts,
        [
            "Planning the fix. ",
            "Checking imports.",
            "Hello ",
            "world."
        ]
    );
    assert!(updates.iter().all(|u| u["sessionId"] == json!(session)));
    assert_eq!(stop_reason(&response), &json!("end_turn"), "{response}");
}

#[test]
fn prompt_text_blocks_are_joined_and_sent() {
    let (mut p, dir, session) = start("turn-prompt-text", "turn-text-thinking.jsonl");
    let params = json!({"sessionId": session, "prompt": [
        {"type": "text", "text": "line one"},
        {"type": "resource_link", "uri": "file:///x", "name": "x"},
        {"type": "text", "text": "line two"}
    ]});
    p.send_json(&request(3, "session/prompt", params));
    let (_, response) = frames_until_response(&p, 3);
    assert_eq!(stop_reason(&response), &json!("end_turn"), "{response}");
    let prompt = stdin_lines(&dir)
        .into_iter()
        .find(|l| l["type"] == json!("prompt"))
        .expect("prompt sent");
    assert_eq!(prompt["message"], json!("line one\nline two"));
}

#[test]
fn malformed_prompt_params_are_invalid() {
    let (mut p, _dir, session) = start("turn-malformed", "turn-text-thinking.jsonl");
    for (id, params) in [
        (3, json!({"prompt": []})),
        (4, json!({"sessionId": 7, "prompt": []})),
        (5, json!({"sessionId": session})),
    ] {
        let frame = call(&mut p, id, "session/prompt", params);
        assert_eq!(frame["error"]["code"], json!(-32602), "{frame}");
    }
}

#[test]
fn bash_tool_lifecycle_statuses() {
    let (mut p, _dir, session) = start("turn-bash", "turn-bash-tool.jsonl");
    let (updates, response) = run_turn(&mut p, 3, &session, "ls");
    let tool: Vec<&Value> = updates
        .iter()
        .map(|u| &u["update"])
        .filter(|u| u["toolCallId"] == json!("call_bash_1"))
        .collect();
    assert_eq!(tool[0]["sessionUpdate"], json!("tool_call"));
    assert_eq!(tool[0]["kind"], json!("execute"));
    assert_eq!(tool[1]["sessionUpdate"], json!("tool_call_update"));
    assert_eq!(tool[1]["status"], json!("in_progress"));
    let last = tool.last().expect("completion");
    assert_eq!(last["status"], json!("completed"));
    assert_eq!(
        last["content"][0]["content"]["text"],
        json!("total 48\ndrwxr-xr-x 2 pi pi 4096")
    );
    assert_eq!(stop_reason(&response), &json!("end_turn"));
}

/// The final `tool_call_update` for `id` in one turn.
fn completion<'a>(updates: &'a [Value], id: &str) -> &'a Value {
    updates
        .iter()
        .rev()
        .map(|u| &u["update"])
        .find(|u| u["toolCallId"] == json!(id))
        .unwrap_or_else(|| panic!("no update for {id}"))
}

#[test]
fn edit_produces_one_diff_per_edit_resolved_against_cwd() {
    let (mut p, dir, session) = start("turn-edit", "turn-write-edit-tools.jsonl");
    let (updates, _) = run_turn(&mut p, 3, &session, "edit");
    let done = completion(&updates, "call_e_1");
    assert_eq!(done["status"], json!("completed"));
    let path = dir.join("src/lib.rs").display().to_string();
    let diffs: Vec<&Value> = done["content"]
        .as_array()
        .expect("content")
        .iter()
        .filter(|c| c["type"] == json!("diff"))
        .collect();
    assert_eq!(diffs.len(), 2, "{done}");
    for (diff, (old, new)) in diffs
        .iter()
        .zip([("old one", "new one"), ("old two", "new two")])
    {
        assert_eq!(diff["path"], json!(path));
        assert_eq!(diff["oldText"], json!(old));
        assert_eq!(diff["newText"], json!(new));
    }
}

#[test]
fn write_produces_new_file_diff() {
    let (mut p, dir, session) = start("turn-write", "turn-write-edit-tools.jsonl");
    let (updates, _) = run_turn(&mut p, 3, &session, "write");
    let done = completion(&updates, "call_w_1");
    assert_eq!(done["status"], json!("completed"));
    let diff = &done["content"][0];
    assert_eq!(diff["type"], json!("diff"));
    assert_eq!(
        diff["path"],
        json!(dir.join("src/new.rs").display().to_string())
    );
    assert_eq!(diff["newText"], json!("fn main() {}"));
    assert!(diff.get("oldText").is_none_or(Value::is_null), "{diff}");
}

#[test]
fn prompt_during_turn_is_rejected() {
    let (mut p, _dir, session) = start("turn-busy", "turn-cancel.jsonl");
    p.send_json(&request(
        3,
        "session/prompt",
        prompt_params(&session, "one"),
    ));
    let first = p.next_frame();
    assert_eq!(text(&first["params"]), "Working on it", "{first}");

    let busy = call(&mut p, 4, "session/prompt", prompt_params(&session, "two"));
    assert_eq!(busy["error"]["code"], json!(-32003), "{busy}");

    notify(&mut p, "session/cancel", json!({"sessionId": session}));
    let (rest, response) = frames_until_response(&p, 3);
    assert!(rest.iter().all(|f| f["method"] == json!("session/update")));
    assert_eq!(stop_reason(&response), &json!("cancelled"), "{response}");
}

#[test]
fn cancel_aborts_and_stops_cancelled() {
    let (mut p, dir, session) = start("turn-cancel", "turn-cancel.jsonl");
    p.send_json(&request(3, "session/prompt", prompt_params(&session, "go")));
    let first = p.next_frame();
    assert_eq!(first["method"], json!("session/update"), "{first}");
    notify(&mut p, "session/cancel", json!({"sessionId": session}));
    let (_, response) = frames_until_response(&p, 3);
    assert_eq!(stop_reason(&response), &json!("cancelled"), "{response}");
    assert!(stdin_types(&dir).contains(&"abort".to_string()));
}

#[test]
fn cancel_with_no_turn_sends_abort_silently() {
    let (mut p, dir, session) = start("turn-cancel-idle", "session-basic.jsonl");
    notify(&mut p, "session/cancel", json!({"sessionId": session}));
    wait_for_file_contains(&stdin_log(&dir), "\"abort\"");

    p.send_json(&request(3, "session/prompt", prompt_params(&session, "hi")));
    let first = p.next_frame();
    assert_eq!(first["method"], json!("session/update"), "{first}");
    assert_eq!(first["params"]["sessionId"], json!(session));
    assert_eq!(text(&first["params"]), "hello");
    let (_, response) = frames_until_response(&p, 3);
    assert_eq!(stop_reason(&response), &json!("end_turn"), "{response}");
}

fn thinking_current(options: &Value) -> &Value {
    let thinking = options
        .as_array()
        .and_then(|all| all.iter().find(|o| o["id"] == json!("thinkingLevel")))
        .unwrap_or_else(|| panic!("no thinkingLevel in {options}"));
    &thinking["currentValue"]
}

fn set_thinking(p: &mut AdapterProcess, id: u64, session: &str, level: &str) {
    p.send_json(&request(
        id,
        "session/set_config_option",
        json!({"sessionId": session, "configId": "thinkingLevel", "value": level}),
    ));
}

#[test]
fn thinking_change_between_turns_applies_before_next_prompt() {
    let (mut p, dir, session) = start("turn-think-between", "session-basic.jsonl");
    set_thinking(&mut p, 3, &session, "low");
    let (_, response) = frames_until_response(&p, 3);
    assert!(response.get("result").is_some(), "{response}");
    let (_, prompt) = run_turn(&mut p, 4, &session, "hi");
    assert_eq!(stop_reason(&prompt), &json!("end_turn"));

    let lines = stdin_lines(&dir);
    let set = lines
        .iter()
        .position(|l| l["type"] == json!("set_thinking_level"))
        .expect("set_thinking_level sent");
    assert_eq!(lines[set]["level"], json!("low"));
    let prompt_at = lines
        .iter()
        .position(|l| l["type"] == json!("prompt"))
        .expect("prompt sent");
    assert!(set < prompt_at, "{lines:?}");
    assert_eq!(logs_by_pid(&dir, "stdin-", ".log").len(), 1, "one pid");
}

#[test]
fn thinking_change_during_turn_applies_without_restart() {
    let (mut p, dir, session) = start("turn-think-during", "turn-thinking-change.jsonl");
    p.send_json(&request(
        3,
        "session/prompt",
        prompt_params(&session, "one"),
    ));
    let first = p.next_frame();
    assert_eq!(text(&first["params"]), "thinking...", "{first}");

    // The fixture pauses the turn until `set_thinking_level` arrives, so
    // the change is applied while the turn is still streaming.
    set_thinking(&mut p, 4, &session, "high");
    // The config response and the prompt response race (the refresh's
    // `get_state` reply also releases the fixture's settle), and the spec
    // fixes no order between them, so collect both in either order.
    // "While the turn is still running" is proven below from pi's stdin.
    let mut config = Value::Null;
    let mut prompt = Value::Null;
    while config.is_null() || prompt.is_null() {
        let frame = p.next_frame();
        match frame.get("id") {
            Some(id) if *id == json!(4) => config = frame,
            Some(id) if *id == json!(3) => prompt = frame,
            _ => {}
        }
    }
    assert_eq!(
        thinking_current(&config["result"]["configOptions"]),
        &json!("high"),
        "{config}"
    );
    assert_eq!(stop_reason(&prompt), &json!("end_turn"));

    let types = stdin_types(&dir);
    let set = types
        .iter()
        .position(|t| t == "set_thinking_level")
        .expect("set_thinking_level");
    let stats = types
        .iter()
        .position(|t| t == "get_session_stats")
        .expect("turn settled");
    assert!(set < stats, "{types:?}");

    let (_, second) = run_turn(&mut p, 5, &session, "two");
    assert_eq!(stop_reason(&second), &json!("end_turn"));
    assert_eq!(logs_by_pid(&dir, "stdin-", ".log").len(), 1, "one pid");
}
