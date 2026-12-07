//! The Sentry trace of one `session/prompt` turn (design D9): an
//! `acp.turn` transaction continuing the daemon's trace from the
//! request `_meta`, with one `acp.tool` child span per tool execution.

use std::collections::HashMap;
use std::sync::Arc;

use sentry::protocol::SpanStatus;
use sentry::{Hub, Span, Transaction, TransactionContext};
use serde_json::{Map, Value};

/// `_meta` keys carrying the daemon's trace (public ACP contract).
pub const SENTRY_TRACE_KEY: &str = "sentry-trace";
pub const BAGGAGE_KEY: &str = "baggage";

const TURN_NAME: &str = "turn";
const TURN_OP: &str = "acp.turn";
const TOOL_OP: &str = "acp.tool";

/// The trace of one turn. Its hub carries the transaction on its scope,
/// so events captured while the turn future runs on that hub (a panic
/// included) belong to the turn's trace. Dropped unfinished (a panic
/// unwinding the turn), the transaction ends with an internal error.
pub struct TurnTrace {
    hub: Arc<Hub>,
    transaction: Option<Transaction>,
    tools: HashMap<String, Span>,
}

impl TurnTrace {
    /// Continue the trace in `meta` (`sentry-trace`, `baggage`); absent or
    /// malformed values start a new trace.
    pub fn continue_from(meta: Option<&Map<String, Value>>) -> TurnTrace {
        let headers = [SENTRY_TRACE_KEY, BAGGAGE_KEY]
            .into_iter()
            .filter_map(|key| Some((key, meta?.get(key)?.as_str()?)));
        let context = TransactionContext::continue_from_headers(TURN_NAME, TURN_OP, headers);
        let hub = Arc::new(Hub::new_from_top(Hub::current()));
        let transaction = hub.start_transaction(context);
        hub.configure_scope(|scope| scope.set_span(Some(transaction.clone().into())));
        TurnTrace {
            hub,
            transaction: Some(transaction),
            tools: HashMap::new(),
        }
    }

    /// The per-turn hub to bind the turn future to.
    pub fn hub(&self) -> Arc<Hub> {
        Arc::clone(&self.hub)
    }

    /// Open the `acp.tool` span of tool call `id`, named after the tool.
    pub fn tool_started(&mut self, id: &str, name: &str) {
        if let Some(transaction) = &self.transaction {
            let span = transaction.start_child(TOOL_OP, name);
            if let Some(previous) = self.tools.insert(id.to_owned(), span) {
                close(previous, SpanStatus::Cancelled);
            }
        }
    }

    /// Close the span of tool call `id`; a failed tool gets an error status.
    pub fn tool_ended(&mut self, id: &str, failed: bool) {
        if let Some(span) = self.tools.remove(id) {
            let status = if failed {
                SpanStatus::InternalError
            } else {
                SpanStatus::Ok
            };
            close(span, status);
        }
    }

    /// End the turn: open tool spans are cancelled, the transaction is
    /// sent with `status`. Later calls do nothing.
    pub fn finish(&mut self, status: SpanStatus) {
        for (_, span) in self.tools.drain() {
            close(span, SpanStatus::Cancelled);
        }
        if let Some(transaction) = self.transaction.take() {
            transaction.set_status(status);
            transaction.finish();
        }
    }
}

impl Drop for TurnTrace {
    fn drop(&mut self) {
        self.finish(SpanStatus::InternalError);
    }
}

fn close(span: Span, status: SpanStatus) {
    span.set_status(status);
    span.finish();
}

#[cfg(test)]
mod tests {
    use super::*;
    use sentry::protocol::{EnvelopeItem, Transaction as Txn};
    use sentry::{ClientOptions, Envelope};

    const TRACE: &str = "0123456789abcdef0123456789abcdef";
    const PARENT: &str = "0123456789abcdef";

    fn capture(f: impl FnOnce()) -> Vec<Envelope> {
        sentry::test::with_captured_envelopes_options(
            f,
            ClientOptions::new().traces_sample_rate(1.0),
        )
    }

    fn transactions(envelopes: &[Envelope]) -> Vec<Txn<'static>> {
        envelopes
            .iter()
            .flat_map(|e| e.items())
            .filter_map(|item| match item {
                EnvelopeItem::Transaction(t) => Some((**t).clone()),
                _ => None,
            })
            .collect()
    }

    fn meta(sentry_trace: &str) -> Map<String, Value> {
        let mut meta = Map::new();
        meta.insert(SENTRY_TRACE_KEY.into(), sentry_trace.into());
        meta.insert(BAGGAGE_KEY.into(), "sentry-environment=dev".into());
        meta
    }

    fn trace_context(t: &Txn<'static>) -> sentry::protocol::TraceContext {
        match t.contexts.get("trace") {
            Some(sentry::protocol::Context::Trace(trace)) => (**trace).clone(),
            other => panic!("no trace context: {other:?}"),
        }
    }

    #[test]
    fn continues_a_valid_sentry_trace() {
        let sent = transactions(&capture(|| {
            let mut trace = TurnTrace::continue_from(Some(&meta(&format!("{TRACE}-{PARENT}-1"))));
            trace.finish(SpanStatus::Ok);
        }));
        assert_eq!(sent.len(), 1);
        let context = trace_context(&sent[0]);
        assert_eq!(context.trace_id.to_string(), TRACE);
        assert_eq!(
            context.parent_span_id.map(|s| s.to_string()).as_deref(),
            Some(PARENT)
        );
        assert_eq!(context.op.as_deref(), Some(TURN_OP));
        assert_eq!(context.status, Some(SpanStatus::Ok));
    }

    #[test]
    fn malformed_or_absent_trace_starts_a_new_one() {
        let sent = transactions(&capture(|| {
            TurnTrace::continue_from(Some(&meta(&format!("{TRACE}-zz")))).finish(SpanStatus::Ok);
            TurnTrace::continue_from(None).finish(SpanStatus::Ok);
            TurnTrace::continue_from(Some(&Map::new())).finish(SpanStatus::Ok);
        }));
        assert_eq!(sent.len(), 3);
        for t in &sent {
            let context = trace_context(t);
            assert_ne!(context.trace_id.to_string(), TRACE);
            assert_eq!(context.parent_span_id, None);
        }
    }

    #[test]
    fn tools_become_child_spans() {
        let sent = transactions(&capture(|| {
            let mut trace = TurnTrace::continue_from(Some(&meta(&format!("{TRACE}-{PARENT}-1"))));
            trace.tool_started("c1", "bash");
            trace.tool_started("c2", "read");
            trace.tool_ended("c1", false);
            trace.tool_ended("c2", true);
            trace.tool_ended("unknown", true);
            trace.finish(SpanStatus::Ok);
        }));
        let turn_span = trace_context(&sent[0]).span_id;
        let mut spans: Vec<_> = sent[0]
            .spans
            .iter()
            .map(|s| {
                (
                    s.description.clone(),
                    s.op.clone(),
                    s.status,
                    s.parent_span_id,
                )
            })
            .collect();
        spans.sort_by(|a, b| a.0.cmp(&b.0));
        assert_eq!(
            spans,
            [
                (
                    Some("bash".into()),
                    Some(TOOL_OP.into()),
                    Some(SpanStatus::Ok),
                    Some(turn_span)
                ),
                (
                    Some("read".into()),
                    Some(TOOL_OP.into()),
                    Some(SpanStatus::InternalError),
                    Some(turn_span)
                ),
            ]
        );
        assert!(
            sent[0]
                .spans
                .iter()
                .all(|s| s.trace_id.to_string() == TRACE)
        );
    }

    #[test]
    fn open_tools_are_cancelled_at_finish() {
        let sent = transactions(&capture(|| {
            let mut trace = TurnTrace::continue_from(None);
            trace.tool_started("c1", "bash");
            trace.finish(SpanStatus::Cancelled);
        }));
        assert_eq!(sent[0].spans.len(), 1);
        assert_eq!(sent[0].spans[0].status, Some(SpanStatus::Cancelled));
    }

    #[test]
    fn events_on_the_turn_hub_carry_the_trace() {
        let envelopes = capture(|| {
            let trace = TurnTrace::continue_from(Some(&meta(&format!("{TRACE}-{PARENT}-1"))));
            Hub::run(trace.hub(), || {
                sentry::capture_message("inside", sentry::Level::Error);
            });
        });
        let event = envelopes
            .iter()
            .find_map(|e| e.event().cloned())
            .expect("event captured");
        let Some(sentry::protocol::Context::Trace(context)) = event.contexts.get("trace") else {
            panic!("no trace context on {event:?}");
        };
        assert_eq!(context.trace_id.to_string(), TRACE);
    }

    #[test]
    fn dropped_unfinished_ends_with_internal_error() {
        let sent = transactions(&capture(|| {
            drop(TurnTrace::continue_from(None));
        }));
        assert_eq!(sent.len(), 1);
        assert_eq!(
            trace_context(&sent[0]).status,
            Some(SpanStatus::InternalError)
        );
    }
}
