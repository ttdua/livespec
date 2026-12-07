//! Black-box tests: per-turn usage in the prompt response and the
//! context-window `usage_update`.

mod common;

use common::{open_session, run_turn, spawn_initialized, temp_dir, update_kinds};
use serde_json::json;

#[test]
fn usage_reported_in_prompt_meta() {
    let dir = temp_dir("usage-meta");
    let mut p = spawn_initialized(&dir, "turn-usage.jsonl", &[]);
    let session = open_session(&mut p, 2, &dir);
    let (_, response) = run_turn(&mut p, 3, &session, "hi");
    assert_eq!(response["result"]["stopReason"], json!("end_turn"));
    assert_eq!(
        response["result"]["_meta"]["piAcp"]["usage"],
        json!({"inputTokens": 150, "outputTokens": 30, "cachedReadTokens": 120,
            "cachedWriteTokens": 5, "totalTokens": 305}),
        "{response}"
    );
}

#[test]
fn usage_is_zero_without_assistant_messages() {
    let dir = temp_dir("usage-zero");
    let mut p = spawn_initialized(&dir, "session-basic.jsonl", &[]);
    let session = open_session(&mut p, 2, &dir);
    let (updates, response) = run_turn(&mut p, 3, &session, "hi");
    assert_eq!(
        response["result"]["_meta"]["piAcp"]["usage"]["totalTokens"],
        json!(0),
        "{response}"
    );
    assert!(
        !update_kinds(&updates).contains(&"usage_update".to_string()),
        "no contextUsage → no usage_update"
    );
}

#[test]
fn usage_update_sent_before_prompt_response() {
    let dir = temp_dir("usage-update");
    let mut p = spawn_initialized(&dir, "turn-usage.jsonl", &[]);
    let session = open_session(&mut p, 2, &dir);
    let (updates, _) = run_turn(&mut p, 3, &session, "hi");
    let last = updates.last().expect("updates");
    assert_eq!(last["sessionId"], json!(session));
    let update = &last["update"];
    assert_eq!(update["sessionUpdate"], json!("usage_update"), "{update}");
    assert_eq!(update["used"], json!(60000));
    assert_eq!(update["size"], json!(200000));
    assert_eq!(update["cost"], json!({"amount": 0.45, "currency": "USD"}));
}
