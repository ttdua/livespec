//! Black-box tests: `_session/steering` against a running turn, idle
//! sessions, invalid params and closed sessions.

mod common;

use common::{
    AdapterProcess, call, env_refs, fake_pi_env, fixture_path, frames_until_response,
    initialize_params, notify, open_session, prompt_params, request, spawn_initialized,
    stdin_lines, stdin_types, temp_dir,
};
use serde_json::{Value, json};

fn start(tag: &str, fixture: &str) -> (AdapterProcess, std::path::PathBuf, String) {
    let dir = temp_dir(tag);
    let mut p = spawn_initialized(&dir, fixture, &[]);
    let session = open_session(&mut p, 2, &dir);
    (p, dir, session)
}

fn text_blocks(texts: &[&str]) -> Value {
    Value::Array(
        texts
            .iter()
            .map(|t| json!({"type": "text", "text": t}))
            .collect(),
    )
}

/// Send `_session/steering` and return the response frame with `id`.
fn steer(p: &mut AdapterProcess, id: u64, session: &str, prompt: Value, meta: Value) -> Value {
    let mut params = json!({"sessionId": session, "prompt": prompt});
    if !meta.is_null() {
        params["_meta"] = meta;
    }
    p.send_json(&request(id, "_session/steering", params));
    frames_until_response(p, id).1
}

/// Start a prompt and wait for its first update (the turn is running).
fn start_turn(p: &mut AdapterProcess, id: u64, session: &str) {
    p.send_json(&request(id, "session/prompt", prompt_params(session, "go")));
    let first = p.next_frame();
    assert_eq!(first["method"], json!("session/update"), "{first}");
}

fn end_turn(p: &mut AdapterProcess, id: u64) -> Value {
    frames_until_response(p, id).1
}

fn code(frame: &Value) -> i64 {
    frame["error"]["code"]
        .as_i64()
        .unwrap_or_else(|| panic!("no error: {frame}"))
}

fn prompt_required() -> Value {
    json!({"outcome": "promptRequired", "reason": "noRunningTurn"})
}

fn steer_messages(dir: &std::path::Path) -> Vec<String> {
    stdin_lines(dir)
        .iter()
        .filter(|l| l["type"] == json!("steer"))
        .map(|l| l["message"].as_str().unwrap_or_default().to_string())
        .collect()
}

fn cancel(p: &mut AdapterProcess, session: &str) {
    notify(p, "session/cancel", json!({"sessionId": session}));
}

#[test]
fn steer_running_turn_is_injected() {
    let (mut p, dir, session) = start("steer-run", "steer-turn.jsonl");
    start_turn(&mut p, 3, &session);
    p.send_json(&request(
        4,
        "_session/steering",
        json!({"sessionId": session, "prompt": text_blocks(&["use the staging database"])}),
    ));
    let mut frames = Vec::new();
    let mut answered = Vec::new();
    while answered.len() < 2 {
        let frame = p.next_frame();
        if frame.get("method").is_none() {
            answered.push(frame["id"].clone());
        }
        frames.push(frame);
    }
    assert_eq!(answered, [json!(4), json!(3)], "steer answered first");
    let responses: Vec<&Value> = frames
        .iter()
        .filter(|f| f.get("id") == Some(&json!(3)))
        .collect();
    assert_eq!(responses.len(), 1);
    assert_eq!(responses[0]["result"]["stopReason"], json!("end_turn"));
    let steered = frames.iter().find(|f| f["id"] == json!(4)).unwrap();
    assert_eq!(steered["result"], json!({"outcome": "injected"}));
    assert_eq!(steer_messages(&dir), ["use the staging database"]);
    let types = stdin_types(&dir);
    let steer_at = types.iter().position(|t| t == "steer").expect("steer sent");
    let stats_at = types.iter().position(|t| t == "get_session_stats").unwrap();
    assert!(steer_at < stats_at);
}

#[test]
fn steer_idle_requires_prompt() {
    let (mut p, dir, session) = start("steer-idle", "steer-turn.jsonl");
    let frame = steer(&mut p, 3, &session, text_blocks(&["x"]), Value::Null);
    assert_eq!(frame["result"], prompt_required());
    assert!(!stdin_types(&dir).contains(&"steer".to_string()));
    p.assert_no_frame_soon();
}

#[test]
fn steer_idle_with_opt_in() {
    let (mut p, _dir, session) = start("steer-idle-opt", "steer-turn.jsonl");
    let meta = json!({"steering": {"idleBehavior": "promptRequired"}});
    let frame = steer(&mut p, 3, &session, text_blocks(&["x"]), meta);
    assert_eq!(frame["result"], prompt_required());
}

#[test]
fn steer_opt_in_or_null_meta_during_turn_is_injected() {
    let (mut p, _dir, session) = start("steer-optin", "steer-two.jsonl");
    start_turn(&mut p, 3, &session);
    let meta = json!({"steering": {"idleBehavior": "promptRequired"}});
    let a = steer(&mut p, 4, &session, text_blocks(&["a"]), meta);
    assert_eq!(a["result"], json!({"outcome": "injected"}), "{a}");
    p.send_json(&request(
        5,
        "_session/steering",
        json!({"sessionId": session, "prompt": text_blocks(&["b"]), "_meta": null}),
    ));
    let b = frames_until_response(&p, 5).1;
    assert_eq!(b["result"], json!({"outcome": "injected"}), "{b}");
    assert_eq!(
        end_turn(&mut p, 3)["result"]["stopReason"],
        json!("end_turn")
    );
}

#[test]
fn steer_joins_text_blocks() {
    let (mut p, dir, session) = start("steer-join", "steer-turn.jsonl");
    start_turn(&mut p, 3, &session);
    let prompt = json!([
        {"type": "text", "text": "a"},
        {"type": "resource_link", "uri": "file:///x", "name": "x"},
        {"type": "text", "text": "b"}
    ]);
    let frame = steer(&mut p, 4, &session, prompt, Value::Null);
    assert_eq!(frame["result"], json!({"outcome": "injected"}));
    end_turn(&mut p, 3);
    assert_eq!(steer_messages(&dir), ["a\nb"]);
}

#[test]
fn prompt_during_turn_still_refused() {
    let (mut p, _dir, session) = start("steer-prompt", "steer-turn.jsonl");
    start_turn(&mut p, 3, &session);
    p.send_json(&request(
        4,
        "session/prompt",
        prompt_params(&session, "again"),
    ));
    let refused = frames_until_response(&p, 4).1;
    assert_eq!(code(&refused), -32003);
    let frame = steer(&mut p, 5, &session, text_blocks(&["x"]), Value::Null);
    assert_eq!(frame["result"], json!({"outcome": "injected"}));
    end_turn(&mut p, 3);
}

#[test]
fn steer_unsupported_idle_behavior() {
    let (mut p, dir, session) = start("steer-bad-idle", "steer-turn.jsonl");
    let meta = json!({"steering": {"idleBehavior": "startNewTurn"}});
    let frame = steer(&mut p, 3, &session, text_blocks(&["x"]), meta);
    assert_eq!(code(&frame), -32602);
    assert!(!stdin_types(&dir).contains(&"steer".to_string()));
}

#[test]
fn steer_empty_prompt() {
    let (mut p, dir, session) = start("steer-empty", "steer-guarded.jsonl");
    start_turn(&mut p, 3, &session);
    let frame = steer(&mut p, 4, &session, json!([]), Value::Null);
    assert_eq!(code(&frame), -32602);
    cancel(&mut p, &session);
    assert_eq!(
        end_turn(&mut p, 3)["result"]["stopReason"],
        json!("cancelled")
    );
    assert!(!stdin_types(&dir).contains(&"steer".to_string()));
}

#[test]
fn steer_unknown_session() {
    let (mut p, _dir, _session) = start("steer-unknown", "steer-turn.jsonl");
    let frame = steer(&mut p, 3, "nope", text_blocks(&["x"]), Value::Null);
    assert_eq!(code(&frame), -32602);
}

#[test]
fn steer_closed_session() {
    let (mut p, _dir, session) = start("steer-closed", "steer-turn.jsonl");
    call(&mut p, 3, "session/close", json!({"sessionId": session}));
    let frame = steer(&mut p, 4, &session, text_blocks(&["x"]), Value::Null);
    assert_eq!(code(&frame), -32002);
    assert_eq!(frame["error"]["data"], json!({"sessionId": session}));
}

#[test]
fn steer_closed_id_after_restart() {
    let (mut p, dir, session) = start("steer-restart", "steer-turn.jsonl");
    call(&mut p, 3, "session/close", json!({"sessionId": session}));
    drop(p);
    let mut fresh = spawn_initialized(&dir, "steer-turn.jsonl", &[]);
    let frame = steer(&mut fresh, 2, &session, text_blocks(&["x"]), Value::Null);
    assert_eq!(code(&frame), -32602);
}

#[test]
fn steer_after_resume_is_injected() {
    let (mut p, dir, session) = start("steer-resume", "steer-resumable.jsonl");
    call(&mut p, 3, "session/close", json!({"sessionId": session}));
    let resumed = call(
        &mut p,
        4,
        "session/resume",
        json!({"sessionId": session, "cwd": dir, "mcpServers": []}),
    );
    assert!(resumed.get("result").is_some(), "{resumed}");
    start_turn(&mut p, 5, &session);
    let frame = steer(&mut p, 6, &session, text_blocks(&["x"]), Value::Null);
    assert_eq!(frame["result"], json!({"outcome": "injected"}));
    end_turn(&mut p, 5);
}

#[test]
fn steer_refused_by_pi() {
    let (mut p, _dir, session) = start("steer-refused", "steer-refused.jsonl");
    start_turn(&mut p, 3, &session);
    let frame = steer(&mut p, 4, &session, text_blocks(&["/ext"]), Value::Null);
    assert_eq!(code(&frame), -32005);
    let message = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(
        message.contains("extension commands are not allowed"),
        "{message}"
    );
    let done = end_turn(&mut p, 3);
    assert_eq!(done["result"]["stopReason"], json!("end_turn"), "{done}");
}

#[test]
fn steer_after_pi_exit_requires_prompt() {
    let dir = temp_dir("steer-exit");
    let gate = dir.join("crash.gate");
    std::fs::write(&gate, b"crash\n").unwrap();
    let gate_str = gate.display().to_string();
    let mut p = spawn_initialized(
        &dir,
        "steer-crash.jsonl",
        &[
            ("FAKE_PI_EXIT_GATE", gate_str.as_str()),
            ("FAKE_PI_EXIT_CODE", "1"),
        ],
    );
    let session = open_session(&mut p, 2, &dir);
    p.send_json(&request(3, "session/prompt", prompt_params(&session, "hi")));
    let done = frames_until_response(&p, 3).1;
    assert_eq!(done["result"]["stopReason"], json!("end_turn"), "{done}");
    let frame = steer(&mut p, 4, &session, text_blocks(&["x"]), Value::Null);
    assert_eq!(frame["result"], prompt_required());
    let again = frames_until_response_after_prompt(&mut p, &session);
    assert_eq!(again["result"]["stopReason"], json!("end_turn"), "{again}");
}

fn frames_until_response_after_prompt(p: &mut AdapterProcess, session: &str) -> Value {
    p.send_json(&request(
        5,
        "session/prompt",
        prompt_params(session, "again"),
    ));
    frames_until_response(p, 5).1
}

// --- no read signal, no cleanup ------------------------------------------

fn is_response(id: u64) -> impl Fn(&Value) -> bool {
    move |f| f["id"] == json!(id) && f.get("method").is_none()
}

fn has_user_chunk(frames: &[Value]) -> bool {
    frames
        .iter()
        .any(|f| f["params"]["update"]["sessionUpdate"] == json!("user_message_chunk"))
}

/// pi commands that would revoke or reshape an `injected` steer.
fn assert_no_cleanup(dir: &std::path::Path) {
    for (_pid, log) in common::logs_by_pid(dir, "stdin-", ".log") {
        for withdrawn in ["clear_queue", "follow_up"] {
            assert!(!log.contains(withdrawn), "{withdrawn} sent: {log}");
        }
    }
}

#[test]
fn late_steer_is_kept_for_the_next_run() {
    let (mut p, dir, session) = start("steer-kept", "steer-kept.jsonl");
    p.send_json(&request(3, "session/prompt", prompt_params(&session, "go")));
    let first = p.next_frame();
    assert_eq!(first["method"], json!("session/update"), "{first}");
    p.send_json(&request(
        4,
        "_session/steering",
        json!({"sessionId": session, "prompt": text_blocks(&["late"])}),
    ));
    // The turn settles without pi taking the steer.
    let mut frames = vec![first];
    let (mut steered, mut done) = (false, false);
    while !(steered && done) {
        let frame = p.next_frame();
        steered |= is_response(4)(&frame);
        done |= is_response(3)(&frame);
        frames.push(frame);
    }
    let steer_reply = frames.iter().find(|f| is_response(4)(f)).unwrap();
    assert_eq!(steer_reply["result"], json!({"outcome": "injected"}));
    assert!(!has_user_chunk(&frames), "{frames:?}");
    // The next run goes through the same pi.
    let (updates, next) = common::run_turn(&mut p, 5, &session, "again");
    assert_eq!(next["result"]["stopReason"], json!("end_turn"), "{next}");
    assert!(!common::update_kinds(&updates).contains(&"user_message_chunk".to_string()));
    assert_eq!(common::logs_by_pid(&dir, "stdin-", ".log").len(), 1);
    assert_eq!(steer_messages(&dir), ["late"]);
    assert_no_cleanup(&dir);
}

#[test]
fn handled_steer_is_injected_without_update() {
    let (mut p, dir, session) = start("steer-handled", "steer-handled.jsonl");
    start_turn(&mut p, 3, &session);
    p.send_json(&request(
        4,
        "_session/steering",
        json!({"sessionId": session, "prompt": text_blocks(&["/handled"])}),
    ));
    let (before, steered) = frames_until_response(&p, 4);
    assert_eq!(steered["result"], json!({"outcome": "injected"}));
    assert!(!has_user_chunk(&before), "{before:?}");
    let (rest, done) = frames_until_response(&p, 3);
    assert_eq!(done["result"]["stopReason"], json!("end_turn"), "{done}");
    assert!(!has_user_chunk(&rest), "{rest:?}");
    assert_no_cleanup(&dir);
}

#[test]
fn no_turn_sends_cleanup_commands() {
    // Cancelled turn with a pending steer.
    let (mut p, dir, session) = start("steer-no-cleanup", "steer-guarded.jsonl");
    start_turn(&mut p, 3, &session);
    let frame = steer(&mut p, 4, &session, text_blocks(&["x"]), Value::Null);
    assert_eq!(frame["result"], json!({"outcome": "injected"}));
    cancel(&mut p, &session);
    let done = end_turn(&mut p, 3);
    assert_eq!(done["result"]["stopReason"], json!("cancelled"), "{done}");
    assert_no_cleanup(&dir);
    // A turn without steers.
    let (p2_dir, mut p2, s2) = {
        let (p, d, s) = start("steer-none", "turn-text-thinking.jsonl");
        (d, p, s)
    };
    let (updates, done) = common::run_turn(&mut p2, 3, &s2, "hi");
    assert_eq!(done["result"]["stopReason"], json!("end_turn"));
    assert!(!common::update_kinds(&updates).contains(&"user_message_chunk".to_string()));
    assert_no_cleanup(&p2_dir);
}

#[test]
fn steer_after_turn_end_began() {
    let (mut p, dir, session) = start("steer-late", "steer-late.jsonl");
    p.send_json(&request(3, "session/prompt", prompt_params(&session, "go")));
    // `steer-late.jsonl` has no `get_session_stats` reply on purpose, so the
    // end-of-turn window stays open for `STATS_TIMEOUT` (2 s).
    let log = common::sole_log_path(&dir, "stdin-", ".log");
    common::wait_for_file_contains(&log, "get_session_stats");
    let frame = steer(&mut p, 4, &session, text_blocks(&["late"]), Value::Null);
    assert_eq!(frame["result"], prompt_required(), "{frame}");
    assert!(!stdin_types(&dir).contains(&"steer".to_string()));
    assert_eq!(
        end_turn(&mut p, 3)["result"]["stopReason"],
        json!("end_turn")
    );
}

#[test]
fn close_during_steered_turn_sends_no_cleanup() {
    let (mut p, dir, session) = start("steer-close", "steer-close.jsonl");
    start_turn(&mut p, 3, &session);
    let frame = steer(&mut p, 4, &session, text_blocks(&["x"]), Value::Null);
    assert_eq!(frame["result"], json!({"outcome": "injected"}));
    p.send_json(&request(5, "session/close", json!({"sessionId": session})));
    let mut responses = 0;
    while responses < 2 {
        let frame = p.next_frame();
        assert!(frame.get("method").is_none(), "frame after close: {frame}");
        responses += 1;
    }
    p.assert_no_frame_soon();
    let pid = common::sole_log_pid(&dir, "args-", ".log");
    common::wait_pid_gone(pid);
    assert_no_cleanup(&dir);
}

#[test]
fn steer_timeout_is_a_runtime_failure() {
    let dir = temp_dir("steer-timeout");
    let mut p = spawn_initialized(
        &dir,
        "steer-silent.jsonl",
        &[("PI_ACP_TEST_RPC_TIMEOUT_MS", "300")],
    );
    let session = open_session(&mut p, 2, &dir);
    start_turn(&mut p, 3, &session);
    let (_, frame) = {
        p.send_json(&request(
            4,
            "_session/steering",
            json!({"sessionId": session, "prompt": text_blocks(&["x"])}),
        ));
        frames_until_response(&p, 4)
    };
    assert_eq!(code(&frame), -32005, "{frame}");
    let message = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(message.contains("steer"), "{message}");
    cancel(&mut p, &session);
    let (frames, done) = frames_until_response(&p, 3);
    assert_eq!(done["result"]["stopReason"], json!("cancelled"), "{done}");
    let extra = frames
        .iter()
        .filter(|f| f.get("id") == Some(&json!(3)) && f.get("method").is_none())
        .count();
    assert_eq!(extra, 0, "a second response with id 3: {frames:#?}");
    p.assert_no_frame_soon();
}

#[test]
fn recorded_exchange_matches_pi_acp() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/session-pool/tests/testing/fixtures/pi-acp-steering.json");
    let recorded: Value =
        serde_json::from_str(&std::fs::read_to_string(path).expect("read fixture"))
            .expect("parse fixture");
    let dir = temp_dir("steer-recorded");
    let env = fake_pi_env(&dir, &fixture_path("steer-turn.jsonl"));
    let mut p = AdapterProcess::spawn(&env_refs(&env));
    let init = call(&mut p, 1, "initialize", initialize_params());
    assert_eq!(init["result"]["_meta"], recorded["initializeMeta"]);
    let session = open_session(&mut p, 2, &dir);

    let exchange = |state: &str| -> Value {
        recorded["exchanges"]
            .as_array()
            .and_then(|all| all.iter().find(|e| e["state"] == json!(state)))
            .unwrap_or_else(|| panic!("no {state} exchange"))
            .clone()
    };
    let send = |p: &mut AdapterProcess, id: u64, e: &Value| {
        let mut params = e["request"].clone();
        params["sessionId"] = json!(session);
        p.send_json(&request(id, "_session/steering", params));
        frames_until_response(p, id).1
    };

    let idle = exchange("idle");
    assert_eq!(send(&mut p, 3, &idle)["result"], idle["answer"]);

    start_turn(&mut p, 4, &session);
    let running = exchange("running");
    assert_eq!(send(&mut p, 5, &running)["result"], running["answer"]);
    end_turn(&mut p, 4);
}
