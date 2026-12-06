//! ACP method dispatch. Task 1 stub: every method answers `-32601`.

use agent_client_protocol::v1::schema::Error as AcpError;
use serde_json::Value;
use tokio::sync::mpsc;

use crate::rpc::codes;

/// Queue of frames (responses and notifications) destined for stdout.
pub type Outbound = mpsc::UnboundedSender<Value>;

pub struct Adapter {
    outbound_tx: Option<Outbound>,
    outbound_rx: Option<mpsc::UnboundedReceiver<Value>>,
}

impl Adapter {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::unbounded_channel();
        Self {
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

    pub async fn handle_request(
        &mut self,
        method: &str,
        _params: Value,
    ) -> Result<Value, AcpError> {
        Err(method_not_found(method))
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
