//! ACP method dispatch. `initialize` is implemented; the rest answer `-32601`.

use std::path::PathBuf;

use agent_client_protocol::v1::schema::Error as AcpError;
use serde_json::{Value, json};
use tokio::sync::mpsc;

use crate::discovery::{self, DiscoveryError};
use crate::rpc::codes;

/// Queue of frames (responses and notifications) destined for stdout.
pub type Outbound = mpsc::UnboundedSender<Value>;

pub struct Adapter {
    outbound_tx: Option<Outbound>,
    outbound_rx: Option<mpsc::UnboundedReceiver<Value>>,
    /// Discovery result; the version check runs once in `initialize`.
    pi: Result<PathBuf, DiscoveryError>,
    version_check: Option<Result<(), DiscoveryError>>,
}

impl Adapter {
    pub fn new(pi: Result<PathBuf, DiscoveryError>) -> Self {
        let (tx, rx) = mpsc::unbounded_channel();
        Self {
            pi,
            version_check: None,
            outbound_tx: Some(tx),
            outbound_rx: Some(rx),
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
            _ => Err(method_not_found(method)),
        }
    }

    async fn initialize(&mut self, params: &Value) -> Result<Value, AcpError> {
        self.ensure_supported_pi().await?;
        // Only ACP v1 is spoken: echo 1, answer 1 for anything else.
        let _requested = params.get("protocolVersion");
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
    async fn ensure_supported_pi(&mut self) -> Result<(), DiscoveryError> {
        if let Some(cached) = &self.version_check {
            return cached.clone();
        }
        let outcome = match &self.pi {
            Ok(path) => discovery::check_version(path).await.map(|_| ()),
            Err(e) => Err(e.clone()),
        };
        self.version_check = Some(outcome.clone());
        outcome
    }

    pub async fn handle_notification(&mut self, _method: &str, _params: Value) {}

    /// Start a detached `session/prompt` turn. The turn answers through
    /// the outbound queue; an `Err` here is answered by the transport.
    pub async fn start_prompt(&mut self, _id: Value, _params: Value) -> Result<(), AcpError> {
        Err(method_not_found("session/prompt"))
    }
}

fn method_not_found(method: &str) -> AcpError {
    AcpError::new(
        codes::METHOD_NOT_FOUND,
        format!("Method not found: {method}"),
    )
}
