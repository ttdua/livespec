//! Black-box tests: a pi crash ends the turn with a notice, the next
//! prompt respawns pi with the same spawn spec, and `session/close`
//! during a turn settles the prompt without a crash notice.
//!
//! Crashes use the fake pi's one-shot exit gate: a fixture turn holds an
//! `__exit_gate__` marker, and the stub exits there only while the gate
//! file exists. The respawned stub replays the same turn past the
//! (now absent) gate and settles normally.

mod common;

use std::path::PathBuf;
use std::process::Command;

use common::{
    AdapterProcess, call, json_line, logs_by_pid, prompt_params, request, run_turn,
    spawn_initialized, temp_dir, update_kinds, wait_pid_gone,
};
use serde_json::{Value, json};

const CRASH_NOTICE: &str = "⚠️ The pi runtime exited unexpectedly during this turn; ending the turn. The next message restarts pi and resumes this session.";
const CONTEXT_LOSS_NOTICE: &str = "⚠️ pi was restarted but this session's earlier context could not be restored; continuing with a fresh context.";

struct CrashTest {
    adapter: AdapterProcess,
    dir: PathBuf,
    gate: PathBuf,
    start_gate: PathBuf,
}

impl CrashTest {
    fn start(tag: &str, fixture: &str) -> Self {
        let dir = temp_dir(tag);
        let gate = dir.join("crash.gate");
        let start_gate = dir.join("start.gate");
        let cache = dir.join("cache");
        let gate_str = gate.display().to_string();
        let start_gate_str = start_gate.display().to_string();
        let cache_str = cache.display().to_string();
        let adapter = spawn_initialized(
            &dir,
            fixture,
            &[
                ("FAKE_PI_EXIT_GATE", gate_str.as_str()),
                ("FAKE_PI_FAIL_START_GATE", start_gate_str.as_str()),
                ("FAKE_PI_EXIT_CODE", "1"),
                ("XDG_CACHE_HOME", cache_str.as_str()),
            ],
        );
        Self {
            adapter,
            dir,
            gate,
            start_gate,
        }
    }

    /// The next fake pi to start exits(1) before reading stdin.
    fn arm_start_failure(&self) {
        std::fs::write(&self.start_gate, b"fail\n").expect("arm start gate");
    }

    /// The next replay reaching an exit-gate marker exits pi with 1.
    fn arm_crash(&self) {
        std::fs::write(&self.gate, b"crash\n").expect("arm exit gate");
    }

    fn new_session(&mut self, extra: Value) -> String {
        let mut params = json!({"cwd": self.dir, "mcpServers": []});
        if let (Some(target), Some(extra)) = (params.as_object_mut(), extra.as_object()) {
            target.extend(extra.clone());
        }
        let frame = call(&mut self.adapter, 2, "session/new", params);
        frame["result"]["sessionId"]
            .as_str()
            .unwrap_or_else(|| panic!("session/new failed: {frame}"))
            .to_string()
    }

    fn turn(&mut self, id: u64, session: &str) -> (Vec<Value>, Value) {
        run_turn(&mut self.adapter, id, session, "hi")
    }
}

fn texts(updates: &[Value]) -> Vec<&str> {
    updates
        .iter()
        .filter(|u| u["update"]["sessionUpdate"] == json!("agent_message_chunk"))
        .map(|u| u["update"]["content"]["text"].as_str().unwrap_or_default())
        .collect()
}

/// The `_meta.piAcp.warning` of every `agent_message_chunk`, `Null` when
/// the chunk carries none.
fn markers(updates: &[Value]) -> Vec<&Value> {
    updates
        .iter()
        .filter(|u| u["update"]["sessionUpdate"] == json!("agent_message_chunk"))
        .map(|u| &u["update"]["_meta"]["piAcp"]["warning"])
        .collect()
}

fn stop_reason(response: &Value) -> &Value {
    &response["result"]["stopReason"]
}

fn stdio_server() -> Value {
    json!({"name": "fs", "command": "/bin/mcp-fs", "args": ["--root", "/w"], "env": [{"name": "K", "value": "V"}]})
}

fn flag_value(argv: &[String], flag: &str) -> Option<String> {
    let i = argv.iter().position(|a| a == flag)?;
    argv.get(i + 1).cloned()
}

#[test]
fn crash_mid_turn_ends_turn_then_respawns_with_same_flags() {
    let mut t = CrashTest::start("crash-respawn", "crash-resume.jsonl");
    let session = t.new_session(json!({
        "mcpServers": [stdio_server()],
        "_meta": {"piAcp": {"tools": ["read", "bash"], "title": "Crash"}},
    }));
    t.arm_crash();

    let (updates, response) = t.turn(3, &session);
    assert_eq!(texts(&updates), ["before crash", CRASH_NOTICE]);
    assert_eq!(markers(&updates), [&Value::Null, &json!("runtime_exited")]);
    assert!(updates.iter().all(|u| u["sessionId"] == json!(session)));
    assert_eq!(stop_reason(&response), &json!("end_turn"), "{response}");
    assert!(!t.gate.exists(), "the gate fired");

    // The bridge file vanished meanwhile: respawn writes it again.
    let first_args = logs_by_pid(&t.dir, "args-", ".log");
    assert_eq!(first_args.len(), 1);
    let argv: Vec<String> = serde_json::from_value(json_line(&first_args[0].1)).expect("argv");
    let bridge = PathBuf::from(flag_value(&argv, "-e").expect("-e flag"));
    std::fs::remove_file(&bridge).expect("remove bridge");

    let (updates, response) = t.turn(4, &session);
    assert_eq!(texts(&updates), ["before crash", "resumed reply"]);
    assert_eq!(stop_reason(&response), &json!("end_turn"), "{response}");
    assert!(bridge.is_file(), "bridge rewritten before respawn");

    let args = logs_by_pid(&t.dir, "args-", ".log");
    assert_eq!(args.len(), 2, "one respawn: {args:?}");
    assert_ne!(args[0].0, args[1].0);
    assert_eq!(args[0].1, args[1].1, "argv byte-equal");
    let envs = logs_by_pid(&t.dir, "env-", ".log");
    let servers: Vec<Value> = envs
        .iter()
        .map(|(_, env)| json_line(env)["PI_ACP_MCP_SERVERS"].clone())
        .collect();
    assert!(servers[0].is_string(), "{servers:?}");
    assert_eq!(servers[0], servers[1]);
}

#[test]
fn respawn_with_empty_conversation_reports_context_loss() {
    let mut t = CrashTest::start("crash-context", "crash-resume-empty.jsonl");
    let session = t.new_session(json!({}));
    t.arm_crash();
    let (updates, response) = t.turn(3, &session);
    assert_eq!(texts(&updates).last(), Some(&CRASH_NOTICE));
    assert_eq!(stop_reason(&response), &json!("end_turn"));

    let (updates, response) = t.turn(4, &session);
    assert_eq!(update_kinds(&updates)[0], "agent_message_chunk");
    assert_eq!(
        texts(&updates),
        [CONTEXT_LOSS_NOTICE, "before crash", "resumed reply"]
    );
    assert!(texts(&updates)[0].contains("context"));
    assert_eq!(
        markers(&updates),
        [&json!("context_lost"), &Value::Null, &Value::Null]
    );
    assert_eq!(stop_reason(&response), &json!("end_turn"));

    let stdin = logs_by_pid(&t.dir, "stdin-", ".log");
    assert_eq!(stdin.len(), 2);
    assert!(stdin[1].1.contains("\"get_state\""), "{}", stdin[1].1);
}

#[test]
fn no_zombie_after_crash_cycles() {
    let mut t = CrashTest::start("crash-zombie", "crash-resume.jsonl");
    let session = t.new_session(json!({}));
    for id in 3..6 {
        t.arm_crash();
        let (updates, response) = t.turn(id, &session);
        assert_eq!(texts(&updates).last(), Some(&CRASH_NOTICE), "turn {id}");
        assert_eq!(stop_reason(&response), &json!("end_turn"));
    }
    let (updates, response) = t.turn(6, &session);
    assert_eq!(texts(&updates), ["before crash", "resumed reply"]);
    assert_eq!(stop_reason(&response), &json!("end_turn"));

    let pids = logs_by_pid(&t.dir, "args-", ".log");
    assert_eq!(pids.len(), 4, "{pids:?}");
    for (pid, _) in pids {
        assert_not_zombie(pid);
    }
}

#[test]
fn close_during_turn_settles_prompt() {
    let dir = temp_dir("turn-close");
    let mut p = spawn_initialized(&dir, "turn-close.jsonl", &[]);
    let session = common::open_session(&mut p, 2, &dir);
    p.send_json(&request(3, "session/prompt", prompt_params(&session, "hi")));
    let first = p.next_frame();
    assert_eq!(
        first["params"]["update"]["content"]["text"],
        json!("streaming")
    );

    p.send_json(&request(4, "session/close", json!({"sessionId": session})));
    let mut responses = Vec::new();
    while responses.len() < 2 {
        let frame = p.next_frame();
        assert!(
            frame.get("method").is_none(),
            "no frame after close: {frame}"
        );
        responses.push(frame);
    }
    let prompt = responses
        .iter()
        .find(|f| f["id"] == json!(3))
        .expect("prompt response");
    let close = responses
        .iter()
        .find(|f| f["id"] == json!(4))
        .expect("close response");
    assert_eq!(stop_reason(prompt), &json!("end_turn"), "{prompt}");
    assert_eq!(close["result"], json!({}), "{close}");
    p.assert_no_frame_soon();

    let pid = common::sole_log_pid(&dir, "args-", ".log");
    wait_pid_gone(pid);
    let frame = call(
        &mut p,
        5,
        "session/prompt",
        prompt_params(&session, "again"),
    );
    assert_eq!(frame["error"]["code"], json!(-32002), "{frame}");
}

#[test]
fn respawn_failure_reports_runtime_error_then_retries() {
    let mut t = CrashTest::start("crash-respawn-fail", "crash-resume.jsonl");
    let session = t.new_session(json!({"_meta": {"piAcp": {"tools": ["read"]}}}));
    t.arm_crash();
    let (updates, response) = t.turn(3, &session);
    assert_eq!(texts(&updates).last(), Some(&CRASH_NOTICE));
    assert_eq!(stop_reason(&response), &json!("end_turn"));

    // The respawned pi dies at startup: the prompt fails, no turn runs.
    t.arm_start_failure();
    let failed = call(
        &mut t.adapter,
        4,
        "session/prompt",
        prompt_params(&session, "hi"),
    );
    assert_eq!(failed["error"]["code"], json!(-32005), "{failed}");
    assert!(!t.start_gate.exists(), "the start gate fired");
    t.adapter.assert_no_frame_soon();

    // The session stayed idle: the next prompt respawns again and runs.
    let (updates, response) = t.turn(5, &session);
    assert_eq!(texts(&updates), ["before crash", "resumed reply"]);
    assert_eq!(stop_reason(&response), &json!("end_turn"), "{response}");

    let args = logs_by_pid(&t.dir, "args-", ".log");
    assert_eq!(args.len(), 3, "original, failed and retried pi: {args:?}");
    assert!(
        args.iter().all(|(_, argv)| argv == &args[0].1),
        "argv byte-equal"
    );
    let stdin = logs_by_pid(&t.dir, "stdin-", ".log");
    let served = stdin
        .iter()
        .filter(|(_, log)| log.contains("\"prompt\""))
        .count();
    assert_eq!(served, 2, "the failed pi never got a prompt: {stdin:?}");
    for (pid, _) in args {
        assert_not_zombie(pid);
    }
}

/// `ps` stat for `pid` is empty (reaped) or not a zombie.
fn assert_not_zombie(pid: u32) {
    let out = Command::new("/bin/ps")
        .args(["-o", "stat=", "-p", &pid.to_string()])
        .output()
        .expect("run ps");
    let stat = String::from_utf8_lossy(&out.stdout).trim().to_string();
    assert!(!stat.starts_with('Z'), "pid {pid} is a zombie ({stat})");
}

#[test]
fn pig_respawn_writes_fresh_server_file() {
    let dir = temp_dir("pig-respawn-file");
    let gate = dir.join("crash.gate");
    let gate_str = gate.display().to_string();
    let cache = dir.join("cache").display().to_string();
    let mut adapter = common::spawn_pig(
        &dir,
        "crash-resume.jsonl",
        &[
            ("FAKE_PI_EXIT_GATE", gate_str.as_str()),
            ("FAKE_PI_EXIT_CODE", "1"),
            ("XDG_CACHE_HOME", cache.as_str()),
            ("PI_ACP_PIG_BRIDGE", common::FAKE_PI_BIN),
        ],
    );
    let created = call(
        &mut adapter,
        2,
        "session/new",
        json!({"cwd": dir, "mcpServers": [stdio_server()]}),
    );
    let session = created["result"]["sessionId"]
        .as_str()
        .expect("id")
        .to_string();
    std::fs::write(&gate, b"crash\n").expect("arm exit gate");
    let (updates, _) = run_turn(&mut adapter, 3, &session, "hi");
    assert_eq!(texts(&updates).last(), Some(&CRASH_NOTICE));
    let (updates, response) = run_turn(&mut adapter, 4, &session, "hi");
    assert_eq!(texts(&updates), ["before crash", "resumed reply"]);
    assert_eq!(stop_reason(&response), &json!("end_turn"), "{response}");

    let reports: Vec<Value> = logs_by_pid(&dir, "servers-file-", ".log")
        .iter()
        .map(|(_, log)| json_line(log))
        .collect();
    assert_eq!(reports.len(), 2, "{reports:?}");
    let old = PathBuf::from(reports[0]["path"].as_str().expect("old path"));
    let new = PathBuf::from(reports[1]["path"].as_str().expect("new path"));
    assert_ne!(old, new);
    assert_eq!(reports[1]["exists"], json!(true), "{}", reports[1]);
    assert!(
        !old.parent().expect("dir").exists(),
        "old directory is gone"
    );
    assert!(new.exists());
}
