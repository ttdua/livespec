//! Opt-in end-to-end test against the real `pi` on PATH.
//!
//! Skipped unless `PI_ACP_REAL_PI=1`; also `#[ignore]`d so a plain
//! `cargo test` never calls a model:
//! `PI_ACP_REAL_PI=1 cargo test -p pi-acp --test real_pi -- --ignored`.

mod common;

use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use common::{AdapterProcess, call, initialize, request, temp_dir};
use serde_json::{Value, json};

const TURN_TIMEOUT: Duration = Duration::from_secs(180);

fn which_pi() -> Option<PathBuf> {
    let out = Command::new("/usr/bin/which").arg("pi").output().ok()?;
    let path = String::from_utf8(out.stdout).ok()?;
    let path = path.trim();
    (!path.is_empty()).then(|| PathBuf::from(path))
}

/// Read frames until the response to `id`; each frame gets `TURN_TIMEOUT`.
fn collect_turn(p: &AdapterProcess, id: u64) -> (Vec<Value>, Value) {
    let mut before = Vec::new();
    loop {
        let frame = p.next_frame_within(TURN_TIMEOUT);
        if frame.get("id") == Some(&json!(id)) && frame.get("method").is_none() {
            return (before, frame);
        }
        before.push(frame);
    }
}

#[test]
#[ignore = "calls a real model; run with PI_ACP_REAL_PI=1 and --ignored"]
fn mcp_server_tool_is_called_by_real_pi() {
    if std::env::var("PI_ACP_REAL_PI").as_deref() != Ok("1") {
        eprintln!("skipped: set PI_ACP_REAL_PI=1 to run");
        return;
    }
    let pi = which_pi().expect("pi on PATH");
    let dir = temp_dir("real-pi");
    let log = dir.join("stub.log");
    let stub = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/support/stub_mcp_server.ts");
    let bun = Command::new("/usr/bin/which")
        .arg("bun")
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .expect("bun on PATH");
    let home = std::env::var("HOME").expect("HOME");
    let path = std::env::var("PATH").expect("PATH");
    let user = std::env::var("USER").unwrap_or_default();

    // The real pi needs its own config (HOME), PATH for node/bun and USER (credential lookup).
    let mut p = AdapterProcess::spawn(&[
        ("PI_ACP_PI_BIN", pi.to_str().expect("utf-8 path")),
        ("HOME", &home),
        ("USER", &user),
        ("PATH", &path),
    ]);
    initialize(&mut p);

    let session = call(
        &mut p,
        2,
        "session/new",
        json!({
            "cwd": dir,
            "mcpServers": [{
                "name": "stub",
                "command": bun,
                "args": [stub],
                "env": [{"name": "STUB_LOG", "value": log}],
            }],
            "_meta": {"piAcp": {"tools": ["mcp__stub__*"]}},
        }),
    );
    let session_id = session["result"]["sessionId"]
        .as_str()
        .unwrap_or_else(|| panic!("session/new failed: {session}"))
        .to_string();

    p.send_json(&request(
        3,
        "session/prompt",
        common::prompt_params(&session_id, "Call the echo tool with text \"hi\"."),
    ));
    let (frames, response) = collect_turn(&p, 3);
    assert!(
        response.get("result").is_some(),
        "prompt failed: {response}"
    );

    let called = std::fs::read_to_string(&log).unwrap_or_default();
    assert!(called.contains("tools/call"), "stub log: {called:?}");
    let streamed = frames.iter().any(|f| {
        let update = &f["params"]["update"];
        update["sessionUpdate"] == json!("tool_call")
            && update["title"]
                .as_str()
                .is_some_and(|t| t.contains("mcp__stub__echo"))
    });
    assert!(
        streamed,
        "no tool_call titled mcp__stub__echo in {frames:#?}"
    );
}

#[test]
#[ignore = "calls a real model; run with PI_ACP_REAL_PI=1 and --ignored"]
fn steer_reaches_a_running_real_pi_turn() {
    if std::env::var("PI_ACP_REAL_PI").as_deref() != Ok("1") {
        eprintln!("skipped: set PI_ACP_REAL_PI=1 to run");
        return;
    }
    let pi = which_pi().expect("pi on PATH");
    let dir = temp_dir("real-pi-steer");
    let home = std::env::var("HOME").expect("HOME");
    let path = std::env::var("PATH").expect("PATH");
    let user = std::env::var("USER").unwrap_or_default();

    let mut p = AdapterProcess::spawn(&[
        ("PI_ACP_PI_BIN", pi.to_str().expect("utf-8 path")),
        ("HOME", &home),
        ("USER", &user),
        ("PATH", &path),
    ]);
    initialize(&mut p);

    let session = call(
        &mut p,
        2,
        "session/new",
        json!({
            "cwd": dir,
            "mcpServers": [],
            "_meta": {"piAcp": {"tools": ["bash"]}},
        }),
    );
    let session_id = session["result"]["sessionId"]
        .as_str()
        .unwrap_or_else(|| panic!("session/new failed: {session}"))
        .to_string();

    p.send_json(&request(
        3,
        "session/prompt",
        common::prompt_params(
            &session_id,
            "Run the shell command `sleep 8 && echo first`, then tell me what it printed.",
        ),
    ));
    let mut frames = Vec::new();
    loop {
        let frame = p.next_frame_within(TURN_TIMEOUT);
        assert!(
            frame.get("id") != Some(&json!(3)),
            "turn ended before the tool call: {frame}"
        );
        let is_tool_call = frame["params"]["update"]["sessionUpdate"] == json!("tool_call");
        frames.push(frame);
        if is_tool_call {
            break;
        }
    }
    std::thread::sleep(Duration::from_secs(2));
    p.send_json(&request(
        4,
        "_session/steering",
        json!({
            "sessionId": session_id,
            "prompt": [{"type": "text", "text": "Also say the word BANANA in your final answer."}],
        }),
    ));
    let (before_steer, steered) = collect_turn(&p, 4);
    frames.extend(before_steer);
    assert_eq!(
        steered["result"],
        json!({"outcome": "injected"}),
        "{steered}"
    );

    let (rest, done) = collect_turn(&p, 3);
    frames.extend(rest);
    assert_eq!(done["result"]["stopReason"], json!("end_turn"), "{done}");
    let text: String = frames
        .iter()
        .filter(|f| f["params"]["update"]["sessionUpdate"] == json!("agent_message_chunk"))
        .filter_map(|f| f["params"]["update"]["content"]["text"].as_str())
        .collect();
    assert!(
        text.to_uppercase().contains("BANANA"),
        "final answer: {text:?}"
    );
}

/// Absolute path of `name` on `path_var`, if any.
fn find_on(path_var: &str, name: &str) -> Option<PathBuf> {
    std::env::split_paths(path_var)
        .map(|dir| dir.join(name))
        .find(|candidate| candidate.is_file())
}

#[test]
#[ignore = "calls a real model; run with PI_ACP_REAL_PIG=1 and --ignored"]
fn real_pig_mcp_tool_without_node() {
    if std::env::var("PI_ACP_REAL_PIG").as_deref() != Ok("1") {
        eprintln!("skipped: set PI_ACP_REAL_PIG=1 to run");
        return;
    }
    let path = std::env::var("PATH").expect("PATH");
    let pig = std::env::var("PI_ACP_PIG_BIN")
        .map(PathBuf::from)
        .ok()
        .or_else(|| find_on(&path, "pig"))
        .expect("pig via PI_ACP_PIG_BIN or PATH");
    let bridge = std::env::var("PI_ACP_PIG_BRIDGE").expect("PI_ACP_PIG_BRIDGE");
    // Resolve bun before filtering PATH: the stub needs it, PiG must not see node.
    let bun = find_on(&path, "bun").expect("bun on PATH");
    let without_node =
        std::env::join_paths(std::env::split_paths(&path).filter(|dir| !dir.join("node").exists()))
            .expect("join PATH");
    let without_node = without_node.to_string_lossy().into_owned();
    let dir = temp_dir("real-pig");
    let log = dir.join("stub.log");
    let stub = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/support/stub_mcp_server.ts");
    let home = std::env::var("HOME").expect("HOME");
    let user = std::env::var("USER").unwrap_or_default();

    let mut p = AdapterProcess::spawn_with_args(
        &["--runtime", "pig"],
        &[
            ("PI_ACP_PIG_BIN", pig.to_str().expect("utf-8 path")),
            ("PI_ACP_PIG_BRIDGE", bridge.as_str()),
            ("HOME", &home),
            ("USER", &user),
            ("PATH", &without_node),
        ],
    );
    initialize(&mut p);

    let session = call(
        &mut p,
        2,
        "session/new",
        json!({
            "cwd": dir,
            "mcpServers": [{
                "name": "stub",
                "command": bun,
                "args": [stub],
                "env": [{"name": "STUB_LOG", "value": log}],
            }],
            "_meta": {"piAcp": {"tools": ["mcp__stub__*"]}},
        }),
    );
    let session_id = session["result"]["sessionId"]
        .as_str()
        .unwrap_or_else(|| panic!("session/new failed: {session}"))
        .to_string();

    p.send_json(&request(
        3,
        "session/prompt",
        common::prompt_params(&session_id, "Call the echo tool with text \"hi\"."),
    ));
    let (frames, response) = collect_turn(&p, 3);
    assert!(
        response.get("result").is_some(),
        "prompt failed: {response}"
    );
    let called = std::fs::read_to_string(&log).unwrap_or_default();
    assert!(called.contains("tools/call"), "stub log: {called:?}");
    let streamed = frames.iter().any(|f| {
        let update = &f["params"]["update"];
        update["sessionUpdate"] == json!("tool_call")
            && update["title"]
                .as_str()
                .is_some_and(|t| t.contains("mcp__stub__echo"))
    });
    assert!(
        streamed,
        "no tool_call titled mcp__stub__echo in {frames:#?}"
    );
}
