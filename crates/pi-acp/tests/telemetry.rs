//! Black-box telemetry tests: the real adapter on fake pi, sending to a
//! fake Sentry ingest. Each test closes stdin and waits for exit so the
//! telemetry guard flushes before asserting.

mod common;

use common::ingest::FakeIngest;
use common::{
    AdapterProcess, frames_until_response, json_line, open_session, request, sole_log,
    spawn_initialized, temp_dir,
};
use serde_json::{Value, json};

const TRACE: &str = "4bf92f3577b34da6a3ce929d0e0e4736";
const PARENT: &str = "00f067aa0ba902b7";
const TOOL_FIXTURE: &str = "turn-bash-tool.jsonl";

fn telemetry_env(ingest: &FakeIngest) -> Vec<(String, String)> {
    vec![
        ("PI_ACP_SENTRY_DSN".into(), ingest.dsn()),
        ("PI_ACP_SENTRY_ENVIRONMENT".into(), "test".into()),
        ("PI_ACP_SENTRY_TRACES_SAMPLE_RATE".into(), "1".into()),
        ("PI_ACP_SENTRY_LOGS".into(), "true".into()),
    ]
}

fn refs(pairs: &[(String, String)]) -> Vec<(&str, &str)> {
    pairs
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect()
}

/// Send one prompt with `meta` and return its response.
fn prompt(
    p: &mut AdapterProcess,
    id: u64,
    session: &str,
    text: &str,
    meta: Option<Value>,
) -> Value {
    let mut params = json!({"sessionId": session, "prompt": [{"type": "text", "text": text}]});
    if let Some(meta) = meta {
        params["_meta"] = meta;
    }
    p.send_json(&request(id, "session/prompt", params));
    frames_until_response(p, id).1
}

fn trace_meta(sentry_trace: &str) -> Value {
    json!({"sentry-trace": sentry_trace, "baggage": "sentry-environment=test"})
}

/// Close stdin and wait for a clean exit (flushes telemetry).
fn finish(p: &mut AdapterProcess) {
    p.close_stdin();
    assert!(p.wait_exit().success(), "stderr: {}", p.stderr_text());
}

fn turn_transactions(ingest: &FakeIngest) -> Vec<Value> {
    ingest
        .items_of("transaction")
        .into_iter()
        .filter(|t| t["contexts"]["trace"]["op"] == "acp.turn")
        .collect()
}

#[test]
fn no_dsn_sends_nothing() {
    let ingest = FakeIngest::start();
    let dir = temp_dir("telemetry-off");
    let mut p = spawn_initialized(&dir, TOOL_FIXTURE, &[]);
    let session = open_session(&mut p, 2, &dir);
    let meta = trace_meta(&format!("{TRACE}-{PARENT}-1"));
    let response = prompt(&mut p, 3, &session, "hi", Some(meta));
    assert_eq!(response["result"]["stopReason"], "end_turn", "{response}");
    finish(&mut p);
    assert!(ingest.requests().is_empty(), "{:?}", ingest.requests());
}

#[test]
fn turn_continues_the_daemon_trace() {
    let ingest = FakeIngest::start();
    let dir = temp_dir("telemetry-trace");
    let env = telemetry_env(&ingest);
    let mut p = spawn_initialized(&dir, TOOL_FIXTURE, &refs(&env));
    let session = open_session(&mut p, 2, &dir);
    let meta = trace_meta(&format!("{TRACE}-{PARENT}-1"));
    let response = prompt(&mut p, 3, &session, "list files", Some(meta));
    assert_eq!(response["result"]["stopReason"], "end_turn", "{response}");
    finish(&mut p);

    let turns = turn_transactions(&ingest);
    assert_eq!(turns.len(), 1, "items: {:?}", ingest.items());
    let turn = &turns[0];
    assert_eq!(turn["contexts"]["trace"]["trace_id"], TRACE);
    assert_eq!(turn["contexts"]["trace"]["parent_span_id"], PARENT);
    assert_eq!(turn["contexts"]["trace"]["status"], "ok");
    assert_eq!(turn["tags"]["service"], "pi-acp");
    assert_eq!(turn["environment"], "test");
    let tools: Vec<&Value> = turn["spans"]
        .as_array()
        .expect("spans")
        .iter()
        .filter(|s| s["op"] == "acp.tool")
        .collect();
    assert_eq!(tools.len(), 1, "{turn}");
    assert_eq!(tools[0]["description"], "bash");
    assert_eq!(tools[0]["trace_id"], TRACE);
    assert_eq!(tools[0]["status"], "ok");
    // Nothing the prompt or tool produced leaves the process.
    let sent = serde_json::to_string(
        &ingest
            .items()
            .iter()
            .map(|i| &i.payload)
            .collect::<Vec<_>>(),
    )
    .expect("items serialize");
    for secret in ["list files", "ls -la", "total 48"] {
        assert!(!sent.contains(secret), "{secret:?} sent");
    }
}

#[test]
fn panic_under_the_turn_trace() {
    let ingest = FakeIngest::start();
    let dir = temp_dir("telemetry-panic");
    let mut env = telemetry_env(&ingest);
    env.push(("PI_ACP_TEST_PANIC_ON_PROMPT".into(), "1".into()));
    let mut p = spawn_initialized(&dir, TOOL_FIXTURE, &refs(&env));
    let session = open_session(&mut p, 2, &dir);
    let meta = trace_meta(&format!("{TRACE}-{PARENT}-1"));
    let response = prompt(&mut p, 3, &session, "__panic__", Some(meta));
    assert_eq!(response["error"]["code"], -32603, "{response}");
    // The adapter keeps serving: the session is free for the next turn.
    let response = prompt(&mut p, 4, &session, "hi", None);
    assert_eq!(response["result"]["stopReason"], "end_turn", "{response}");
    finish(&mut p);

    let events = ingest.items_of("event");
    let panic = events
        .iter()
        .find(|e| e["exception"]["values"][0]["mechanism"]["type"] == "panic")
        .unwrap_or_else(|| panic!("no panic event in {events:?}"));
    assert_eq!(panic["contexts"]["trace"]["trace_id"], TRACE);
    assert_eq!(panic["tags"]["service"], "pi-acp");
}

#[test]
fn malformed_sentry_trace_starts_a_new_trace() {
    let ingest = FakeIngest::start();
    let dir = temp_dir("telemetry-malformed");
    let env = telemetry_env(&ingest);
    let mut p = spawn_initialized(&dir, TOOL_FIXTURE, &refs(&env));
    let session = open_session(&mut p, 2, &dir);
    let response = prompt(
        &mut p,
        3,
        &session,
        "hi",
        Some(trace_meta(&format!("{TRACE}-zz"))),
    );
    assert_eq!(response["result"]["stopReason"], "end_turn", "{response}");
    finish(&mut p);

    let turns = turn_transactions(&ingest);
    assert_eq!(turns.len(), 1, "items: {:?}", ingest.items());
    let trace_id = turns[0]["contexts"]["trace"]["trace_id"]
        .as_str()
        .expect("trace id");
    assert_ne!(trace_id, TRACE);
    assert_eq!(trace_id.len(), 32);
}

#[test]
fn pi_does_not_see_the_dsn() {
    let ingest = FakeIngest::start();
    let dir = temp_dir("telemetry-pi-env");
    let mut env = telemetry_env(&ingest);
    env.push(("PI_ACP_SENTRY_RELEASE".into(), "0.3.0".into()));
    let mut p = spawn_initialized(&dir, TOOL_FIXTURE, &refs(&env));
    open_session(&mut p, 2, &dir);
    finish(&mut p);
    let pi_env = json_line(&sole_log(&dir, "env-", ".log"));
    let keys: Vec<&String> = pi_env.as_object().expect("env object").keys().collect();
    assert!(
        keys.iter().any(|k| *k == "PI_ACP_PI_BIN"),
        "env log incomplete: {keys:?}"
    );
    assert!(
        keys.iter().all(|k| !k.starts_with("PI_ACP_SENTRY_")),
        "pi saw {keys:?}"
    );
}

#[test]
fn invalid_sample_rate_disables_telemetry() {
    let ingest = FakeIngest::start();
    let dir = temp_dir("telemetry-invalid");
    let dsn = ingest.dsn();
    // `spawn_initialized` asserts that `initialize` is answered.
    let mut p = spawn_initialized(
        &dir,
        TOOL_FIXTURE,
        &[
            ("PI_ACP_SENTRY_DSN", dsn.as_str()),
            ("PI_ACP_SENTRY_TRACES_SAMPLE_RATE", "2"),
        ],
    );
    let session = open_session(&mut p, 2, &dir);
    let response = prompt(&mut p, 3, &session, "hi", None);
    assert_eq!(response["result"]["stopReason"], "end_turn", "{response}");
    finish(&mut p);
    let stderr = p.stderr_text();
    let lines: Vec<&str> = stderr.lines().filter(|l| l.contains("telemetry")).collect();
    assert_eq!(
        lines,
        ["pi-acp: telemetry disabled: invalid PI_ACP_SENTRY_TRACES_SAMPLE_RATE"]
    );
    assert!(ingest.requests().is_empty(), "{:?}", ingest.requests());
}
