//! Black-box tests: the `model` and `thinkingLevel` config options.

mod common;

use std::path::Path;

use common::{AdapterProcess, call, sole_log, spawn_initialized, temp_dir};
use serde_json::{Value, json};

fn open(tag: &str, fixture: &str) -> (AdapterProcess, std::path::PathBuf, Value) {
    let dir = temp_dir(tag);
    let mut p = spawn_initialized(&dir, fixture, &[]);
    let frame = call(
        &mut p,
        2,
        "session/new",
        json!({"cwd": dir, "mcpServers": []}),
    );
    assert!(frame.get("result").is_some(), "{frame}");
    (p, dir, frame["result"].clone())
}

fn option<'a>(options: &'a Value, id: &str) -> &'a Value {
    options
        .as_array()
        .and_then(|all| all.iter().find(|o| o["id"] == json!(id)))
        .unwrap_or_else(|| panic!("no option {id} in {options}"))
}

fn values(option: &Value) -> Vec<String> {
    option["options"]
        .as_array()
        .expect("select options")
        .iter()
        .map(|o| o["value"].as_str().unwrap_or_default().to_string())
        .collect()
}

fn set(p: &mut AdapterProcess, session: &Value, config_id: &str, value: &str) -> Value {
    call(
        p,
        3,
        "session/set_config_option",
        json!({"sessionId": session["sessionId"], "configId": config_id, "value": value}),
    )
}

fn stdin_commands(dir: &Path) -> Vec<Value> {
    sole_log(dir, "stdin-", ".log")
        .lines()
        .filter_map(|l| serde_json::from_str(l).ok())
        .collect()
}

fn strip_id(mut command: Value) -> Value {
    if let Some(obj) = command.as_object_mut() {
        obj.remove("id");
    }
    command
}

#[test]
fn options_advertised_with_current_values() {
    let (_p, _dir, result) = open("config-advertised", "session-basic.jsonl");
    let options = &result["configOptions"];
    let model = option(options, "model");
    assert_eq!(model["type"], json!("select"));
    assert_eq!(model["category"], json!("model"));
    assert_eq!(model["currentValue"], json!("anthropic/claude-x"));
    assert_eq!(values(model), ["anthropic/claude-x", "openai/gpt-6"]);
    let names: Vec<&Value> = model["options"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| &o["name"])
        .collect();
    assert_eq!(names, [&json!("Claude X"), &json!("gpt-6")], "name || id");

    let thinking = option(options, "thinkingLevel");
    assert_eq!(thinking["category"], json!("thought_level"));
    assert_eq!(thinking["currentValue"], json!("low"));
    assert_eq!(values(thinking), ["off", "low", "high"]);
}

#[test]
fn model_switch_sends_set_model_and_returns_options() {
    let (mut p, dir, session) = open("config-model", "model-switch.jsonl");
    let frame = set(&mut p, &session, "model", "openai/gpt-6");
    let options = &frame["result"]["configOptions"];
    assert_eq!(
        option(options, "model")["currentValue"],
        json!("openai/gpt-6"),
        "{frame}"
    );
    let sent: Vec<Value> = stdin_commands(&dir).into_iter().map(strip_id).collect();
    assert!(
        sent.contains(&json!({"type": "set_model", "provider": "openai", "modelId": "gpt-6"})),
        "{sent:?}"
    );
}

#[test]
fn model_switch_refreshes_thinking_levels() {
    let (mut p, _dir, session) = open("config-levels", "model-switch.jsonl");
    assert_eq!(
        values(option(&session["configOptions"], "thinkingLevel")),
        ["off", "low", "high"]
    );
    let frame = set(&mut p, &session, "model", "openai/gpt-6");
    let thinking = option(&frame["result"]["configOptions"], "thinkingLevel");
    assert_eq!(values(thinking), ["off", "minimal", "medium", "xhigh"]);
    assert_eq!(thinking["currentValue"], json!("medium"));
}

#[test]
fn thinking_switch_sends_set_thinking_level() {
    let (mut p, dir, session) = open("config-thinking", "model-switch.jsonl");
    let frame = set(&mut p, &session, "thinkingLevel", "high");
    assert!(frame.get("result").is_some(), "{frame}");
    let sent: Vec<Value> = stdin_commands(&dir).into_iter().map(strip_id).collect();
    assert!(
        sent.contains(&json!({"type": "set_thinking_level", "level": "high"})),
        "{sent:?}"
    );
}

#[test]
fn unknown_thinking_value_is_rejected_without_pi_command() {
    let (mut p, dir, session) = open("config-bad-thinking", "session-basic.jsonl");
    let before = stdin_commands(&dir).len();
    for (config_id, value) in [("thinkingLevel", "none"), ("model", "openai/nope")] {
        let frame = set(&mut p, &session, config_id, value);
        assert_eq!(frame["error"]["code"], json!(-32602), "{frame}");
        let msg = frame["error"]["message"].as_str().unwrap_or_default();
        assert!(msg.contains(value), "{msg}");
    }
    let sent = stdin_commands(&dir);
    assert_eq!(sent.len(), before, "no pi command sent: {sent:?}");
}

#[test]
fn unknown_config_id_is_rejected() {
    let (mut p, _dir, session) = open("config-bad-id", "session-basic.jsonl");
    let frame = set(&mut p, &session, "temperature", "hot");
    assert_eq!(frame["error"]["code"], json!(-32602), "{frame}");
    let msg = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(msg.contains("temperature"), "{msg}");
}
