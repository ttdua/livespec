//! Black-box tests: headless extension UI — dialogs are cancelled and
//! reported, fire-and-forget methods are ignored, in and out of turns.

mod common;

use common::{
    AdapterProcess, initialize_params, open_session, run_turn, spawn_with_capabilities,
    stdin_lines, temp_dir, update_kinds, wait_for_file_contains,
};
use serde_json::{Value, json};

const FIXTURE: &str = "turn-extension-ui.jsonl";

fn notices_capabilities() -> Value {
    json!({"session": {"notices": {}}})
}

fn plain_capabilities() -> Value {
    initialize_params()["clientCapabilities"].clone()
}

fn start(tag: &str, fixture: &str, caps: Value) -> (AdapterProcess, std::path::PathBuf, String) {
    let dir = temp_dir(tag);
    let mut p = spawn_with_capabilities(&dir, fixture, caps);
    let session = open_session(&mut p, 2, &dir);
    (p, dir, session)
}

/// Every `extension_ui_response` pi received.
fn ui_replies(dir: &std::path::Path) -> Vec<Value> {
    stdin_lines(dir)
        .into_iter()
        .filter(|l| l["type"] == json!("extension_ui_response"))
        .collect()
}

fn warnings(updates: &[Value]) -> Vec<&Value> {
    updates
        .iter()
        .map(|u| &u["update"])
        .filter(|u| {
            u["sessionUpdate"] == json!("notice")
                || u["_meta"]["piAcp"]["warning"] == json!("extension_ui_cancelled")
        })
        .collect()
}

#[test]
fn dialog_cancelled_with_notice() {
    let (mut p, dir, session) = start("ui-notice", FIXTURE, notices_capabilities());
    let (updates, response) = run_turn(&mut p, 3, &session, "go");
    assert_eq!(
        ui_replies(&dir),
        [json!({"type": "extension_ui_response", "id": "ui-1", "cancelled": true})]
    );
    let notices: Vec<&Value> = updates
        .iter()
        .map(|u| &u["update"])
        .filter(|u| u["sessionUpdate"] == json!("notice"))
        .collect();
    assert_eq!(notices.len(), 1, "{updates:?}");
    assert_eq!(notices[0]["severity"], json!("warning"));
    let description = notices[0]["description"].as_str().unwrap_or_default();
    assert!(description.contains("select"), "{description}");
    assert!(description.contains("Which flavor?"), "{description}");
    assert_eq!(
        update_kinds(&updates),
        ["agent_message_chunk", "notice", "agent_message_chunk"],
        "the turn continues after the dialog"
    );
    assert_eq!(response["result"]["stopReason"], json!("end_turn"));
}

#[test]
fn dialog_cancelled_without_notice_support() {
    let (mut p, dir, session) = start("ui-chunk", FIXTURE, plain_capabilities());
    let (updates, response) = run_turn(&mut p, 3, &session, "go");
    let found = warnings(&updates);
    assert_eq!(found.len(), 1, "{updates:?}");
    assert_eq!(found[0]["sessionUpdate"], json!("agent_message_chunk"));
    assert_eq!(found[0]["_meta"]["piAcp"]["method"], json!("select"));
    assert!(
        updates
            .iter()
            .all(|u| u["update"]["sessionUpdate"] != json!("notice"))
    );
    assert_eq!(ui_replies(&dir).len(), 1);
    assert_eq!(response["result"]["stopReason"], json!("end_turn"));
}

#[test]
fn fire_and_forget_produces_nothing() {
    let (mut p, dir, session) = start("ui-fire-forget", FIXTURE, plain_capabilities());
    let (updates, _) = run_turn(&mut p, 3, &session, "go");
    // Only the `select` dialog is answered; the five fire-and-forget
    // requests of the same turn get no reply and no update.
    assert_eq!(ui_replies(&dir).len(), 1);
    assert_eq!(
        updates.len(),
        3,
        "two text chunks + one warning: {updates:?}"
    );
}

#[test]
fn dialog_without_id_warns_without_reply() {
    let (mut p, dir, session) = start("ui-no-id", FIXTURE, plain_capabilities());
    run_turn(&mut p, 3, &session, "first");
    let (updates, response) = run_turn(&mut p, 4, &session, "second");
    let found = warnings(&updates);
    let methods: Vec<&Value> = found
        .iter()
        .map(|w| &w["_meta"]["piAcp"]["method"])
        .collect();
    assert_eq!(methods, [&json!("confirm"), &json!("input")], "{updates:?}");
    let replies = ui_replies(&dir);
    assert_eq!(
        replies.iter().map(|r| r["id"].clone()).collect::<Vec<_>>(),
        [json!("ui-1"), json!("ui-2")],
        "the id-less dialog gets no reply"
    );
    assert_eq!(response["result"]["stopReason"], json!("end_turn"));
}

#[test]
fn dialog_outside_turn_is_cancelled_and_warned() {
    let (p, dir, session) = start("ui-idle", "idle-dialog.jsonl", plain_capabilities());
    // The dialog arrives right after `session/new`'s first command.
    let warning = p.next_frame();
    assert_eq!(warning["method"], json!("session/update"), "{warning}");
    assert_eq!(warning["params"]["sessionId"], json!(session));
    let update = &warning["params"]["update"];
    assert_eq!(
        update["_meta"]["piAcp"]["warning"],
        json!("extension_ui_cancelled")
    );
    assert_eq!(update["_meta"]["piAcp"]["method"], json!("input"));
    let log = common::sole_log_path(&dir, "stdin-", ".log");
    wait_for_file_contains(&log, "extension_ui_response");
    assert_eq!(
        ui_replies(&dir),
        [json!({"type": "extension_ui_response", "id": "ui-idle-1", "cancelled": true})]
    );
}
