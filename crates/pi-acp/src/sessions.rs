//! The session table and the per-session requests: open, resume,
//! close, config changes, prompts and cancellation.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::sync::atomic::Ordering;

use agent_client_protocol::v1::schema::{
    CancelNotification, CloseSessionRequest, Error as AcpError, PromptRequest,
    SetSessionConfigOptionRequest,
};
use sentry::SentryFutureExt;
use serde_json::{Value, json};

use crate::config_options;
use crate::rpc::{self, codes, parse_params};
use crate::session::{Session, session_not_found};
use crate::steering::{SteerOutcome, parse_steer_request};
use crate::turn::{Turn, prompt_text};
use crate::turn_trace::TurnTrace;

#[derive(Default)]
pub struct Sessions {
    open: HashMap<String, Session>,
    /// Sessions announced by the response being sent; their idle drains
    /// start once that response is queued.
    announced: Vec<String>,
    /// Ids closed by `session/close` (or a failed resume), so a steer
    /// can tell them from ids never opened.
    closed: HashSet<String>,
}

impl Sessions {
    /// Add an opened session; its idle drain starts after the response.
    pub fn insert(&mut self, session_id: String, session: Session) {
        self.closed.remove(&session_id);
        self.announced.push(session_id.clone());
        self.open.insert(session_id, session);
    }

    /// Remove and reap a live session; `false` when it is unknown.
    pub async fn close_if_open(&mut self, session_id: &str) -> bool {
        match self.open.remove(session_id) {
            Some(session) => {
                session.close().await;
                true
            }
            None => false,
        }
    }

    /// Stdin EOF: stop the idle drains (they hold outbound senders), then
    /// wait for the running turns to settle and queue their responses.
    pub async fn settle_turns(&self) {
        for session in self.open.values() {
            session.events.begin_close();
        }
        for session in self.open.values() {
            session.events.wait_idle().await;
        }
    }

    /// Close every session (stdin EOF, after [`Sessions::settle_turns`]).
    pub async fn close_all(&mut self) {
        for (_, session) in self.open.drain() {
            session.close().await;
        }
    }

    /// Start the idle drains of the sessions just announced.
    pub fn after_response(&mut self) {
        for session_id in self.announced.drain(..) {
            if let Some(session) = self.open.get(&session_id) {
                session.start_idle_drain();
            }
        }
    }

    pub async fn close(&mut self, params: Value) -> Result<(), AcpError> {
        let request: CloseSessionRequest = parse_params("session/close", params)?;
        let session_id = request.session_id.to_string();
        if self.close_if_open(&session_id).await {
            self.closed.insert(session_id);
            Ok(())
        } else {
            Err(session_not_found(&session_id))
        }
    }

    /// Apply a config option at once, even while a turn streams: pi
    /// applies it to its next step, and `call` is id-correlated, so the
    /// response never waits for the turn.
    pub async fn set_config_option(&mut self, params: Value) -> Result<&Session, AcpError> {
        let request: SetSessionConfigOptionRequest =
            parse_params("session/set_config_option", params)?;
        let session = self.get_mut(&request.session_id.to_string())?;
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
        Ok(session)
    }

    /// Start a detached turn; it answers `id` through the session sink.
    /// A pi that exited since the last turn is respawned first, so a
    /// context-loss notice precedes the turn's own updates.
    pub async fn start_prompt(&mut self, id: Value, params: Value) -> Result<(), AcpError> {
        let request: PromptRequest = parse_params("session/prompt", params)?;
        let session_id = request.session_id.to_string();
        let session = self.get_mut(&session_id)?;
        let lease = session.events.begin_turn().ok_or_else(|| {
            AcpError::new(
                codes::TURN_IN_FLIGHT,
                format!("a turn is already running on session {session_id}"),
            )
            .data(json!({"sessionId": session_id}))
        })?;
        if session.needs_respawn() {
            // On failure the lease drops here and the session stays idle.
            session.respawn().await?;
        }
        session.turn.cancel_requested.store(false, Ordering::SeqCst);
        let steer_token = session.turn.steering.open().await;
        let trace = TurnTrace::continue_from(request.meta.as_ref());
        let hub = trace.hub();
        let sink = session.sink.clone();
        let turn = Turn {
            request_id: id.clone(),
            message: prompt_text(&request.prompt),
            runtime: session.runtime.clone(),
            lease,
            state: Arc::clone(&session.turn),
            cwd: session.spec.cwd.clone(),
            sink: session.sink.clone(),
            trace,
            steer_token,
        };
        let watch = (Arc::clone(&session.turn), session.runtime.clone());
        // Polled on the turn's hub, so a panic is reported under the
        // turn's trace. A panicked turn has released its lease while
        // unwinding; the request is still answered.
        let task = tokio::spawn(turn.run().bind_hub(hub));
        tokio::spawn(async move {
            if let Err(e) = task.await
                && e.is_panic()
            {
                eprintln!("pi-acp: turn panicked; answering with an internal error");
                let (state, runtime) = watch;
                state
                    .steering
                    .finish(steer_token, &runtime, &sink, false)
                    .await;
                sink.respond(rpc::error_response(id, AcpError::internal_error()));
            }
        });
        Ok(())
    }

    /// Remember `session_id` as closed (a resume closed it, then failed).
    pub fn mark_closed(&mut self, session_id: &str) {
        self.closed.insert(session_id.to_owned());
    }

    /// `_session/steering`: steer the running turn, or tell the client to
    /// send a prompt when there is none.
    pub async fn steer(&mut self, params: Value) -> Result<Value, AcpError> {
        let request = parse_steer_request(params)?;
        let Some(session) = self.open.get(&request.session_id) else {
            return Err(if self.closed.contains(&request.session_id) {
                session_not_found(&request.session_id)
            } else {
                AcpError::new(
                    codes::INVALID_PARAMS,
                    format!("unknown session: {}", request.session_id),
                )
            });
        };
        let outcome = session
            .turn
            .steering
            .steer(&session.runtime, &session.sink, &request.message)
            .await;
        match outcome {
            SteerOutcome::NotRunning => Ok(json!({
                "outcome": "promptRequired",
                "reason": "noRunningTurn",
            })),
            SteerOutcome::Queued | SteerOutcome::Handled => Ok(json!({"outcome": "injected"})),
            SteerOutcome::Refused(e) => Err(AcpError::from(e)),
        }
    }

    /// `session/cancel`: flag the running turn (if any) and send pi
    /// `abort` either way. Notifications get no answer, so problems go
    /// to stderr.
    pub async fn cancel(&mut self, params: Value) {
        let notification: CancelNotification = match parse_params("session/cancel", params) {
            Ok(notification) => notification,
            Err(e) => {
                eprintln!("pi-acp: ignoring session/cancel: {}", e.message);
                return;
            }
        };
        let session_id = notification.session_id.to_string();
        let Some(session) = self.open.get(&session_id) else {
            eprintln!("pi-acp: ignoring session/cancel for unknown session {session_id}");
            return;
        };
        session.turn.cancel_requested.store(true, Ordering::SeqCst);
        if let Err(e) = session.runtime.notify("abort", Value::Null).await {
            eprintln!("pi-acp: cannot abort session {session_id}: {e}");
        }
    }

    fn get_mut(&mut self, session_id: &str) -> Result<&mut Session, AcpError> {
        self.open
            .get_mut(session_id)
            .ok_or_else(|| session_not_found(session_id))
    }
}
