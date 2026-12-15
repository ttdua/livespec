mod common;

use common::{AdapterProcess, FAKE_PI_BIN, initialize_params, request};
use serde_json::{Value, json};

fn init(env: &[(&str, &str)]) -> Value {
    let mut p = AdapterProcess::spawn(env);
    p.send_json(&request(1, "initialize", initialize_params()));
    p.next_frame()
}

#[test]
fn initialize_advertises_capabilities_with_supported_pi() {
    let frame = init(&[("PI_ACP_PI_BIN", FAKE_PI_BIN), ("FAKE_PI_VERSION", "1.8.0")]);
    assert_eq!(frame["id"], json!(1));
    assert_eq!(
        frame["result"],
        json!({
            "protocolVersion": 1,
            "agentCapabilities": {
                "loadSession": false,
                "promptCapabilities": {},
                "mcpCapabilities": {"http": true, "sse": false},
                "sessionCapabilities": {"resume": {}, "close": {}},
            },
            "agentInfo": {"name": "pi-acp", "version": env!("CARGO_PKG_VERSION")},
            "authMethods": [],
            "_meta": {"steering": {"supported": true}},
        })
    );
}

#[test]
fn initialize_answers_one_for_other_protocol_versions() {
    let mut p = AdapterProcess::spawn(&[("PI_ACP_PI_BIN", FAKE_PI_BIN)]);
    p.send_json(&request(1, "initialize", json!({"protocolVersion": 7})));
    assert_eq!(p.next_frame()["result"]["protocolVersion"], json!(1));
}

#[test]
fn initialize_fails_when_pi_missing() {
    let frame = init(&[]);
    assert_eq!(frame["error"]["code"], json!(-32001));
    let msg = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(msg.contains("PI_ACP_PI_BIN"), "{msg}");
    assert!(
        msg.contains("npm install -g @earendil-works/pi-coding-agent"),
        "{msg}"
    );
}

#[test]
fn initialize_fails_when_pi_too_old() {
    let frame = init(&[("PI_ACP_PI_BIN", FAKE_PI_BIN), ("FAKE_PI_VERSION", "1.0.3")]);
    assert_eq!(frame["error"]["code"], json!(-32004));
    let msg = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(msg.contains("1.0.4") && msg.contains("1.0.3"), "{msg}");
}

#[test]
fn initialize_fails_when_version_unparseable() {
    let frame = init(&[
        ("PI_ACP_PI_BIN", FAKE_PI_BIN),
        ("FAKE_PI_VERSION", "banana"),
    ]);
    assert_eq!(frame["error"]["code"], json!(-32004));
    let msg = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(msg.contains("banana"), "{msg}");
}

#[test]
fn initialize_advertises_steering() {
    let frame = init(&[("PI_ACP_PI_BIN", FAKE_PI_BIN), ("FAKE_PI_VERSION", "1.8.0")]);
    assert_eq!(
        frame["result"]["_meta"]["steering"]["supported"],
        json!(true)
    );
}

fn init_pig(env: &[(&str, &str)]) -> Value {
    let mut p = AdapterProcess::spawn_with_args(&["--runtime", "pig"], env);
    p.send_json(&request(1, "initialize", initialize_params()));
    p.next_frame()
}

#[test]
fn pig_found_through_bin_env() {
    let frame = init_pig(&[
        ("PI_ACP_PIG_BIN", FAKE_PI_BIN),
        ("FAKE_PI_VERSION", "1.8.0"),
    ]);
    assert_eq!(frame["result"]["agentInfo"]["name"], json!("pi-acp"));
    assert_eq!(
        frame["result"]["agentCapabilities"]["sessionCapabilities"],
        json!({"resume": {}, "close": {}})
    );
    assert_eq!(
        frame["result"]["_meta"]["steering"]["supported"],
        json!(true)
    );
}

#[test]
fn pig_missing_names_pig() {
    let frame = init_pig(&[("PI_ACP_PI_BIN", FAKE_PI_BIN)]);
    assert_eq!(frame["error"]["code"], json!(-32001));
    let msg = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(
        msg.contains("pig") && msg.contains("PI_ACP_PIG_BIN"),
        "{msg}"
    );
}

#[test]
fn pig_too_old() {
    let frame = init_pig(&[
        ("PI_ACP_PIG_BIN", FAKE_PI_BIN),
        ("FAKE_PI_VERSION", "1.0.3"),
    ]);
    assert_eq!(frame["error"]["code"], json!(-32004));
    let msg = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(
        msg.contains("pig") && msg.contains("1.0.4") && msg.contains("1.0.3"),
        "{msg}"
    );
}
