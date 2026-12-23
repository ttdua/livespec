//! Black-box tests: the time limit of a starting runtime, with short
//! test-only limits.

mod common;

use common::{
    AdapterProcess, call, logs_by_pid, run_turn, sole_log_pid, spawn_initialized, temp_dir,
    wait_pid_gone,
};
use serde_json::{Value, json};

const RPC: &str = "PI_ACP_TEST_RPC_TIMEOUT_MS";
const START: &str = "PI_ACP_TEST_START_TIMEOUT_MS";

fn new_session(p: &mut AdapterProcess, cwd: &std::path::Path) -> Value {
    call(p, 2, "session/new", json!({"cwd": cwd, "mcpServers": []}))
}

fn assert_runtime_failure(frame: &Value, command: &str) {
    assert_eq!(frame["error"]["code"], json!(-32005), "{frame}");
    let message = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(message.contains("pi to answer"), "{message}");
    assert!(message.contains(command), "{message}");
}

#[test]
fn slow_start_within_the_start_limit_opens_the_session() {
    let dir = temp_dir("start-slow");
    let mut p = spawn_initialized(
        &dir,
        "start-slow.jsonl",
        &[(RPC, "5000"), (START, "120000")],
    );
    let frame = new_session(&mut p, &dir);
    assert!(frame["result"]["sessionId"].is_string(), "{frame}");
}

#[test]
fn respawned_process_gets_the_start_limit_again() {
    let dir = temp_dir("start-respawn");
    let gate = dir.join("crash.gate");
    let gate_str = gate.display().to_string();
    let mut p = spawn_initialized(
        &dir,
        "start-slow-respawn.jsonl",
        &[
            (RPC, "5000"),
            (START, "120000"),
            ("FAKE_PI_EXIT_GATE", &gate_str),
        ],
    );
    let session = common::open_session(&mut p, 2, &dir);
    std::fs::write(&gate, b"crash\n").expect("arm exit gate");
    run_turn(&mut p, 3, &session, "hi");
    assert!(!gate.exists(), "the first process exited");

    let (updates, response) = run_turn(&mut p, 4, &session, "hi");
    assert_eq!(
        response["result"]["stopReason"],
        json!("end_turn"),
        "{response}"
    );
    assert_eq!(
        updates[0]["update"]["content"]["text"],
        json!("resumed reply"),
        "{updates:?}"
    );
    assert_eq!(logs_by_pid(&dir, "args-", ".log").len(), 2, "one respawn");
}

#[test]
fn slow_later_command_keeps_the_later_limit() {
    let dir = temp_dir("start-then-silent");
    let mut p = spawn_initialized(
        &dir,
        "start-then-silent.jsonl",
        &[(RPC, "5000"), (START, "120000")],
    );
    let frame = new_session(&mut p, &dir);
    assert_runtime_failure(&frame, "get_state");
}

#[test]
fn start_that_never_answers_fails_and_terminates_the_process() {
    let dir = temp_dir("start-never");
    let mut p = spawn_initialized(
        &dir,
        "start-never.jsonl",
        &[(RPC, "120000"), (START, "5000")],
    );
    let frame = new_session(&mut p, &dir);
    assert_runtime_failure(&frame, "get_available_models");
    wait_pid_gone(sole_log_pid(&dir, "args-", ".log"));
}
