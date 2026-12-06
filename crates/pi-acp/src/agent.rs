//! ACP method dispatch: `initialize`, the session lifecycle
//! (`session/new`, `session/resume`, `session/close`) and
//! `session/set_config_option`. Turns (`session/prompt`) come later.

use std::collections::HashMap;
use std::path::PathBuf;

use agent_client_protocol::v1::schema::{
    CloseSessionRequest, CloseSessionResponse, Error as AcpError, NewSessionRequest,
    NewSessionResponse, ResumeSessionRequest, ResumeSessionResponse, SetSessionConfigOptionRequest,
    SetSessionConfigOptionResponse,
};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::config_options;
use crate::discovery::{self, DiscoveryError};
use crate::launch::SpawnSpec;
use crate::rpc::codes;
use crate::session::{self, OpenRequest, Session, session_not_found};

/// Queue of frames (responses and notifications) destined for stdout.
pub type Outbound = mpsc::UnboundedSender<Value>;

pub struct Adapter {
    outbound_tx: Option<Outbound>,
    outbound_rx: Option<mpsc::UnboundedReceiver<Value>>,
    /// Discovery result; the version check runs once in `initialize`.
    pi: Result<PathBuf, DiscoveryError>,
    version_check: Option<Result<(), DiscoveryError>>,
    /// `clientCapabilities.session.notices` was present in `initialize`.
    client_notices: bool,
    sessions: HashMap<String, Session>,
}

impl Adapter {
    pub fn new(pi: Result<PathBuf, DiscoveryError>) -> Self {
        let (tx, rx) = mpsc::unbounded_channel();
        Self {
            pi,
            version_check: None,
            outbound_tx: Some(tx),
            outbound_rx: Some(rx),
            client_notices: false,
            sessions: HashMap::new(),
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

    /// Drop the adapter's own sender so the queue ends once every
    /// in-flight task releases its clone.
    pub fn close_outbound(&mut self) {
        self.outbound_tx = None;
    }

    pub async fn handle_request(&mut self, method: &str, params: Value) -> Result<Value, AcpError> {
        match method {
            "initialize" => self.initialize(&params).await,
            "session/new" => self.session_new(params).await,
            "session/resume" => self.session_resume(params).await,
            "session/close" => self.session_close(params).await,
            "session/set_config_option" => self.set_config_option(params).await,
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
        }))
    }

    /// Resolve and version-check pi once; the outcome is cached.
    async fn ensure_supported_pi(&mut self) -> Result<PathBuf, DiscoveryError> {
        let path = self.pi.clone()?;
        if self.version_check.is_none() {
            let outcome = discovery::check_version(&path).await.map(|_| ());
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
        let session = self
            .open_session(OpenRequest {
                session_id: session_id.clone(),
                cwd: &request.cwd,
                mcp_servers: &request.mcp_servers,
                meta: request.meta.as_ref(),
            })
            .await?;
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
        let live = match self.sessions.remove(&session_id) {
            Some(previous) => {
                previous.close().await;
                true
            }
            None => false,
        };
        let session = self.spawn_session(spec).await?;
        if !live && !session.had_messages {
            session.close().await;
            return Err(session_not_found(&session_id));
        }
        let response = ResumeSessionResponse::new().config_options(session.config_options.clone());
        self.sessions.insert(session_id, session);
        encode(&response)
    }

    async fn session_close(&mut self, params: Value) -> Result<Value, AcpError> {
        let request: CloseSessionRequest = parse_params("session/close", params)?;
        let session_id = request.session_id.to_string();
        let session = self
            .sessions
            .remove(&session_id)
            .ok_or_else(|| session_not_found(&session_id))?;
        session.close().await;
        encode(&CloseSessionResponse::new())
    }

    async fn set_config_option(&mut self, params: Value) -> Result<Value, AcpError> {
        let request: SetSessionConfigOptionRequest =
            parse_params("session/set_config_option", params)?;
        let session_id = request.session_id.to_string();
        let session = self
            .sessions
            .get_mut(&session_id)
            .ok_or_else(|| session_not_found(&session_id))?;
        let config_id = request.config_id.to_string();
        let value = request.value.as_value_id().ok_or_else(|| {
            AcpError::new(
                codes::INVALID_PARAMS,
                format!("config option `{config_id}` expects a value id"),
            )
        })?;
        config_options::apply(
            &session.runtime,
            &session.config_options,
            &config_id,
            &value.to_string(),
        )
        .await?;
        // A model switch can change the available thinking levels. The
        // change is applied already, so a failed refresh keeps the last
        // options instead of failing the request.
        match config_options::refresh(&session.runtime).await {
            Ok((options, _state)) => session.config_options = options,
            Err(e) => eprintln!("pi-acp: config options not refreshed: {e}"),
        }
        encode(&SetSessionConfigOptionResponse::new(
            session.config_options.clone(),
        ))
    }

    /// Validate, spawn and refresh one session (new or resume).
    async fn open_session(&mut self, request: OpenRequest<'_>) -> Result<Session, AcpError> {
        let spec = self.validated_spec(request).await?;
        self.spawn_session(spec).await
    }

    async fn validated_spec(&mut self, request: OpenRequest<'_>) -> Result<SpawnSpec, AcpError> {
        // Request validation first: pi is only checked (and `pi --version`
        // only run, when `initialize` was skipped) for a valid request.
        let validated = session::validate_open(request, |k| std::env::var(k).ok())?;
        let program = self.ensure_supported_pi().await?;
        Ok(validated.into_spec(program))
    }

    async fn spawn_session(&self, spec: SpawnSpec) -> Result<Session, AcpError> {
        let mut session = Session::open(spec).await?;
        session.client_notices = self.client_notices;
        Ok(session)
    }

    pub async fn handle_notification(&mut self, _method: &str, _params: Value) {}

    /// Start a detached `session/prompt` turn. The turn answers through
    /// the outbound queue; an `Err` here is answered by the transport.
    pub async fn start_prompt(&mut self, _id: Value, params: Value) -> Result<(), AcpError> {
        let session_id = params
            .get("sessionId")
            .and_then(Value::as_str)
            .unwrap_or_default();
        if !self.sessions.contains_key(session_id) {
            return Err(session_not_found(session_id));
        }
        Err(method_not_found("session/prompt"))
    }
}

fn parse_params<T: DeserializeOwned>(method: &str, params: Value) -> Result<T, AcpError> {
    serde_json::from_value(params).map_err(|e| {
        AcpError::new(
            codes::INVALID_PARAMS,
            format!("invalid params for {method}: {e}"),
        )
    })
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
