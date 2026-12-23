//! One ACP session: its validated spawn spec, its pi process and the
//! state turns share.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::Ordering;

use agent_client_protocol::v1::schema::{Error as AcpError, McpServer, SessionConfigOption};
use serde_json::{Map, Value, json};

use crate::config_options;
use crate::event_tap::{EventHub, spawn_idle_drain};
use crate::launch::SpawnSpec;
use crate::mcp_bridge::{
    Bridge, BridgeEntry, ServersFile, cache_root, locate_pig_bridge, materialize_extension,
    to_bridge_entries,
};
use crate::notice::NoticeKind;
use crate::rpc::codes;
use crate::runtime::PiRuntime;
use crate::runtime_kind::Runtime;
use crate::session_meta::SessionMeta;
use crate::sink::SessionSink;
use crate::turn::TurnState;

/// Sent before the next turn's updates when a respawned pi lost the
/// conversation of a session that had one (design D3).
pub const CONTEXT_LOSS_NOTICE: &str = "⚠️ pi was restarted but this session's earlier context could not be restored; continuing with a fresh context.";

pub struct Session {
    /// Respawn after a crash reuses it; turns read its cwd.
    pub spec: SpawnSpec,
    pub runtime: PiRuntime,
    pub events: Arc<EventHub>,
    pub turn: Arc<TurnState>,
    pub config_options: Vec<SessionConfigOption>,
    pub sink: SessionSink,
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
    /// process is reaped before the error is returned. Events stay
    /// queued until [`Session::start_idle_drain`].
    ///
    /// # Errors
    /// `-32005` when pi cannot be spawned or does not answer.
    pub async fn open(spec: SpawnSpec, sink: SessionSink) -> Result<Session, AcpError> {
        let (runtime, events_rx) = match PiRuntime::spawn(&spec) {
            Ok(spawned) => spawned,
            Err(e) => {
                remove_servers_file(&spec);
                return Err(e.into());
            }
        };
        let (config_options, state) = match config_options::refresh(&runtime).await {
            Ok(refreshed) => refreshed,
            Err(e) => {
                runtime.reap().await;
                remove_servers_file(&spec);
                return Err(e.into());
            }
        };
        let turn = TurnState::default();
        turn.had_messages
            .store(state.message_count > 0, Ordering::SeqCst);
        Ok(Session {
            spec,
            runtime,
            events: EventHub::new(events_rx),
            turn: Arc::new(turn),
            config_options,
            sink,
        })
    }

    /// Start answering dialogs between turns. Called once the response
    /// that announces the session is queued, so no update precedes it.
    pub fn start_idle_drain(&self) {
        spawn_idle_drain(
            Arc::clone(&self.events),
            self.runtime.clone(),
            self.sink.clone(),
        );
    }

    /// Whether pi reported, or a turn produced, an assistant message.
    pub fn had_messages(&self) -> bool {
        self.turn.had_messages.load(Ordering::SeqCst)
    }

    /// Whether pi exited on its own (a crash, unless the session closed).
    pub fn needs_respawn(&self) -> bool {
        self.runtime.is_exited()
    }

    /// Replace an exited pi with a new process spawned from the same
    /// [`SpawnSpec`] (so the same `--session-id` reopens the
    /// conversation), then refresh the options and hand the new event
    /// stream to the tap. A context-loss notice is queued when pi now
    /// reports no messages for a session that had some. On failure the
    /// session keeps its exited runtime, so the next prompt retries.
    ///
    /// # Errors
    /// `-32005` when the bridge cannot be rewritten or pi cannot be
    /// spawned or does not answer.
    pub async fn respawn(&mut self) -> Result<(), AcpError> {
        self.runtime.reap().await;
        restore_bridge(&mut self.spec)?;
        let (runtime, events_rx) = match PiRuntime::spawn(&self.spec) {
            Ok(spawned) => spawned,
            Err(e) => {
                remove_servers_file(&self.spec);
                return Err(e.into());
            }
        };
        let (config_options, state) = match config_options::refresh(&runtime).await {
            Ok(refreshed) => refreshed,
            Err(e) => {
                runtime.reap().await;
                remove_servers_file(&self.spec);
                return Err(e.into());
            }
        };
        if self.had_messages() && state.message_count == 0 {
            eprintln!(
                "pi-acp: session {} restarted without its earlier context",
                self.spec.session_id
            );
            self.sink
                .send_notice(NoticeKind::ContextLost, CONTEXT_LOSS_NOTICE);
        }
        self.turn
            .had_messages
            .store(state.message_count > 0, Ordering::SeqCst);
        self.config_options = config_options;
        self.runtime = runtime;
        self.events.replace_stream(events_rx);
        self.start_idle_drain();
        Ok(())
    }

    /// Stop updates for this session, then terminate and reap pi. A turn
    /// in flight still answers its prompt.
    pub async fn close(&self) {
        self.sink.close();
        self.runtime.reap().await;
        remove_servers_file(&self.spec);
    }
}

/// Delete the PiG server file of `spec`, if any (idempotent).
pub fn remove_servers_file(spec: &SpawnSpec) {
    if let Some(Bridge::Go { servers_file, .. }) = &spec.bridge {
        servers_file.remove();
    }
}

/// Prepare the bridge for a respawn: pi's extension file is written
/// again when it disappeared (for example a cleaned cache), at the path
/// the argv already names; PiG's server file was deleted by the bridge,
/// so a fresh one replaces the previous.
fn restore_bridge(spec: &mut SpawnSpec) -> Result<(), AcpError> {
    match &spec.bridge {
        None => Ok(()),
        Some(Bridge::Ts { path }) => restore_ts_bridge(path),
        Some(Bridge::Go { exe, servers_file }) => {
            servers_file.remove();
            let exe = exe.clone();
            let root = servers_file.cache_root().map(Path::to_path_buf);
            let fresh = write_servers_file(root.as_deref(), &spec.session_id, &spec.mcp)?;
            spec.bridge = Some(Bridge::Go {
                exe,
                servers_file: fresh,
            });
            Ok(())
        }
    }
}

fn restore_ts_bridge(path: &Path) -> Result<(), AcpError> {
    let root = path.parent().ok_or_else(|| {
        AcpError::new(
            codes::RUNTIME_FAILURE,
            format!("invalid MCP bridge path {}", path.display()),
        )
    })?;
    let written = materialize_extension(root).map_err(|e| {
        AcpError::new(
            codes::RUNTIME_FAILURE,
            format!("cannot rewrite MCP bridge to {}: {e}", root.display()),
        )
    })?;
    // The argv names `path`; a file written elsewhere would not load.
    if written != *path {
        return Err(AcpError::new(
            codes::RUNTIME_FAILURE,
            format!(
                "MCP bridge rewritten to {} instead of {}",
                written.display(),
                path.display()
            ),
        ));
    }
    Ok(())
}

fn write_servers_file(
    root: Option<&Path>,
    session_id: &str,
    mcp: &[BridgeEntry],
) -> Result<ServersFile, AcpError> {
    let root = root.ok_or_else(|| {
        AcpError::new(
            codes::RUNTIME_FAILURE,
            "cannot write MCP server file: no cache directory (set XDG_CACHE_HOME or HOME)",
        )
    })?;
    ServersFile::write(root, session_id, mcp).map_err(|e| {
        AcpError::new(
            codes::RUNTIME_FAILURE,
            format!("cannot write MCP server file under {}: {e}", root.display()),
        )
    })
}

/// A validated new/resume request; only the pi program is missing.
pub struct ValidatedOpen {
    cwd: PathBuf,
    session_id: String,
    meta: SessionMeta,
    mcp: Vec<BridgeEntry>,
    bridge: Option<Bridge>,
}

impl ValidatedOpen {
    pub fn into_spec(self, runtime: Runtime, program: PathBuf) -> SpawnSpec {
        SpawnSpec {
            runtime,
            program,
            cwd: self.cwd,
            session_id: self.session_id,
            meta: self.meta,
            mcp: self.mcp,
            bridge: self.bridge,
        }
    }

    /// Drop a request that will not be spawned, deleting its server file.
    pub fn discard(self) {
        if let Some(Bridge::Go { servers_file, .. }) = &self.bridge {
            servers_file.remove();
        }
    }
}

/// Validate a new/resume request, in order: absolute `cwd`,
/// `_meta.piAcp`, MCP transports, then (only with MCP servers) the
/// bridge: pi's extension file, or for PiG the bridge executable and then
/// a private server file. Nothing is spawned here.
///
/// # Errors
/// `-32602` for invalid input; `-32005` when the bridge cannot be written.
pub fn validate_open(
    request: OpenRequest<'_>,
    runtime: Runtime,
    get_env: impl Fn(&str) -> Option<String>,
) -> Result<ValidatedOpen, AcpError> {
    ensure_absolute_cwd(request.cwd)?;
    ensure_pi_session_id(&request.session_id)?;
    let meta = SessionMeta::parse(request.meta)?;
    let mcp = to_bridge_entries(request.mcp_servers)?;
    let bridge = if mcp.is_empty() {
        None
    } else {
        Some(build_bridge(runtime, &request.session_id, &mcp, &get_env)?)
    };
    Ok(ValidatedOpen {
        cwd: request.cwd.to_path_buf(),
        session_id: request.session_id,
        meta,
        mcp,
        bridge,
    })
}

/// `-32602` unless pi would accept the id (`assertValidSessionId` in pi's
/// session-manager: alphanumerics, `.`, `_`, `-`; alphanumeric at both ends).
fn ensure_pi_session_id(id: &str) -> Result<(), AcpError> {
    let edge = |c: Option<char>| c.is_some_and(|c| c.is_ascii_alphanumeric());
    let body = id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
    if body && edge(id.chars().next()) && edge(id.chars().next_back()) {
        return Ok(());
    }
    Err(AcpError::new(
        codes::INVALID_PARAMS,
        format!("sessionId `{id}` is not a valid pi session id"),
    ))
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

fn build_bridge(
    runtime: Runtime,
    session_id: &str,
    mcp: &[BridgeEntry],
    get_env: &impl Fn(&str) -> Option<String>,
) -> Result<Bridge, AcpError> {
    match runtime {
        Runtime::Pi => Ok(Bridge::Ts {
            path: write_bridge(get_env)?,
        }),
        Runtime::Pig => {
            let exe = locate_pig_bridge(get_env, std::env::current_exe)?;
            let root = cache_root(get_env);
            let servers_file = write_servers_file(root.as_deref(), session_id, mcp)?;
            Ok(Bridge::Go { exe, servers_file })
        }
    }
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
        validate_open(request, Runtime::Pi, get_env).map(|v| v.into_spec(Runtime::Pi, program))
    }

    #[test]
    fn session_id_pi_would_reject_is_invalid_params() {
        for id in ["", "-a", "a.", "a b", "a/b", "é"] {
            let mut req = request(Path::new("/w"), &[]);
            req.session_id = id.into();
            let err = build_spawn_spec("/pi".into(), req, |_| None).unwrap_err();
            assert_eq!(code(&err), -32602, "{id}");
        }
        for id in ["S", "a.b_c-d", "11111111-2222-4333-8444-555555555555"] {
            let mut req = request(Path::new("/w"), &[]);
            req.session_id = id.into();
            assert!(
                build_spawn_spec("/pi".into(), req, |_| None).is_ok(),
                "{id}"
            );
        }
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
        assert_eq!(spec.bridge, None);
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
