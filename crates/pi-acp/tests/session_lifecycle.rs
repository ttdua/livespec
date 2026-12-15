//! Black-box tests: `session/resume` across adapter restarts and
//! `session/close`.

mod common;

use common::{
    call, has_log, json_line, logs_by_pid, sole_log, sole_log_pid, spawn_initialized, temp_dir,
    wait_pid_gone,
};
use serde_json::{Value, json};

fn session_id_flag(argv_line: &str) -> String {
    let argv: Vec<String> = serde_json::from_value(json_line(argv_line)).expect("argv");
    let i = argv
        .iter()
        .position(|a| a == "--session-id")
        .expect("--session-id");
    argv[i + 1].clone()
}

#[test]
fn resume_after_adapter_restart_spawns_same_session_id() {
    let dir_a = temp_dir("resume-a");
    let mut a = spawn_initialized(&dir_a, "session-basic.jsonl", &[]);
    let created = call(
        &mut a,
        2,
        "session/new",
        json!({"cwd": dir_a, "mcpServers": []}),
    );
    let session_id = created["result"]["sessionId"]
        .as_str()
        .expect("sessionId")
        .to_string();
    a.close_stdin();
    a.wait_exit();

    let dir_b = temp_dir("resume-b");
    let mut b = spawn_initialized(&dir_b, "session-resume-existing.jsonl", &[]);
    let resumed = call(
        &mut b,
        2,
        "session/resume",
        json!({"sessionId": session_id, "cwd": dir_a, "mcpServers": []}),
    );
    assert!(resumed["result"]["configOptions"].is_array(), "{resumed}");
    assert_eq!(
        session_id_flag(&sole_log(&dir_b, "args-", ".log")),
        session_id
    );
    let cwd = sole_log(&dir_b, "cwd-", ".log");
    assert_eq!(
        std::path::Path::new(cwd.trim()).canonicalize().unwrap(),
        dir_a.canonicalize().unwrap()
    );

    // The resumed session is live: config changes reach it.
    let set = call(
        &mut b,
        3,
        "session/set_config_option",
        json!({"sessionId": session_id, "configId": "thinkingLevel", "value": "high"}),
    );
    assert!(set.get("result").is_some(), "{set}");
}

#[test]
fn resume_unknown_session_is_not_found() {
    let dir = temp_dir("resume-unknown");
    let mut p = spawn_initialized(&dir, "session-resume-empty.jsonl", &[]);
    let frame = call(
        &mut p,
        2,
        "session/resume",
        json!({"sessionId": "11111111-2222-4333-8444-555555555555", "cwd": dir, "mcpServers": []}),
    );
    assert_eq!(frame["error"]["code"], json!(-32002), "{frame}");
    assert_eq!(
        frame["error"]["data"]["sessionId"],
        json!("11111111-2222-4333-8444-555555555555")
    );
    wait_pid_gone(sole_log_pid(&dir, "args-", ".log"));

    // Nothing was registered under that id.
    let prompt = call(
        &mut p,
        3,
        "session/set_config_option",
        json!({"sessionId": "11111111-2222-4333-8444-555555555555", "configId": "thinkingLevel", "value": "high"}),
    );
    assert_eq!(prompt["error"]["code"], json!(-32002), "{prompt}");
}

#[test]
fn resume_of_live_session_respawns_without_message_check() {
    // session-basic reports messageCount 0: the session was never
    // prompted, but this adapter knows it exists.
    let dir = temp_dir("resume-live");
    let mut p = spawn_initialized(&dir, "session-basic.jsonl", &[]);
    let created = call(
        &mut p,
        2,
        "session/new",
        json!({"cwd": dir, "mcpServers": []}),
    );
    let session_id = created["result"]["sessionId"]
        .as_str()
        .expect("sessionId")
        .to_string();
    let first_pid = sole_log_pid(&dir, "args-", ".log");

    let resumed = call(
        &mut p,
        3,
        "session/resume",
        json!({"sessionId": session_id, "cwd": dir, "mcpServers": []}),
    );
    assert!(resumed["result"]["configOptions"].is_array(), "{resumed}");
    wait_pid_gone(first_pid);

    let logs = logs_by_pid(&dir, "args-", ".log");
    assert_eq!(logs.len(), 2, "{logs:?}");
    let (second_pid, second_argv) = logs
        .iter()
        .find(|(pid, _)| *pid != first_pid)
        .expect("a new pid");
    assert_ne!(*second_pid, first_pid);
    assert_eq!(session_id_flag(second_argv), session_id);
}

#[test]
fn resume_rejects_relative_cwd_without_spawn() {
    let dir = temp_dir("resume-relative");
    let mut p = spawn_initialized(&dir, "session-resume-existing.jsonl", &[]);
    let frame = call(
        &mut p,
        2,
        "session/resume",
        json!({"sessionId": "s", "cwd": "rel", "mcpServers": []}),
    );
    assert_eq!(frame["error"]["code"], json!(-32602), "{frame}");
    assert!(logs_by_pid(&dir, "args-", ".log").is_empty());
}

#[test]
fn close_terminates_pi_and_forgets_session() {
    let dir = temp_dir("close");
    let mut p = spawn_initialized(&dir, "session-basic.jsonl", &[]);
    let created = call(
        &mut p,
        2,
        "session/new",
        json!({"cwd": dir, "mcpServers": []}),
    );
    let session_id = created["result"]["sessionId"].clone();
    let pid = sole_log_pid(&dir, "args-", ".log");

    let closed = call(&mut p, 3, "session/close", json!({"sessionId": session_id}));
    assert_eq!(closed["result"], json!({}), "{closed}");
    wait_pid_gone(pid);

    let prompt = call(
        &mut p,
        4,
        "session/prompt",
        json!({"sessionId": session_id, "prompt": [{"type": "text", "text": "hi"}]}),
    );
    assert_eq!(prompt["error"]["code"], json!(-32002), "{prompt}");
    assert_eq!(prompt["error"]["data"], json!({"sessionId": session_id}));

    let again = call(&mut p, 5, "session/close", json!({"sessionId": session_id}));
    assert_eq!(again["error"]["code"], json!(-32002), "{again}");
}

#[test]
fn unknown_session_everywhere_is_not_found() {
    let dir = temp_dir("unknown-everywhere");
    let mut p = spawn_initialized(&dir, "session-basic.jsonl", &[]);
    for (id, method, params) in [
        (2, "session/close", json!({"sessionId": "nope"})),
        (
            3,
            "session/set_config_option",
            json!({"sessionId": "nope", "configId": "model", "value": "a/b"}),
        ),
        (
            4,
            "session/prompt",
            json!({"sessionId": "nope", "prompt": []}),
        ),
    ] {
        let frame: Value = call(&mut p, id, method, params);
        assert_eq!(frame["error"]["code"], json!(-32002), "{method}: {frame}");
        assert_eq!(frame["error"]["data"], json!({"sessionId": "nope"}));
    }
}

#[test]
fn resume_with_id_pi_would_reject_is_invalid_params() {
    for id in ["-lead", "trail.", "has space", "a/b", ""] {
        let dir = temp_dir("resume-bad-id");
        let mut p = spawn_initialized(&dir, "session-resume-empty.jsonl", &[]);
        let frame = call(
            &mut p,
            2,
            "session/resume",
            json!({"sessionId": id, "cwd": dir, "mcpServers": []}),
        );
        assert_eq!(frame["error"]["code"], json!(-32602), "{id}: {frame}");
        assert!(!has_log(&dir, "args-"), "{id}");
    }
}

fn pig_stdio_server() -> Value {
    json!({"name": "fs", "command": "/bin/mcp-fs", "args": [], "env": []})
}

/// Pig adapter on the fake with a private cache and a stand-in bridge.
fn pig_adapter(dir: &std::path::Path, fixture: &str) -> common::AdapterProcess {
    let cache = dir.join("cache").display().to_string();
    common::spawn_pig(
        dir,
        fixture,
        &[
            ("XDG_CACHE_HOME", cache.as_str()),
            ("PI_ACP_PIG_BRIDGE", common::FAKE_PI_BIN),
        ],
    )
}

/// `(pid, report)` of every server-file report, by pid.
fn file_reports(dir: &std::path::Path) -> Vec<(u32, Value)> {
    logs_by_pid(dir, "servers-file-", ".log")
        .into_iter()
        .map(|(pid, log)| (pid, json_line(&log)))
        .collect()
}

fn report_path(report: &Value) -> std::path::PathBuf {
    std::path::PathBuf::from(report["path"].as_str().expect("server file path"))
}

#[test]
fn pig_resume_bridge_missing() {
    let dir = temp_dir("pig-resume-missing");
    let cache = dir.join("cache").display().to_string();
    let missing = dir.join("nope").display().to_string();
    let mut p = common::spawn_pig(
        &dir,
        "session-resume-existing.jsonl",
        &[
            ("XDG_CACHE_HOME", cache.as_str()),
            ("PI_ACP_PIG_BRIDGE", missing.as_str()),
        ],
    );
    let frame = call(
        &mut p,
        2,
        "session/resume",
        json!({"sessionId": "S1", "cwd": dir, "mcpServers": [pig_stdio_server()]}),
    );
    assert_eq!(frame["error"]["code"], json!(-32005), "{frame}");
    assert!(!has_log(&dir, "args-"));
}

#[test]
fn pig_resume_writes_fresh_server_file() {
    let dir = temp_dir("pig-resume-fresh");
    let mut p = pig_adapter(&dir, "session-resume-existing.jsonl");
    let params =
        |id: &str| json!({"sessionId": id, "cwd": dir, "mcpServers": [pig_stdio_server()]});
    let first = call(&mut p, 2, "session/resume", params("S1"));
    assert!(first.get("result").is_some(), "{first}");
    let closed = call(&mut p, 3, "session/close", json!({"sessionId": "S1"}));
    assert_eq!(closed["result"], json!({}), "{closed}");
    let second = call(&mut p, 4, "session/resume", params("S1"));
    assert!(second.get("result").is_some(), "{second}");

    let reports = file_reports(&dir);
    assert_eq!(reports.len(), 2, "{reports:?}");
    assert_ne!(report_path(&reports[0].1), report_path(&reports[1].1));
    for (_, report) in &reports {
        assert_eq!(report["exists"], json!(true), "{report}");
    }
}

#[test]
fn pig_close_removes_server_file() {
    let dir = temp_dir("pig-close-file");
    let mut p = pig_adapter(&dir, "session-basic.jsonl");
    let created = call(
        &mut p,
        2,
        "session/new",
        json!({"cwd": dir, "mcpServers": [pig_stdio_server()]}),
    );
    let session_id = created["result"]["sessionId"].clone();
    let report = file_reports(&dir).remove(0).1;
    let path = report_path(&report);
    assert_eq!(report["exists"], json!(true), "{report}");
    assert!(
        path.exists(),
        "fake pi never deletes it, adapter owns cleanup"
    );

    let closed = call(&mut p, 3, "session/close", json!({"sessionId": session_id}));
    assert_eq!(closed["result"], json!({}), "{closed}");
    assert!(!path.exists());
    assert!(!path.parent().expect("dir").exists());
}
