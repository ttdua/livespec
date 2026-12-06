//! Black-box tests for the stdio transport: the real `pi-acp` binary.

mod common;

use common::{ADAPTER_BIN, AdapterProcess, request};
use serde_json::json;
use std::process::Command;

#[test]
fn version_flag_prints_version_without_stdin() {
    let out = Command::new(ADAPTER_BIN)
        .arg("--version")
        .env_clear()
        .stdin(std::process::Stdio::null())
        .output()
        .expect("run pi-acp --version");
    assert_eq!(
        String::from_utf8_lossy(&out.stdout),
        format!("pi-acp {}\n", env!("CARGO_PKG_VERSION"))
    );
    assert_eq!(out.status.code(), Some(0));
}

#[test]
fn malformed_frame_gets_parse_error_and_loop_continues() {
    let mut adapter = AdapterProcess::spawn(&[]);
    adapter.send("not json");
    adapter.send_json(&request(2, "nope", json!({})));

    let first = adapter.next_frame();
    assert_eq!(first["error"]["code"], json!(-32700));
    assert_eq!(first["id"], json!(null));

    let second = adapter.next_frame();
    assert_eq!(second["id"], json!(2));
    assert_eq!(second["error"]["code"], json!(-32601));
}

#[test]
fn stdin_eof_exits_zero() {
    let mut adapter = AdapterProcess::spawn(&[]);
    adapter.close_stdin();
    assert_eq!(adapter.wait_exit().code(), Some(0));
}

#[test]
fn unknown_argument_prints_usage_and_exits_two() {
    let out = Command::new(ADAPTER_BIN)
        .arg("--bogus")
        .env_clear()
        .output()
        .expect("run pi-acp --bogus");
    assert_eq!(out.status.code(), Some(2));
    assert!(out.stdout.is_empty(), "stdout carries frames only");
    assert!(String::from_utf8_lossy(&out.stderr).contains("Usage"));
}
