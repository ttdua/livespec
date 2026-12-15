//! ACP MCP servers → `PI_ACP_MCP_SERVERS` entries and the embedded pi extension.

use std::collections::BTreeMap;
use std::io::{self, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use agent_client_protocol::v1::schema::{Error as AcpError, McpServer};
use serde::Serialize;

pub const MCP_SERVERS_ENV: &str = "PI_ACP_MCP_SERVERS";
const EXPOSURE: &str = "direct";
const EXTENSION_FILE: &str = "pi-acp-bridge.ts";
const EXTENSION_SOURCE: &str = include_str!("../extension/pi-acp-bridge.ts");

/// One server as the embedded extension expects it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BridgeEntry {
    pub name: String,
    pub config: BridgeConfig,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum BridgeConfig {
    Stdio {
        command: String,
        args: Vec<String>,
        env: BTreeMap<String, String>,
        exposure: &'static str,
    },
    Http {
        url: String,
        headers: BTreeMap<String, String>,
        exposure: &'static str,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum BridgeError {
    #[error("unsupported MCP transport for server {name}")]
    UnsupportedTransport { name: String },
}

impl From<BridgeError> for AcpError {
    fn from(err: BridgeError) -> Self {
        AcpError::new(-32602, err.to_string())
    }
}

/// Map ACP MCP servers to bridge entries; only stdio and http are supported.
pub fn to_bridge_entries(servers: &[McpServer]) -> Result<Vec<BridgeEntry>, BridgeError> {
    servers.iter().map(to_entry).collect()
}

fn to_entry(server: &McpServer) -> Result<BridgeEntry, BridgeError> {
    match server {
        McpServer::Stdio(s) => Ok(BridgeEntry {
            name: s.name.clone(),
            config: BridgeConfig::Stdio {
                command: s.command.to_string_lossy().into_owned(),
                args: s.args.clone(),
                env: s
                    .env
                    .iter()
                    .map(|v| (v.name.clone(), escape_config_value(&v.value)))
                    .collect(),
                exposure: EXPOSURE,
            },
        }),
        McpServer::Http(s) => Ok(BridgeEntry {
            name: s.name.clone(),
            config: BridgeConfig::Http {
                url: s.url.clone(),
                headers: s
                    .headers
                    .iter()
                    .map(|h| (h.name.clone(), escape_config_value(&h.value)))
                    .collect(),
                exposure: EXPOSURE,
            },
        }),
        McpServer::Sse(s) => Err(BridgeError::UnsupportedTransport {
            name: s.name.clone(),
        }),
        // Remaining (feature-gated, non-exhaustive) variants carry a name only via their own type.
        _ => Err(BridgeError::UnsupportedTransport {
            name: String::from("<unknown>"),
        }),
    }
}

/// pi resolves MCP env/header values as config values: a leading `!` runs
/// a shell command and `$VAR` interpolates. In non-command values `$$` is a
/// literal `$` and `$!` a literal `!` (pi `resolve-config-value.js`,
/// `parseConfigValueTemplate`), so escape to keep the client's value verbatim.
fn escape_config_value(value: &str) -> String {
    let escaped = value.replace('$', "$$");
    if escaped.starts_with('!') {
        format!("${escaped}")
    } else {
        escaped
    }
}

/// JSON for `PI_ACP_MCP_SERVERS`; `None` when there is nothing to register.
pub fn serialize_env(entries: &[BridgeEntry]) -> Option<String> {
    if entries.is_empty() {
        return None;
    }
    serde_json::to_string(entries).ok()
}

/// `${XDG_CACHE_HOME:-$HOME/.cache}/pi-acp/<version>`; `None` when
/// neither variable holds an absolute path (a relative cache would land
/// in the session cwd).
pub fn cache_root(get_env: impl Fn(&str) -> Option<String>) -> Option<PathBuf> {
    let absolute = |key: &str| get_env(key).map(PathBuf::from).filter(|p| p.is_absolute());
    let base = absolute("XDG_CACHE_HOME").or_else(|| absolute("HOME").map(|h| h.join(".cache")))?;
    Some(base.join("pi-acp").join(env!("CARGO_PKG_VERSION")))
}

/// Write the embedded extension under `cache_root` (atomically, only if changed).
pub fn materialize_extension(cache_root: &Path) -> io::Result<PathBuf> {
    // Unique per call: concurrent sessions of one adapter must not share
    // a temporary file.
    static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);
    let target = cache_root.join(EXTENSION_FILE);
    if std::fs::read_to_string(&target).is_ok_and(|current| current == EXTENSION_SOURCE) {
        return Ok(target);
    }
    std::fs::create_dir_all(cache_root)?;
    let temp = cache_root.join(format!(
        ".{EXTENSION_FILE}.{}.{}.tmp",
        std::process::id(),
        NEXT_TEMP.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::write(&temp, EXTENSION_SOURCE)?;
    let finish = std::fs::set_permissions(&temp, std::fs::Permissions::from_mode(0o644))
        .and_then(|()| std::fs::rename(&temp, &target));
    if finish.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    finish.map(|()| target)
}

/// Env var naming the 0600 file the PiG bridge reads its servers from.
pub const SERVERS_FILE_ENV: &str = "PI_ACP_MCP_SERVERS_FILE";
/// Env var overriding the PiG bridge executable path.
pub const PIG_BRIDGE_ENV: &str = "PI_ACP_PIG_BRIDGE";
const PIG_BRIDGE_FILE: &str = "pi-acp-pig-bridge";
const SERVERS_DIR: &str = "pig-mcp";

/// How MCP servers reach the agent process.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Bridge {
    /// pi: the embedded TypeScript extension reads `PI_ACP_MCP_SERVERS`.
    Ts { path: PathBuf },
    /// PiG: the Go extension reads and deletes a server file.
    Go {
        exe: PathBuf,
        servers_file: ServersFile,
    },
}

/// A 0600 server file inside its own 0700 directory.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServersFile {
    dir: PathBuf,
    path: PathBuf,
}

impl ServersFile {
    /// Write `entries` under `<cache_root>/pig-mcp/<session_id>-<pid>-<counter>/`.
    pub fn write(
        cache_root: &Path,
        session_id: &str,
        entries: &[BridgeEntry],
    ) -> io::Result<ServersFile> {
        static NEXT_DIR: AtomicU64 = AtomicU64::new(0);
        let base = cache_root.join(SERVERS_DIR);
        std::fs::create_dir_all(&base)?;
        let dir = base.join(format!(
            "{session_id}-{}-{}",
            std::process::id(),
            NEXT_DIR.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::DirBuilder::new().mode(0o700).create(&dir)?;
        let path = dir.join("servers.json");
        let file = ServersFile { dir, path };
        if let Err(e) = file.create_private(entries) {
            file.remove();
            return Err(e);
        }
        Ok(file)
    }

    fn create_private(&self, entries: &[BridgeEntry]) -> io::Result<()> {
        let json = serde_json::to_string(entries).map_err(io::Error::other)?;
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&self.path)?;
        file.write_all(json.as_bytes())
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// The cache root this file was written under.
    pub fn cache_root(&self) -> Option<&Path> {
        self.dir.parent()?.parent()
    }

    /// Delete the file and its directory; a no-op when already gone.
    pub fn remove(&self) {
        let _ = std::fs::remove_file(&self.path);
        let _ = std::fs::remove_dir(&self.dir);
    }
}

/// Path of the PiG bridge: `PI_ACP_PIG_BRIDGE`, else next to the adapter
/// (`current_exe`), else next to its canonical path (symlinked installs).
///
/// # Errors
/// `-32005` naming the path and `PI_ACP_PIG_BRIDGE` when it is not an executable file.
pub fn locate_pig_bridge(
    get_env: impl Fn(&str) -> Option<String>,
    current_exe: impl Fn() -> io::Result<PathBuf>,
) -> Result<PathBuf, AcpError> {
    let fail = |detail: String| {
        AcpError::new(
            -32005,
            format!("cannot find the PiG MCP bridge: {detail}; set {PIG_BRIDGE_ENV} to its path"),
        )
    };
    let is_executable = |path: &Path| {
        std::fs::metadata(path).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
    };
    if let Some(value) = get_env(PIG_BRIDGE_ENV).filter(|v| !v.is_empty()) {
        let path = PathBuf::from(value);
        return if is_executable(&path) {
            Ok(path)
        } else {
            Err(fail(format!(
                "{} is not an executable file",
                path.display()
            )))
        };
    }
    let exe = current_exe().map_err(|e| fail(format!("current executable unknown ({e})")))?;
    // Next to the binary as invoked first; a symlinked install (Homebrew)
    // keeps the bridge beside the real file.
    let mut candidates = vec![exe.with_file_name(PIG_BRIDGE_FILE)];
    if let Ok(real) = std::fs::canonicalize(&exe) {
        candidates.push(real.with_file_name(PIG_BRIDGE_FILE));
    }
    match candidates.iter().find(|path| is_executable(path)) {
        Some(path) => Ok(path.clone()),
        None => Err(fail(format!(
            "{} is not an executable file",
            candidates[0].display()
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use agent_client_protocol::v1::schema::{
        EnvVariable, HttpHeader, McpServerHttp, McpServerSse, McpServerStdio,
    };

    #[test]
    fn stdio_server_maps_command_args_env_object_direct() {
        let server = McpServer::Stdio(
            McpServerStdio::new("fs", "/bin/mcp")
                .args(vec!["--x".into()])
                .env(vec![EnvVariable::new("K", "V")]),
        );
        let entries = to_bridge_entries(&[server]).unwrap();
        let json = serde_json::to_value(&entries).unwrap();
        assert_eq!(
            json,
            serde_json::json!([{"name": "fs", "config": {
                "command": "/bin/mcp", "args": ["--x"], "env": {"K": "V"}, "exposure": "direct"
            }}])
        );
    }

    #[test]
    fn http_server_maps_url_and_headers_direct() {
        let server = McpServer::Http(
            McpServerHttp::new("web", "https://x/mcp")
                .headers(vec![HttpHeader::new("Authorization", "Bearer t")]),
        );
        let json = serde_json::to_value(to_bridge_entries(&[server]).unwrap()).unwrap();
        assert_eq!(
            json,
            serde_json::json!([{"name": "web", "config": {
                "url": "https://x/mcp", "headers": {"Authorization": "Bearer t"},
                "exposure": "direct"
            }}])
        );
    }

    #[test]
    fn values_are_escaped_for_pi_config_resolution() {
        for (raw, escaped) in [
            ("$TOKEN", "$$TOKEN"),
            ("a$b", "a$$b"),
            ("!cmd", "$!cmd"),
            ("$", "$$"),
            ("$!x", "$$!x"),
            ("plain", "plain"),
            ("a!b", "a!b"),
        ] {
            assert_eq!(escape_config_value(raw), escaped, "{raw}");
        }
        let server = McpServer::Stdio(
            McpServerStdio::new("fs", "/bin/mcp").env(vec![EnvVariable::new("K", "!x$Y")]),
        );
        let json = serde_json::to_value(to_bridge_entries(&[server]).unwrap()).unwrap();
        assert_eq!(json[0]["config"]["env"]["K"], "$!x$$Y");
        let server = McpServer::Http(
            McpServerHttp::new("web", "https://x").headers(vec![HttpHeader::new("A", "$T")]),
        );
        let json = serde_json::to_value(to_bridge_entries(&[server]).unwrap()).unwrap();
        assert_eq!(json[0]["config"]["headers"]["A"], "$$T");
    }

    #[test]
    fn bridge_removes_secrets_from_env_before_registering() {
        // Only the entry function's body: the API interface above it also names `registerMcpServer`.
        let src = &EXTENSION_SOURCE[EXTENSION_SOURCE.find("export default function").unwrap()..];
        let del = src.find("delete process.env.PI_ACP_MCP_SERVERS").unwrap();
        assert!(del < src.find("registerMcpServer").unwrap());
        assert!(src.find("process.env.PI_ACP_MCP_SERVERS ??").unwrap() < del);
    }

    #[test]
    fn sse_server_is_rejected_naming_it() {
        let server = McpServer::Sse(McpServerSse::new("legacy", "https://x/sse"));
        assert_eq!(
            to_bridge_entries(&[server]),
            Err(BridgeError::UnsupportedTransport {
                name: "legacy".into()
            })
        );
    }

    #[test]
    fn no_servers_serialize_to_none() {
        assert_eq!(to_bridge_entries(&[]), Ok(vec![]));
        assert_eq!(serialize_env(&[]), None);
    }

    #[test]
    fn cache_root_prefers_xdg_then_home() {
        let v = env!("CARGO_PKG_VERSION");
        let xdg = cache_root(|k| (k == "XDG_CACHE_HOME").then(|| "/xdg".to_string()));
        assert_eq!(xdg, Some(PathBuf::from("/xdg/pi-acp").join(v)));
        let home = cache_root(|k| match k {
            "XDG_CACHE_HOME" => Some(String::new()),
            "HOME" => Some("/h".into()),
            _ => None,
        });
        assert_eq!(home, Some(PathBuf::from("/h/.cache/pi-acp").join(v)));
    }

    #[test]
    fn cache_root_requires_an_absolute_base() {
        assert_eq!(cache_root(|_| None), None);
        let relative = cache_root(|k| match k {
            "XDG_CACHE_HOME" => Some("rel".into()),
            "HOME" => Some(String::new()),
            _ => None,
        });
        assert_eq!(relative, None);
    }

    #[test]
    fn bridge_guards_non_array_input() {
        let src = EXTENSION_SOURCE;
        let guard_at = src.find("Array.isArray(entries)").unwrap();
        assert!(guard_at < src.find("for (const entry").unwrap());
    }

    #[test]
    fn materialize_writes_once_and_is_idempotent() {
        let root = std::env::temp_dir().join(format!("pi-acp-test-{}", uuid::Uuid::new_v4()));
        let path = materialize_extension(&root).unwrap();
        assert_eq!(path, root.join("pi-acp-bridge.ts"));
        let first = std::fs::metadata(&path).unwrap();
        assert_eq!(first.permissions().mode() & 0o777, 0o644);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), EXTENSION_SOURCE);

        let again = materialize_extension(&root).unwrap();
        assert_eq!(again, path);
        let second = std::fs::metadata(&path).unwrap();
        assert_eq!(first.modified().unwrap(), second.modified().unwrap());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), EXTENSION_SOURCE);

        std::fs::write(&path, "stale").unwrap();
        materialize_extension(&root).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), EXTENSION_SOURCE);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn bridge_registers_each_server_independently() {
        let src = EXTENSION_SOURCE;
        assert!(src.contains("PI_ACP_MCP_SERVERS"));
        let loop_at = src.find("for (const entry").unwrap();
        let body = &src[loop_at..];
        let try_at = body.find("try {").unwrap();
        let reg_at = body.find("registerMcpServer").unwrap();
        let catch_at = body.find("catch").unwrap();
        assert!(try_at < reg_at && reg_at < catch_at);
        assert!(body[catch_at..].contains("report("));
    }

    fn temp_root() -> PathBuf {
        std::env::temp_dir().join(format!("pi-acp-mb-{}", uuid::Uuid::new_v4()))
    }

    fn sample_entries() -> Vec<BridgeEntry> {
        let server = McpServer::Stdio(McpServerStdio::new("fs", "/bin/mcp"));
        to_bridge_entries(&[server]).unwrap()
    }

    #[test]
    fn servers_file_is_private_and_holds_serialized_entries() {
        let root = temp_root();
        let entries = sample_entries();
        let file = ServersFile::write(&root, "S", &entries).unwrap();
        let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(file.path()), 0o600);
        let dir = file.path().parent().unwrap();
        assert_eq!(mode(dir), 0o700);
        assert_eq!(dir.parent().unwrap(), root.join("pig-mcp"));
        assert_eq!(file.cache_root(), Some(root.as_path()));
        assert_eq!(
            std::fs::read_to_string(file.path()).unwrap(),
            serialize_env(&entries).unwrap()
        );
        let other = ServersFile::write(&root, "S", &entries).unwrap();
        assert_ne!(other.path(), file.path());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn servers_file_remove_deletes_dir_and_is_idempotent() {
        let root = temp_root();
        let file = ServersFile::write(&root, "S", &sample_entries()).unwrap();
        let dir = file.path().parent().unwrap().to_path_buf();
        file.remove();
        assert!(!file.path().exists() && !dir.exists());
        file.remove();
        std::fs::remove_dir_all(&root).unwrap();
    }

    fn make_exe(dir: &Path, name: &str, mode: u32) -> PathBuf {
        std::fs::create_dir_all(dir).unwrap();
        let path = dir.join(name);
        std::fs::write(&path, b"x").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(mode)).unwrap();
        path
    }

    #[test]
    fn pig_bridge_prefers_env_then_current_exe_dir() {
        let root = temp_root();
        let env_exe = make_exe(&root.join("a"), "custom", 0o755);
        let beside = make_exe(&root.join("b"), "pi-acp-pig-bridge", 0o755);
        let adapter = root.join("b").join("pi-acp");
        let located = locate_pig_bridge(
            |k| (k == "PI_ACP_PIG_BRIDGE").then(|| env_exe.display().to_string()),
            || Ok(adapter.clone()),
        );
        assert_eq!(located.unwrap(), env_exe);
        assert_eq!(
            locate_pig_bridge(|_| None, || Ok(adapter.clone())).unwrap(),
            beside
        );
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn pig_bridge_falls_back_to_the_canonical_exe_dir_for_symlinks() {
        let root = temp_root();
        let real = make_exe(&root.join("a"), "pi-acp-pig-bridge", 0o755);
        let binary = root.join("a").join("pi-acp");
        std::fs::write(&binary, b"x").unwrap();
        let link_dir = root.join("b");
        std::fs::create_dir_all(&link_dir).unwrap();
        let link = link_dir.join("pi-acp");
        std::os::unix::fs::symlink(&binary, &link).unwrap();
        let found = locate_pig_bridge(|_| None, || Ok(link.clone())).unwrap();
        assert_eq!(
            std::fs::canonicalize(&found).unwrap(),
            std::fs::canonicalize(&real).unwrap()
        );
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn pig_bridge_errors_when_not_an_executable_file() {
        let root = temp_root();
        let plain = make_exe(&root, "plain", 0o644);
        let from_env = locate_pig_bridge(
            |_| Some(plain.display().to_string()),
            || Ok(root.join("pi-acp")),
        )
        .unwrap_err();
        assert_eq!(i32::from(from_env.code), -32005);
        assert!(from_env.message.contains("PI_ACP_PIG_BRIDGE"));
        assert!(from_env.message.contains(&plain.display().to_string()));
        let beside = locate_pig_bridge(|_| None, || Ok(root.join("pi-acp"))).unwrap_err();
        assert!(beside.message.contains("pi-acp-pig-bridge"));
        std::fs::remove_dir_all(&root).unwrap();
    }
}
