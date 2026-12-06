//! One ACP session: its validated spawn spec, its pi process and the
//! state turns share.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use agent_client_protocol::v1::schema::{Error as AcpError, McpServer, SessionConfigOption};
use serde_json::{Map, Value, json};
use tokio::sync::mpsc;

use crate::config_options;
use crate::launch::SpawnSpec;
use crate::mcp_bridge::{BridgeEntry, cache_root, materialize_extension, to_bridge_entries};
use crate::rpc::codes;
use crate::runtime::PiRuntime;
use crate::session_meta::SessionMeta;

/// The pi events receiver while the session is idle, plus the runtime
/// generation it belongs to. A turn takes `rx` and gives it back when
/// it ends.
#[expect(dead_code, reason = "drained by turns (Task 5)")]
pub struct EventTap {
    pub rx: Option<mpsc::UnboundedReceiver<Value>>,
    pub generation: u64,
}

/// Cross-turn state of one session (filled in by the turn tasks).
#[derive(Debug, Default)]
pub struct TurnState {}

pub struct Session {
    #[expect(dead_code, reason = "respawn after a crash reuses it (Task 6)")]
    pub spec: SpawnSpec,
    pub runtime: PiRuntime,
    #[expect(dead_code, reason = "drained by turns (Task 5)")]
    pub events: Arc<Mutex<EventTap>>,
    #[expect(dead_code, reason = "used by turns (Task 5)")]
    pub turn: Arc<TurnState>,
    pub config_options: Vec<SessionConfigOption>,
    /// Whether the client advertised `clientCapabilities.session.notices`.
    pub client_notices: bool,
    /// Whether pi reported a non-empty conversation at the last check.
    pub had_messages: bool,
}

/// The request fields `session/new` and `session/resume` share.
pub struct OpenRequest<'a> {
    pub session_id: String,
    pub cwd: &'a Path,
    pub mcp_servers: &'a [McpServer],
    pub meta: Option<&'a Map<String, Value>>,
}

impl Session {
    /// Spawn pi from `spec` and read its config options. On failure the
    /// process is reaped before the error is returned.
    ///
    /// # Errors
    /// `-32005` when pi cannot be spawned or does not answer.
    pub async fn open(spec: SpawnSpec) -> Result<Session, AcpError> {
        let (runtime, events_rx) = PiRuntime::spawn(&spec)?;
        let (config_options, state) = match config_options::refresh(&runtime).await {
            Ok(refreshed) => refreshed,
            Err(e) => {
                runtime.reap().await;
                return Err(e.into());
            }
        };
        Ok(Session {
            spec,
            runtime,
            events: Arc::new(Mutex::new(EventTap {
                rx: Some(events_rx),
                generation: 0,
            })),
            turn: Arc::default(),
            config_options,
            client_notices: false,
            had_messages: state.message_count > 0,
        })
    }

    /// Terminate and reap the pi process.
    pub async fn close(&self) {
        self.runtime.reap().await;
    }
}

/// A validated new/resume request; only the pi program is missing.
pub struct ValidatedOpen {
    cwd: PathBuf,
    session_id: String,
    meta: SessionMeta,
    mcp: Vec<BridgeEntry>,
    bridge_path: Option<PathBuf>,
}

impl ValidatedOpen {
    pub fn into_spec(self, program: PathBuf) -> SpawnSpec {
        SpawnSpec {
            program,
            cwd: self.cwd,
            session_id: self.session_id,
            meta: self.meta,
            mcp: self.mcp,
            bridge_path: self.bridge_path,
        }
    }
}

/// Validate a new/resume request, in order: absolute `cwd`,
/// `_meta.piAcp`, MCP transports, then (only with MCP servers) the
/// bridge extension file. Nothing is spawned here.
///
/// # Errors
/// `-32602` for invalid input; `-32005` when the bridge cannot be written.
pub fn validate_open(
    request: OpenRequest<'_>,
    get_env: impl Fn(&str) -> Option<String>,
) -> Result<ValidatedOpen, AcpError> {
    ensure_absolute_cwd(request.cwd)?;
    let meta = SessionMeta::parse(request.meta)?;
    let mcp = to_bridge_entries(request.mcp_servers)?;
    let bridge_path = if mcp.is_empty() {
        None
    } else {
        Some(write_bridge(&get_env)?)
    };
    Ok(ValidatedOpen {
        cwd: request.cwd.to_path_buf(),
        session_id: request.session_id,
        meta,
        mcp,
        bridge_path,
    })
}

/// `-32602` unless `cwd` is absolute.
fn ensure_absolute_cwd(cwd: &Path) -> Result<(), AcpError> {
    if cwd.is_absolute() {
        return Ok(());
    }
    Err(AcpError::new(
        codes::INVALID_PARAMS,
        format!("cwd must be an absolute path, got `{}`", cwd.display()),
    ))
}

fn write_bridge(get_env: &impl Fn(&str) -> Option<String>) -> Result<PathBuf, AcpError> {
    let root = cache_root(get_env).ok_or_else(|| {
        AcpError::new(
            codes::RUNTIME_FAILURE,
            "cannot write MCP bridge: no cache directory (set XDG_CACHE_HOME or HOME)",
        )
    })?;
    materialize_extension(&root).map_err(|e| {
        AcpError::new(
            codes::RUNTIME_FAILURE,
            format!("cannot write MCP bridge to {}: {e}", root.display()),
        )
    })
}

/// `-32002` for a session id this adapter does not know.
pub fn session_not_found(session_id: &str) -> AcpError {
    AcpError::new(
        codes::SESSION_NOT_FOUND,
        format!("session not found: {session_id}"),
    )
    .data(json!({"sessionId": session_id}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use agent_client_protocol::v1::schema::{McpServerSse, McpServerStdio};

    fn request<'a>(cwd: &'a Path, servers: &'a [McpServer]) -> OpenRequest<'a> {
        OpenRequest {
            session_id: "S".into(),
            cwd,
            mcp_servers: servers,
            meta: None,
        }
    }

    fn code(err: &AcpError) -> i32 {
        i32::from(err.code)
    }

    fn build_spawn_spec(
        program: PathBuf,
        request: OpenRequest<'_>,
        get_env: impl Fn(&str) -> Option<String>,
    ) -> Result<SpawnSpec, AcpError> {
        validate_open(request, get_env).map(|v| v.into_spec(program))
    }

    #[test]
    fn relative_cwd_is_invalid_params() {
        let err =
            build_spawn_spec("/pi".into(), request(Path::new("rel"), &[]), |_| None).unwrap_err();
        assert_eq!(code(&err), -32602);
    }

    #[test]
    fn meta_is_checked_before_mcp() {
        let mut meta = Map::new();
        meta.insert("piAcp".into(), json!("not an object"));
        let sse = [McpServer::Sse(McpServerSse::new("legacy", "https://x"))];
        let mut req = request(Path::new("/w"), &sse);
        req.meta = Some(&meta);
        let err = build_spawn_spec("/pi".into(), req, |_| None).unwrap_err();
        assert!(err.message.contains("piAcp"), "{}", err.message);
    }

    #[test]
    fn missing_cache_dir_is_runtime_failure() {
        let stdio = [McpServer::Stdio(McpServerStdio::new("fs", "/bin/x"))];
        let err =
            build_spawn_spec("/pi".into(), request(Path::new("/w"), &stdio), |_| None).unwrap_err();
        assert_eq!(code(&err), -32005);
    }

    #[test]
    fn no_servers_skip_the_bridge() {
        let spec = build_spawn_spec("/pi".into(), request(Path::new("/w"), &[]), |_| None).unwrap();
        assert_eq!(spec.bridge_path, None);
        assert_eq!(spec.session_id, "S");
        assert_eq!(spec.cwd, PathBuf::from("/w"));
    }

    #[test]
    fn not_found_carries_session_id() {
        let err = session_not_found("abc");
        assert_eq!(code(&err), -32002);
        assert_eq!(err.data, Some(json!({"sessionId": "abc"})));
    }
}
