//! Black-box tests: `_session/steering` against a running turn, idle
//! sessions, invalid params and closed sessions.

mod common;

use common::{
    AdapterProcess, call, frames_until_response, notify, open_session, prompt_params, request,
    spawn_initialized, stdin_lines, stdin_types, temp_dir,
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

// --- read signal and end-of-turn cleanup ---------------------------------

/// Send a steer and collect every frame up to and including the response
/// of both the steer `id` and the turn `turn_id`.
fn steer_and_finish(
    p: &mut AdapterProcess,
    id: u64,
    session: &str,
    text: &str,
    turn_id: u64,
) -> Vec<Value> {
    p.send_json(&request(
        id,
        "_session/steering",
        json!({"sessionId": session, "prompt": text_blocks(&[text])}),
    ));
    // The steer's response and the turn's response may arrive in either
    // order; read until both are in, so no frame leaks into the next step.
    let mut frames = Vec::new();
    let (mut steered, mut done) = (false, false);
    while !(steered && done) {
        let frame = p.next_frame();
        steered |= is_response(id)(&frame);
        done |= is_response(turn_id)(&frame);
        frames.push(frame);
    }
    frames
}

fn chunk_texts(frames: &[Value]) -> Vec<String> {
    frames
        .iter()
        .filter(|f| f["params"]["update"]["sessionUpdate"] == json!("user_message_chunk"))
        .map(|f| {
            f["params"]["update"]["content"]["text"]
                .as_str()
                .unwrap_or_default()
                .to_string()
        })
        .collect()
}

fn position(frames: &[Value], pred: impl Fn(&Value) -> bool) -> usize {
    frames
        .iter()
        .position(pred)
        .unwrap_or_else(|| panic!("frame not found in {frames:?}"))
}

fn is_response(id: u64) -> impl Fn(&Value) -> bool {
    move |f| f["id"] == json!(id) && f.get("method").is_none()
}

fn index_of(types: &[String], wanted: &str) -> usize {
    types
        .iter()
        .position(|t| t == wanted)
        .unwrap_or_else(|| panic!("{wanted} not sent: {types:?}"))
}

#[test]
fn steered_message_is_reported_when_taken() {
    let (mut p, dir, session) = start("steer-taken", "steer-taken.jsonl");
    start_turn(&mut p, 3, &session);
    let frames = steer_and_finish(&mut p, 4, &session, "use the staging database", 3);
    assert_eq!(
        chunk_texts(&frames),
        ["use the staging database (expanded)"]
    );
    let chunk_at = position(&frames, |f| {
        f["params"]["update"]["sessionUpdate"] == json!("user_message_chunk")
    });
    assert!(chunk_at < position(&frames, is_response(3)));
    let types = stdin_types(&dir);
    assert!(!types.contains(&"clear_queue".to_string()), "{types:?}");
}

#[test]
fn steer_right_after_prompt_is_reported_once() {
    let (mut p, dir, session) = start("steer-early", "steer-taken.jsonl");
    p.send_json(&request(3, "session/prompt", prompt_params(&session, "go")));
    // Before any update, but after pi has the prompt: the fake pi would
    // otherwise see the steer first and wait for it in vain.
    let log = common::sole_log_path(&dir, "stdin-", ".log");
    common::wait_for_file_contains(&log, "\"type\":\"prompt\"");
    let frames = steer_and_finish(&mut p, 4, &session, "early", 3);
    assert_eq!(
        chunk_texts(&frames),
        ["use the staging database (expanded)"]
    );
}

#[test]
fn handled_steer_is_reported_at_once() {
    let (mut p, _dir, session) = start("steer-handled", "steer-handled-mixed.jsonl");
    start_turn(&mut p, 3, &session);
    p.send_json(&request(
        4,
        "_session/steering",
        json!({"sessionId": session, "prompt": text_blocks(&["/handled"])}),
    ));
    let (before, steered) = frames_until_response(&p, 4);
    assert_eq!(steered["result"], json!({"outcome": "injected"}));
    assert_eq!(chunk_texts(&before), ["/handled"], "chunk before response");
    let rest = steer_and_finish(&mut p, 5, &session, "second", 3);
    assert!(chunk_texts(&rest).is_empty(), "{rest:?}");
}

#[test]
fn only_handled_steers_need_no_cleanup() {
    let (mut p, dir, session) = start("steer-handled-only", "steer-handled.jsonl");
    start_turn(&mut p, 3, &session);
    let frame = steer(&mut p, 4, &session, text_blocks(&["/handled"]), Value::Null);
    assert_eq!(frame["result"], json!({"outcome": "injected"}), "{frame}");
    let done = end_turn(&mut p, 3);
    assert_eq!(done["result"]["stopReason"], json!("end_turn"), "{done}");
    let types = stdin_types(&dir);
    assert!(!types.contains(&"clear_queue".to_string()), "{types:?}");
}

#[test]
fn handled_and_queued_steers() {
    let (mut p, dir, session) = start("steer-mixed", "steer-handled-mixed.jsonl");
    start_turn(&mut p, 3, &session);
    let (mut frames, first) = {
        p.send_json(&request(
            4,
            "_session/steering",
            json!({"sessionId": session, "prompt": text_blocks(&["/handled"])}),
        ));
        frames_until_response(&p, 4)
    };
    assert_eq!(first["result"], json!({"outcome": "injected"}));
    frames.extend(steer_and_finish(&mut p, 5, &session, "queued", 3));
    assert_eq!(chunk_texts(&frames), ["/handled"]);
    let cleared = stdin_types(&dir)
        .iter()
        .filter(|t| *t == "clear_queue")
        .count();
    assert_eq!(cleared, 1);
}

#[test]
fn untaken_steer_is_cleared() {
    let (mut p, dir, session) = start("steer-untaken", "steer-untaken.jsonl");
    start_turn(&mut p, 3, &session);
    let frames = steer_and_finish(&mut p, 4, &session, "ignored", 3);
    assert!(chunk_texts(&frames).is_empty(), "{frames:?}");
    let done = &frames[position(&frames, is_response(3))];
    assert_eq!(done["result"]["stopReason"], json!("end_turn"));
    let types = stdin_types(&dir);
    assert!(index_of(&types, "clear_queue") < index_of(&types, "get_session_stats"));
}

#[test]
fn followups_survive_cleanup() {
    let (mut p, dir, session) = start("steer-followup", "steer-followup.jsonl");
    start_turn(&mut p, 3, &session);
    steer_and_finish(&mut p, 4, &session, "ignored", 3);
    let lines = stdin_lines(&dir);
    let types = stdin_types(&dir);
    let clear = index_of(&types, "clear_queue");
    let follow = index_of(&types, "follow_up");
    assert!(clear < follow && follow < index_of(&types, "get_session_stats"));
    assert_eq!(lines[follow]["message"], json!("summarize at the end"));
}

#[test]
fn cancelled_turn_clears_pending_steer() {
    let (mut p, dir, session) = start("steer-cancel", "steer-cancel.jsonl");
    start_turn(&mut p, 3, &session);
    let frame = steer(&mut p, 4, &session, text_blocks(&["x"]), Value::Null);
    assert_eq!(frame["result"], json!({"outcome": "injected"}));
    cancel(&mut p, &session);
    let (frames, done) = frames_until_response(&p, 3);
    assert_eq!(done["result"]["stopReason"], json!("cancelled"), "{done}");
    assert!(chunk_texts(&frames).is_empty(), "{frames:?}");
    assert!(stdin_types(&dir).contains(&"clear_queue".to_string()));
}

#[test]
fn turn_without_steers_sends_no_cleanup() {
    let (mut p, dir, session) = start("steer-none", "turn-text-thinking.jsonl");
    let (updates, done) = common::run_turn(&mut p, 3, &session, "hi");
    assert_eq!(done["result"]["stopReason"], json!("end_turn"));
    assert!(!common::update_kinds(&updates).contains(&"user_message_chunk".to_string()));
    assert!(!stdin_types(&dir).contains(&"clear_queue".to_string()));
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
    assert!(!stdin_types(&dir).contains(&"clear_queue".to_string()));
}

#[test]
fn outstanding_resets_after_crash() {
    let dir = temp_dir("steer-reset");
    let gate = dir.join("crash.gate");
    std::fs::write(&gate, b"crash\n").unwrap();
    let gate_str = gate.display().to_string();
    let mut p = spawn_initialized(
        &dir,
        "steer-crash-outstanding.jsonl",
        &[
            ("FAKE_PI_EXIT_GATE", gate_str.as_str()),
            ("FAKE_PI_EXIT_CODE", "1"),
        ],
    );
    let session = open_session(&mut p, 2, &dir);
    start_turn(&mut p, 3, &session);
    let first = steer_and_finish(&mut p, 4, &session, "one", 3);
    assert!(chunk_texts(&first).is_empty(), "{first:?}");
    start_turn(&mut p, 5, &session);
    let second = steer_and_finish(&mut p, 6, &session, "two", 5);
    assert_eq!(
        chunk_texts(&second),
        ["use the staging database (expanded)"]
    );
    for (_pid, log) in common::logs_by_pid(&dir, "stdin-", ".log") {
        assert!(!log.contains("clear_queue"), "{log}");
    }
}
