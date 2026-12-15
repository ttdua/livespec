//! ACP method dispatch: `initialize` and pi discovery here; the
//! per-session requests live in [`crate::sessions`].

use std::path::PathBuf;

use agent_client_protocol::v1::schema::{
    CloseSessionResponse, Error as AcpError, NewSessionRequest, NewSessionResponse,
    ResumeSessionRequest, ResumeSessionResponse, SetSessionConfigOptionResponse,
};
use serde::Serialize;
use serde_json::{Value, json};
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::discovery::{self, DiscoveryError};
use crate::launch::SpawnSpec;
use crate::rpc::{codes, parse_params};
use crate::runtime_kind::Runtime;
use crate::session::{self, OpenRequest, Session, session_not_found};
use crate::sessions::Sessions;
use crate::sink::{Outbound, SessionSink};

pub struct Adapter {
    runtime: Runtime,
    outbound_tx: Option<Outbound>,
    outbound_rx: Option<mpsc::UnboundedReceiver<Value>>,
    /// Discovery result; the version check runs once in `initialize`.
    pi: Result<PathBuf, DiscoveryError>,
    version_check: Option<Result<(), DiscoveryError>>,
    /// `clientCapabilities.session.notices` was present in `initialize`.
    client_notices: bool,
    sessions: Sessions,
}

impl Adapter {
    pub fn new(runtime: Runtime, pi: Result<PathBuf, DiscoveryError>) -> Self {
        let (tx, rx) = mpsc::unbounded_channel();
        Self {
            runtime,
            pi,
            version_check: None,
            outbound_tx: Some(tx),
            outbound_rx: Some(rx),
            client_notices: false,
            sessions: Sessions::default(),
        }
    }

    /// Hand the receiving end of the outbound queue to the transport.
    /// May be called once; a second call yields a closed receiver.
    pub fn take_outbound(&mut self) -> mpsc::UnboundedReceiver<Value> {
        self.outbound_rx.take().unwrap_or_else(|| {
            let (_tx, rx) = mpsc::unbounded_channel();
            rx
        })
    }

    /// A sender into the outbound queue (detached by in-flight turns).
    pub fn outbound(&self) -> Outbound {
        self.outbound_tx.clone().unwrap_or_else(|| {
            let (tx, _rx) = mpsc::unbounded_channel();
            tx
        })
    }

    /// Stdin reached EOF: let in-flight turns finish (idle drains stop
    /// first, as they hold outbound senders), then reap every pi and
    /// drop the adapter's own sender, so the queue ends once every turn
    /// has queued its response.
    pub async fn shutdown(&mut self) {
        self.sessions.settle_turns().await;
        self.sessions.close_all().await;
        self.outbound_tx = None;
    }

    pub async fn handle_request(&mut self, method: &str, params: Value) -> Result<Value, AcpError> {
        match method {
            "initialize" => self.initialize(&params).await,
            "session/new" => self.session_new(params).await,
            "session/resume" => self.session_resume(params).await,
            "session/close" => {
                self.sessions.close(params).await?;
                encode(&CloseSessionResponse::new())
            }
            "_session/steering" => self.sessions.steer(params).await,
            "session/set_config_option" => {
                let session = self.sessions.set_config_option(params).await?;
                encode(&SetSessionConfigOptionResponse::new(
                    session.config_options.clone(),
                ))
            }
            _ => Err(method_not_found(method)),
        }
    }

    async fn initialize(&mut self, params: &Value) -> Result<Value, AcpError> {
        self.ensure_supported_pi().await?;
        self.client_notices = params
            .pointer("/clientCapabilities/session/notices")
            .is_some_and(|v| !v.is_null());
        // Only ACP v1 is spoken: echo 1, answer 1 for anything else.
        Ok(json!({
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
        }))
    }

    /// Resolve and version-check pi once; the outcome is cached.
    async fn ensure_supported_pi(&mut self) -> Result<PathBuf, DiscoveryError> {
        let path = self.pi.clone()?;
        if self.version_check.is_none() {
            let outcome = discovery::check_version(self.runtime, &path)
                .await
                .map(|_| ());
            self.version_check = Some(outcome);
        }
        match &self.version_check {
            Some(Err(e)) => Err(e.clone()),
            _ => Ok(path),
        }
    }

    async fn session_new(&mut self, params: Value) -> Result<Value, AcpError> {
        let request: NewSessionRequest = parse_params("session/new", params)?;
        let session_id = Uuid::new_v4().to_string();
        let spec = self
            .validated_spec(OpenRequest {
                session_id: session_id.clone(),
                cwd: &request.cwd,
                mcp_servers: &request.mcp_servers,
                meta: request.meta.as_ref(),
            })
            .await?;
        let session = self.spawn_session(&session_id, spec).await?;
        let response = NewSessionResponse::new(session_id.clone())
            .config_options(session.config_options.clone());
        self.sessions.insert(session_id, session);
        encode(&response)
    }

    async fn session_resume(&mut self, params: Value) -> Result<Value, AcpError> {
        let request: ResumeSessionRequest = parse_params("session/resume", params)?;
        let session_id = request.session_id.to_string();
        let open = OpenRequest {
            session_id: session_id.clone(),
            cwd: &request.cwd,
            mcp_servers: &request.mcp_servers,
            meta: request.meta.as_ref(),
        };
        // Validate before touching a live session of the same id.
        let spec = self.validated_spec(open).await?;
        // Resuming a session this adapter already runs restarts it with
        // the request's servers and `_meta`; two pi processes must never
        // share one session file. Such a session is known to exist, so
        // an empty conversation is not "not found".
        let live = self.sessions.close_if_open(&session_id).await;
        let session = match self.spawn_session(&session_id, spec).await {
            Ok(session) => session,
            Err(e) => {
                if live {
                    self.sessions.mark_closed(&session_id);
                }
                return Err(e);
            }
        };
        if !live && !session.had_messages() {
            session.close().await;
            return Err(session_not_found(&session_id));
        }
        let response = ResumeSessionResponse::new().config_options(session.config_options.clone());
        self.sessions.insert(session_id, session);
        encode(&response)
    }

    async fn validated_spec(&mut self, request: OpenRequest<'_>) -> Result<SpawnSpec, AcpError> {
        // Request validation first: pi is only checked (and `pi --version`
        // only run, when `initialize` was skipped) for a valid request.
        let validated = session::validate_open(request, self.runtime, |k| std::env::var(k).ok())?;
        match self.ensure_supported_pi().await {
            Ok(program) => Ok(validated.into_spec(self.runtime, program)),
            Err(e) => {
                validated.discard();
                Err(e.into())
            }
        }
    }

    async fn spawn_session(&self, session_id: &str, spec: SpawnSpec) -> Result<Session, AcpError> {
        let sink = SessionSink::new(session_id.to_owned(), self.outbound(), self.client_notices);
        Session::open(spec, sink).await
    }

    /// Called by the transport once the response to the last request is
    /// queued: sessions it announced may now emit updates.
    pub fn after_response(&mut self) {
        self.sessions.after_response();
    }

    pub async fn handle_notification(&mut self, method: &str, params: Value) {
        if method == "session/cancel" {
            self.sessions.cancel(params).await;
        }
    }

    /// Start a detached `session/prompt` turn. The turn answers through
    /// the outbound queue; an `Err` here is answered by the transport.
    pub async fn start_prompt(&mut self, id: Value, params: Value) -> Result<(), AcpError> {
        self.sessions.start_prompt(id, params).await
    }
}

fn encode(response: &impl Serialize) -> Result<Value, AcpError> {
    serde_json::to_value(response).map_err(AcpError::into_internal_error)
}

fn method_not_found(method: &str) -> AcpError {
    AcpError::new(
        codes::METHOD_NOT_FOUND,
        format!("Method not found: {method}"),
    )
}
