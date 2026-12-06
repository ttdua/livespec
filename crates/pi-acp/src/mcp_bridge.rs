//! ACP MCP servers → `PI_ACP_MCP_SERVERS` entries and the embedded pi extension.

use std::collections::BTreeMap;
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

use agent_client_protocol::v1::schema::{Error as AcpError, McpServer};
use serde::Serialize;

// Consumed by the session wiring in the next task.
#[cfg_attr(not(test), allow(dead_code))]
pub const MCP_SERVERS_ENV: &str = "PI_ACP_MCP_SERVERS";
const EXPOSURE: &str = "direct";
const EXTENSION_FILE: &str = "pi-acp-bridge.ts";
const EXTENSION_SOURCE: &str = include_str!("../extension/pi-acp-bridge.ts");

/// One server as the embedded extension expects it.
#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BridgeEntry {
    pub name: String,
    pub config: BridgeConfig,
}

#[cfg_attr(not(test), allow(dead_code))]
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

#[cfg_attr(not(test), allow(dead_code))]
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
#[cfg_attr(not(test), allow(dead_code))]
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
                    .map(|v| (v.name.clone(), v.value.clone()))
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
                    .map(|h| (h.name.clone(), h.value.clone()))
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

/// JSON for `PI_ACP_MCP_SERVERS`; `None` when there is nothing to register.
#[cfg_attr(not(test), allow(dead_code))]
pub fn serialize_env(entries: &[BridgeEntry]) -> Option<String> {
    if entries.is_empty() {
        return None;
    }
    serde_json::to_string(entries).ok()
}

/// `${XDG_CACHE_HOME:-$HOME/.cache}/pi-acp/<version>`.
#[cfg_attr(not(test), allow(dead_code))]
pub fn cache_root(get_env: impl Fn(&str) -> Option<String>) -> PathBuf {
    let base = get_env("XDG_CACHE_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(get_env("HOME").unwrap_or_default()).join(".cache"));
    base.join("pi-acp").join(env!("CARGO_PKG_VERSION"))
}

/// Write the embedded extension under `cache_root` (atomically, only if changed).
#[cfg_attr(not(test), allow(dead_code))]
pub fn materialize_extension(cache_root: &Path) -> io::Result<PathBuf> {
    let target = cache_root.join(EXTENSION_FILE);
    if std::fs::read_to_string(&target).is_ok_and(|current| current == EXTENSION_SOURCE) {
        return Ok(target);
    }
    std::fs::create_dir_all(cache_root)?;
    let temp = cache_root.join(format!(".{EXTENSION_FILE}.{}.tmp", std::process::id()));
    std::fs::write(&temp, EXTENSION_SOURCE)?;
    let finish = std::fs::set_permissions(&temp, std::fs::Permissions::from_mode(0o644))
        .and_then(|()| std::fs::rename(&temp, &target));
    if finish.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    finish.map(|()| target)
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
        assert_eq!(xdg, PathBuf::from("/xdg/pi-acp").join(v));
        let home = cache_root(|k| match k {
            "XDG_CACHE_HOME" => Some(String::new()),
            "HOME" => Some("/h".into()),
            _ => None,
        });
        assert_eq!(home, PathBuf::from("/h/.cache/pi-acp").join(v));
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
        assert!(body.contains("console.error"));
    }
}
