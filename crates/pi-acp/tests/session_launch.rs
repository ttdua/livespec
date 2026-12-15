//! Black-box tests: `session/new` spawns one fake pi per session with the
//! expected argv, cwd and environment, and rejects bad input before any
//! process exists.

mod common;

use std::path::Path;

use common::{
    AdapterProcess, call, has_log, json_line, logs_by_pid, run_turn, sole_log, spawn_initialized,
    temp_dir,
};
use serde_json::{Value, json};

const FIXTURE: &str = "session-basic.jsonl";

fn new_session(p: &mut AdapterProcess, cwd: &Path, extra: Value) -> Value {
    let mut params = json!({"cwd": cwd, "mcpServers": []});
    if let (Some(target), Some(extra)) = (params.as_object_mut(), extra.as_object()) {
        for (k, v) in extra {
            target.insert(k.clone(), v.clone());
        }
    }
    call(p, 2, "session/new", params)
}

fn argv(dir: &Path) -> Vec<String> {
    serde_json::from_value(json_line(&sole_log(dir, "args-", ".log"))).expect("argv array")
}

fn flag_value(argv: &[String], flag: &str) -> Option<String> {
    let i = argv.iter().position(|a| a == flag)?;
    argv.get(i + 1).cloned()
}

/// Open a session with `_meta.piAcp = meta` and return the pi argv.
fn argv_with_meta(tag: &str, meta: Value) -> Vec<String> {
    let dir = temp_dir(tag);
    let mut p = spawn_initialized(&dir, FIXTURE, &[]);
    let frame = new_session(&mut p, &dir, json!({"_meta": {"piAcp": meta}}));
    assert!(frame.get("result").is_some(), "{frame}");
    argv(&dir)
}

fn error_code(frame: &Value) -> i64 {
    frame["error"]["code"].as_i64().unwrap_or_default()
}

#[test]
fn new_session_spawns_pi_with_rpc_and_session_id() {
    let dir = temp_dir("launch-new");
    let mut p = spawn_initialized(&dir, FIXTURE, &[]);
    let frame = new_session(&mut p, &dir, json!({}));
    let session_id = frame["result"]["sessionId"].as_str().expect("sessionId");
    assert!(uuid_like(session_id), "{session_id}");
    assert!(frame["result"]["configOptions"].is_array(), "{frame}");

    let argv = argv(&dir);
    assert_eq!(argv[..2], ["--mode", "rpc"]);
    assert_eq!(
        flag_value(&argv, "--session-id").as_deref(),
        Some(session_id)
    );
    let cwd = sole_log(&dir, "cwd-", ".log");
    assert_eq!(
        Path::new(cwd.trim()).canonicalize().unwrap(),
        dir.canonicalize().unwrap()
    );
}

fn uuid_like(id: &str) -> bool {
    id.len() == 36 && id.chars().filter(|c| *c == '-').count() == 4
}

#[test]
fn concurrent_sessions_spawn_separate_processes() {
    let dir = temp_dir("launch-concurrent");
    let mut p = spawn_initialized(&dir, FIXTURE, &[]);
    let a = new_session(&mut p, &dir, json!({}));
    let b = call(
        &mut p,
        3,
        "session/new",
        json!({"cwd": dir, "mcpServers": []}),
    );
    let ids = [
        a["result"]["sessionId"].as_str().expect("a").to_string(),
        b["result"]["sessionId"].as_str().expect("b").to_string(),
    ];
    assert_ne!(ids[0], ids[1]);

    let logs = logs_by_pid(&dir, "args-", ".log");
    assert_eq!(logs.len(), 2, "two pi processes: {logs:?}");
    assert_ne!(logs[0].0, logs[1].0);
    let mut spawned: Vec<String> = logs
        .iter()
        .map(|(_, content)| {
            let argv: Vec<String> = serde_json::from_value(json_line(content)).expect("argv");
            flag_value(&argv, "--session-id").expect("--session-id")
        })
        .collect();
    spawned.sort();
    let mut expected = ids.to_vec();
    expected.sort();
    assert_eq!(spawned, expected);

    // One prompt per session: every update names the prompted session.
    for (n, id) in ids.iter().enumerate() {
        let (updates, response) = run_turn(&mut p, 10 + n as u64, id, "hi");
        assert!(!updates.is_empty(), "{response}");
        for update in &updates {
            assert_eq!(update["sessionId"], json!(id), "{update}");
        }
        assert_eq!(response["result"]["stopReason"], json!("end_turn"));
    }
}

#[test]
fn relative_cwd_is_rejected_without_spawn() {
    let dir = temp_dir("launch-relative");
    let mut p = spawn_initialized(&dir, FIXTURE, &[]);
    let frame = call(
        &mut p,
        2,
        "session/new",
        json!({"cwd": "relative/dir", "mcpServers": []}),
    );
    assert_eq!(error_code(&frame), -32602, "{frame}");
    assert!(!has_log(&dir, "args-"));
}

#[test]
fn allowlist_limits_offered_tools() {
    let argv = argv_with_meta("launch-allow", json!({"tools": ["read", "bash"]}));
    assert_eq!(flag_value(&argv, "--tools").as_deref(), Some("read,bash"));
}

#[test]
fn exclude_list_is_passed() {
    let argv = argv_with_meta("launch-exclude", json!({"excludeTools": ["write"]}));
    assert_eq!(
        flag_value(&argv, "--exclude-tools").as_deref(),
        Some("write,ask_user_question")
    );
}

#[test]
fn interactive_tools_always_excluded() {
    let argv = argv_with_meta("launch-interactive", json!({}));
    assert_eq!(
        flag_value(&argv, "--exclude-tools").as_deref(),
        Some("ask_user_question")
    );
    assert!(!argv.contains(&"--tools".to_string()));
}

#[test]
fn skills_are_passed() {
    let argv = argv_with_meta("launch-skills", json!({"skills": ["/s/a", "/s/b"]}));
    let skills: Vec<&str> = argv
        .windows(2)
        .filter(|w| w[0] == "--skill")
        .map(|w| w[1].as_str())
        .collect();
    assert_eq!(skills, ["/s/a", "/s/b"]);
}

#[test]
fn allowlist_with_mcp_pattern_is_verbatim() {
    let argv = argv_with_meta(
        "launch-mcp-pattern",
        json!({"tools": ["read", "mcp__livespec__*"]}),
    );
    assert_eq!(
        flag_value(&argv, "--tools").as_deref(),
        Some("read,mcp__livespec__*")
    );
}

#[test]
fn invalid_meta_is_rejected_without_spawn() {
    let dir = temp_dir("launch-bad-meta");
    let mut p = spawn_initialized(&dir, FIXTURE, &[]);
    let frame = new_session(
        &mut p,
        &dir,
        json!({"_meta": {"piAcp": {"skills": ["relative/skill"]}}}),
    );
    assert_eq!(error_code(&frame), -32602, "{frame}");
    let msg = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(msg.contains("skills"), "{msg}");
    assert!(!has_log(&dir, "args-"));
}

#[test]
fn exclusion_wins_over_allowlist() {
    let argv = argv_with_meta(
        "launch-exclusion-wins",
        json!({"tools": ["read", "write"], "excludeTools": ["write"]}),
    );
    assert_eq!(flag_value(&argv, "--tools").as_deref(), Some("read,write"));
    assert_eq!(
        flag_value(&argv, "--exclude-tools").as_deref(),
        Some("write,ask_user_question")
    );
}

#[test]
fn interactive_tool_in_allowlist_stays_excluded() {
    let argv = argv_with_meta(
        "launch-interactive-allow",
        json!({"tools": ["read", "ask_user_question"]}),
    );
    assert_eq!(
        flag_value(&argv, "--tools").as_deref(),
        Some("read,ask_user_question")
    );
    let excluded = flag_value(&argv, "--exclude-tools").expect("--exclude-tools");
    assert!(excluded.split(',').any(|t| t == "ask_user_question"));
}

#[test]
fn sse_server_is_rejected_without_spawn() {
    let dir = temp_dir("launch-sse");
    let mut p = spawn_initialized(&dir, FIXTURE, &[]);
    let frame = new_session(
        &mut p,
        &dir,
        json!({"mcpServers": [{"type": "sse", "name": "legacy", "url": "https://x/sse", "headers": []}]}),
    );
    assert_eq!(error_code(&frame), -32602, "{frame}");
    let msg = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(msg.contains("legacy"), "{msg}");
    assert!(!has_log(&dir, "args-"));
}

fn stdio_server() -> Value {
    json!({"name": "fs", "command": "/bin/mcp-fs", "args": ["--root", "/w"], "env": [{"name": "K", "value": "V"}]})
}

#[test]
fn unwritable_bridge_cache_fails_session() {
    use std::os::unix::fs::PermissionsExt;
    if effective_uid_is_root() {
        return; // root ignores the 0555 mode
    }
    let dir = temp_dir("launch-unwritable");
    let cache = temp_dir("launch-unwritable-cache");
    std::fs::set_permissions(&cache, std::fs::Permissions::from_mode(0o555)).unwrap();
    let cache_str = cache.display().to_string();
    let mut p = spawn_initialized(&dir, FIXTURE, &[("XDG_CACHE_HOME", &cache_str)]);
    let frame = new_session(&mut p, &dir, json!({"mcpServers": [stdio_server()]}));
    std::fs::set_permissions(&cache, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(error_code(&frame), -32005, "{frame}");
    let msg = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(msg.contains(&cache_str), "{msg}");
    assert!(!has_log(&dir, "args-"));
}

fn effective_uid_is_root() -> bool {
    std::process::Command::new("/usr/bin/id")
        .arg("-u")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim() == "0")
        .unwrap_or(false)
}

/// Open a session declaring `servers` with a writable cache; return
/// (argv, pi env).
fn launch_with_servers(tag: &str, servers: Value, extra: &[(&str, &str)]) -> (Vec<String>, Value) {
    let dir = temp_dir(tag);
    let cache = temp_dir(&format!("{tag}-cache"));
    let cache_str = cache.display().to_string();
    let mut env = vec![("XDG_CACHE_HOME", cache_str.as_str())];
    env.extend_from_slice(extra);
    let mut p = spawn_initialized(&dir, FIXTURE, &env);
    let frame = new_session(&mut p, &dir, json!({"mcpServers": servers}));
    assert!(frame.get("result").is_some(), "{frame}");
    (argv(&dir), json_line(&sole_log(&dir, "env-", ".log")))
}

fn bridge_entries(env: &Value) -> Value {
    let raw = env["PI_ACP_MCP_SERVERS"]
        .as_str()
        .expect("PI_ACP_MCP_SERVERS set");
    serde_json::from_str(raw).expect("valid JSON")
}

#[test]
fn stdio_mcp_server_reaches_bridge_env() {
    let (argv, env) = launch_with_servers("launch-stdio", json!([stdio_server()]), &[]);
    assert_eq!(
        bridge_entries(&env),
        json!([{"name": "fs", "config": {
            "command": "/bin/mcp-fs", "args": ["--root", "/w"], "env": {"K": "V"}, "exposure": "direct"
        }}])
    );
    let bridge = flag_value(&argv, "-e").expect("-e flag");
    assert!(bridge.ends_with("pi-acp-bridge.ts"), "{bridge}");
    assert!(Path::new(&bridge).is_file());
}

#[test]
fn http_mcp_server_reaches_bridge_env() {
    let server = json!({"type": "http", "name": "web", "url": "https://x/mcp",
        "headers": [{"name": "Authorization", "value": "Bearer t"}]});
    let (_, env) = launch_with_servers("launch-http", json!([server]), &[]);
    let entries = bridge_entries(&env);
    let config = &entries[0]["config"];
    assert_eq!(config["url"], json!("https://x/mcp"));
    assert_eq!(config["headers"]["Authorization"], json!("Bearer t"));
    assert_eq!(config["exposure"], json!("direct"));
}

#[test]
fn no_servers_strip_inherited_mcp_env() {
    let (argv, env) = launch_with_servers(
        "launch-no-servers",
        json!([]),
        &[("PI_ACP_MCP_SERVERS", "leak")],
    );
    assert!(env.get("PI_ACP_MCP_SERVERS").is_none(), "{env}");
    assert!(!argv.contains(&"-e".to_string()));

    let pig = PigSession::open(
        "launch-no-servers-pig",
        json!([]),
        &[
            ("PI_ACP_MCP_SERVERS", "leak"),
            ("PI_ACP_MCP_SERVERS_FILE", "/leak"),
        ],
    );
    let env = pig.env();
    assert!(env.get("PI_ACP_MCP_SERVERS").is_none(), "{env}");
    assert!(env.get("PI_ACP_MCP_SERVERS_FILE").is_none(), "{env}");
    assert!(pig.file_log().is_null());
    assert!(!pig.argv().contains(&"-e".to_string()));
}

#[test]
fn empty_or_modifier_allowlist_is_rejected() {
    for tools in [json!([]), json!(["-bash"])] {
        let dir = temp_dir("launch-bad-allowlist");
        let mut p = spawn_initialized(&dir, FIXTURE, &[]);
        let frame = new_session(&mut p, &dir, json!({"_meta": {"piAcp": {"tools": tools}}}));
        assert_eq!(error_code(&frame), -32602, "{frame}");
        let msg = frame["error"]["message"].as_str().unwrap_or_default();
        assert!(msg.contains("tools"), "{msg}");
        assert!(!has_log(&dir, "args-"));
    }
}

fn pig_env<'a>() -> [(&'a str, &'a str); 1] {
    [("PI_ACP_PIG_BIN", common::FAKE_PI_BIN)]
}

#[test]
fn pig_session_spawns_pig_with_same_argv() {
    let dir = temp_dir("launch-pig");
    let mut env = common::fake_pi_env(&dir, &common::fixture_path(FIXTURE));
    env.retain(|(k, _)| k != "PI_ACP_PI_BIN");
    let mut all: Vec<(&str, &str)> = env.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
    all.extend(pig_env());
    let mut p = AdapterProcess::spawn_with_args(&["--runtime", "pig"], &all);
    common::initialize(&mut p);
    let frame = new_session(&mut p, &dir, json!({}));
    assert!(frame.get("result").is_some(), "{frame}");

    let argv = argv(&dir);
    assert_eq!(argv[..2], ["--mode", "rpc"]);
    assert!(flag_value(&argv, "--session-id").is_some(), "{argv:?}");
    assert_eq!(
        flag_value(&argv, "--exclude-tools").as_deref(),
        Some("ask_user_question")
    );
    assert!(!argv.iter().any(|a| a == "-e"), "{argv:?}");
}

#[test]
fn pig_exits_at_startup() {
    let dir = temp_dir("launch-pig-exit");
    let gate = dir.join("start.gate");
    std::fs::write(&gate, b"fail\n").expect("arm gate");
    let gate_str = gate.display().to_string();
    let mut env = common::fake_pi_env(&dir, &common::fixture_path(FIXTURE));
    env.retain(|(k, _)| k != "PI_ACP_PI_BIN");
    let mut all: Vec<(&str, &str)> = env.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
    all.extend(pig_env());
    all.push(("FAKE_PI_FAIL_START_GATE", gate_str.as_str()));
    let mut p = AdapterProcess::spawn_with_args(&["--runtime", "pig"], &all);
    common::initialize(&mut p);
    let frame = new_session(&mut p, &dir, json!({}));
    assert_eq!(error_code(&frame), -32005, "{frame}");
    let msg = frame["error"]["message"].as_str().unwrap_or_default();
    assert!(msg.contains("pig process closed"), "{msg}");
}

#[test]
fn pig_reviewer_has_no_write_tools_on_the_wire() {
    let dir = temp_dir("launch-pig-reviewer");
    let mut env = common::fake_pi_env(&dir, &common::fixture_path(FIXTURE));
    env.retain(|(k, _)| k != "PI_ACP_PI_BIN");
    let mut all: Vec<(&str, &str)> = env.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
    all.extend(pig_env());
    let mut p = AdapterProcess::spawn_with_args(&["--runtime", "pig"], &all);
    common::initialize(&mut p);
    let meta = json!({"_meta": {"piAcp": {"excludeTools": ["edit", "write"]}}});
    let frame = new_session(&mut p, &dir, meta);
    assert!(frame.get("result").is_some(), "{frame}");

    let argv = argv(&dir);
    let excluded = flag_value(&argv, "--exclude-tools").expect("--exclude-tools");
    let mut tools: Vec<&str> = excluded.split(',').collect();
    tools.sort_unstable();
    assert_eq!(tools, ["ask_user_question", "edit", "write"], "{argv:?}");
    assert!(!argv.iter().any(|a| a == "-e"), "{argv:?}");
}

/// An adapter running `--runtime pig` on the fake, with a private cache.
struct PigSession {
    dir: std::path::PathBuf,
    cache: std::path::PathBuf,
    /// Kept alive so the session stays open.
    _adapter: AdapterProcess,
    frame: Value,
}

impl PigSession {
    fn open(tag: &str, servers: Value, extra: &[(&str, &str)]) -> Self {
        let cache = temp_dir(&format!("{tag}-cache"));
        let cache_str = cache.display().to_string();
        let mut env = vec![("XDG_CACHE_HOME", cache_str.as_str())];
        env.push(("PI_ACP_PIG_BRIDGE", common::FAKE_PI_BIN));
        env.extend_from_slice(extra);
        Self::open_in(tag, cache, servers, &env)
    }

    fn open_in(tag: &str, cache: std::path::PathBuf, servers: Value, env: &[(&str, &str)]) -> Self {
        let dir = temp_dir(tag);
        let mut adapter = common::spawn_pig(&dir, FIXTURE, env);
        let frame = new_session(&mut adapter, &dir, json!({"mcpServers": servers}));
        Self {
            dir,
            cache,
            _adapter: adapter,
            frame,
        }
    }

    fn argv(&self) -> Vec<String> {
        argv(&self.dir)
    }

    fn env(&self) -> Value {
        json_line(&sole_log(&self.dir, "env-", ".log"))
    }

    fn file_log(&self) -> Value {
        json_line(&sole_log(&self.dir, "servers-file-", ".log"))
    }
}

#[test]
fn pig_mcp_session_passes_go_bridge() {
    let pig = PigSession::open("launch-pig-mcp", json!([stdio_server()]), &[]);
    assert!(pig.frame.get("result").is_some(), "{}", pig.frame);
    let argv = pig.argv();
    assert_eq!(
        flag_value(&argv, "-e").as_deref(),
        Some(common::FAKE_PI_BIN)
    );
    assert!(!argv.iter().any(|a| a.ends_with(".ts")), "{argv:?}");
    let env = pig.env();
    assert!(env.get("PI_ACP_MCP_SERVERS").is_none(), "{env}");
    let log = pig.file_log();
    assert_eq!(log["exists"], json!(true), "{log}");
    assert_eq!(log["mode"], json!("600"), "{log}");
    assert_eq!(env["PI_ACP_MCP_SERVERS_FILE"], log["path"]);
    assert!(
        log["path"]
            .as_str()
            .is_some_and(|p| p.starts_with(&pig.cache.display().to_string())),
        "{log}"
    );
}

#[test]
fn pig_bridge_override() {
    let other = temp_dir("launch-pig-override").join("custom-bridge");
    std::fs::copy(common::FAKE_PI_BIN, &other).expect("copy bridge");
    let other_str = other.display().to_string();
    let cache = temp_dir("launch-pig-override-cache");
    let cache_str = cache.display().to_string();
    let env = [
        ("XDG_CACHE_HOME", cache_str.as_str()),
        ("PI_ACP_PIG_BRIDGE", other_str.as_str()),
    ];
    let pig = PigSession::open_in(
        "launch-pig-override-run",
        cache,
        json!([stdio_server()]),
        &env,
    );
    assert!(pig.frame.get("result").is_some(), "{}", pig.frame);
    assert_eq!(flag_value(&pig.argv(), "-e"), Some(other_str));
}

#[test]
fn pig_bridge_missing_new() {
    let missing = temp_dir("launch-pig-missing").join("nope");
    let missing_str = missing.display().to_string();
    let cache = temp_dir("launch-pig-missing-cache");
    let cache_str = cache.display().to_string();
    let env = [
        ("XDG_CACHE_HOME", cache_str.as_str()),
        ("PI_ACP_PIG_BRIDGE", missing_str.as_str()),
    ];
    let pig = PigSession::open_in(
        "launch-pig-missing-run",
        cache.clone(),
        json!([stdio_server()]),
        &env,
    );
    assert_eq!(error_code(&pig.frame), -32005, "{}", pig.frame);
    let msg = pig.frame["error"]["message"].as_str().unwrap_or_default();
    assert!(
        msg.contains("PI_ACP_PIG_BRIDGE") && msg.contains(&missing_str),
        "{msg}"
    );
    assert!(!has_log(&pig.dir, "args-"));
    assert!(
        !cache.join("pi-acp").exists(),
        "no server file written first"
    );
}

#[test]
fn pig_without_mcp_needs_no_bridge() {
    let missing = temp_dir("launch-pig-nobridge").join("nope");
    let missing_str = missing.display().to_string();
    let cache = temp_dir("launch-pig-nobridge-cache");
    let cache_str = cache.display().to_string();
    let env = [
        ("XDG_CACHE_HOME", cache_str.as_str()),
        ("PI_ACP_PIG_BRIDGE", missing_str.as_str()),
    ];
    let pig = PigSession::open_in("launch-pig-nobridge-run", cache, json!([]), &env);
    assert!(pig.frame.get("result").is_some(), "{}", pig.frame);
    assert!(!pig.argv().contains(&"-e".to_string()));
}

#[test]
fn server_file_removed_when_pig_exits_before_bridge() {
    let dir = temp_dir("launch-pig-exit-file");
    let gate = dir.join("start.gate");
    std::fs::write(&gate, b"fail\n").expect("arm gate");
    let gate_str = gate.display().to_string();
    let pig = PigSession::open(
        "launch-pig-exit-file-run",
        json!([stdio_server()]),
        &[("FAKE_PI_FAIL_START_GATE", gate_str.as_str())],
    );
    assert_eq!(error_code(&pig.frame), -32005, "{}", pig.frame);
    let log = pig.file_log();
    assert_eq!(log["exists"], json!(true), "{log}");
    let path = Path::new(log["path"].as_str().expect("path"));
    assert!(!path.exists(), "server file left behind");
    assert!(
        !path.parent().expect("dir").exists(),
        "server dir left behind"
    );
}

#[test]
fn server_file_unwritable() {
    use std::os::unix::fs::PermissionsExt;
    if effective_uid_is_root() {
        return;
    }
    let cache = temp_dir("launch-pig-unwritable-cache");
    std::fs::set_permissions(&cache, std::fs::Permissions::from_mode(0o555)).unwrap();
    let cache_str = cache.display().to_string();
    let env = [
        ("XDG_CACHE_HOME", cache_str.as_str()),
        ("PI_ACP_PIG_BRIDGE", common::FAKE_PI_BIN),
    ];
    let pig = PigSession::open_in(
        "launch-pig-unwritable",
        cache.clone(),
        json!([stdio_server()]),
        &env,
    );
    std::fs::set_permissions(&cache, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(error_code(&pig.frame), -32005, "{}", pig.frame);
    let msg = pig.frame["error"]["message"].as_str().unwrap_or_default();
    assert!(msg.contains(&cache_str), "{msg}");
    assert!(!has_log(&pig.dir, "args-"));
}
