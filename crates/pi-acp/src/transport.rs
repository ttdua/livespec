//! Stdio transport loop for ACP over JSON-RPC.
//!
//! Wire contract:
//! - Input: one JSON object per line. Lines are LF-delimited; a trailing
//!   `\r` (CRLF input) is tolerated and stripped. Blank lines are skipped.
//! - Output: exactly one JSON object per LF line, flushed immediately.
//!   Responses never contain `\r`.
//! - Any diagnostics go to stderr; stdout carries frames only.
//!
//! All outbound frames — request responses and `session/update`
//! notifications streamed by in-flight turns — flow through
//! one unbounded queue drained in send order, so global frame order is
//! deterministic: a turn's updates always precede its `session/prompt`
//! response on the wire.
//!
//! `session/prompt` is detached from the read loop: its
//! turn task streams for as long as pi runs while the loop keeps
//! reading, so `session/cancel` reaches the runtime mid-turn. Every
//! other request/notification is handled inline and sequentially.

use std::io;

use crate::agent::Adapter;
use crate::rpc::{self, Incoming};
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::mpsc;

/// Upper bound on a single incoming frame. Guards the unbounded
/// `read_until` allocation against hostile/broken peers.
pub const MAX_FRAME_BYTES: usize = 16 * 1024 * 1024;

/// Run the adapter over `input`/`output` until `input` reaches EOF.
///
/// The read loop interleaves reading inbound frames with draining the
/// adapter's outbound queue, so `session/update` notifications streamed
/// by an in-flight turn reach stdout promptly and in send
/// order — a turn's updates always precede its `session/prompt`
/// response, because the turn sends the response through the same queue
/// only after its last update.
pub async fn run<R, W>(
    mut input: BufReader<R>,
    mut output: W,
    adapter: &mut Adapter,
) -> io::Result<()>
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    let mut outbound_rx = adapter.take_outbound();
    let outbound_tx = adapter.outbound();

    let mut buf = Vec::with_capacity(1024);
    loop {
        buf.clear();
        let read = tokio::select! {
            read = input.read_until(b'\n', &mut buf) => read,
            frame = outbound_rx.recv() => {
                match frame {
                    Some(frame) => {
                        write_frame(&mut output, &frame).await?;
                        continue;
                    }
                    None => input.read_until(b'\n', &mut buf).await,
                }
            }
        }?;
        if read == 0 {
            break; // clean EOF
        }
        let ended_with_newline = buf.last() == Some(&b'\n');
        let mut line: &[u8] = &buf;
        if ended_with_newline {
            line = &line[..line.len() - 1];
        }
        // Tolerate CRLF.
        if line.last() == Some(&b'\r') {
            line = &line[..line.len() - 1];
        }

        if !line.iter().any(|b| !b.is_ascii_whitespace()) {
            // Blank line: skip, but still honor EOF semantics below.
            if !ended_with_newline {
                break;
            }
            continue;
        }

        handle_line(adapter, &outbound_tx, line).await;

        if !ended_with_newline {
            // Trailing bytes after the final newline: the peer closed
            // mid-frame; we answered what we could, now stop.
            break;
        }
    }

    // Drain whatever remains queued (a detached turn may still answer
    // after EOF); close_outbound drops the adapter's sender so recv
    // terminates once every in-flight turn is done.
    drop(outbound_tx);
    adapter.close_outbound();
    while let Some(frame) = outbound_rx.recv().await {
        write_frame(&mut output, &frame).await?;
    }
    Ok(())
}

/// Handle one inbound line, sending any immediate response frames via
/// `outbound`.
async fn handle_line(adapter: &mut Adapter, outbound: &mpsc::UnboundedSender<Value>, line: &[u8]) {
    if line.len() > MAX_FRAME_BYTES {
        let _ = outbound.send(rpc::parse_error_response("frame exceeds 16 MiB limit"));
        return;
    }
    let frame = match serde_json::from_slice::<Value>(line) {
        Ok(frame) => frame,
        Err(e) => {
            let _ = outbound.send(rpc::parse_error_response(&e.to_string()));
            return;
        }
    };
    match rpc::classify(frame) {
        Ok(Incoming::Request { id, method, params }) => {
            if method == "session/prompt" {
                // Detached: the turn task answers (or this error does).
                if let Err(e) = adapter.start_prompt(id.clone(), params).await {
                    let _ = outbound.send(rpc::error_response(id, e));
                }
                return;
            }
            let response = match adapter.handle_request(&method, params).await {
                Ok(result) => rpc::ok_response(&id, result),
                Err(e) => rpc::error_response(id, e),
            };
            let _ = outbound.send(response);
        }
        // Notifications are dispatched (session/cancel) but never
        // answered on the wire.
        Ok(Incoming::Notification { method, params }) => {
            adapter.handle_notification(&method, params).await;
        }
        Ok(Incoming::Ignored) => {}
        Err(e) => {
            let _ = outbound.send(rpc::error_response(Value::Null, e));
        }
    }
}

async fn write_frame<W: AsyncWrite + Unpin>(output: &mut W, frame: &Value) -> io::Result<()> {
    // Compact encoding: frames are single LF-terminated lines.
    let mut bytes = serde_json::to_vec(frame)?;
    bytes.push(b'\n');
    output.write_all(&bytes).await?;
    output.flush().await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn unknown_method_gets_method_not_found() {
        let mut a = Adapter::new();
        let (tx, mut rx) = mpsc::unbounded_channel();
        handle_line(
            &mut a,
            &tx,
            b"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{}}",
        )
        .await;
        let out = rx.recv().await.unwrap_or_default();
        assert_eq!(out["id"], json!(1));
        assert_eq!(out["error"]["code"], json!(-32601));
    }

    #[tokio::test]
    async fn crlf_is_tolerated() {
        let mut a = Adapter::new();
        let (tx, mut rx) = mpsc::unbounded_channel();
        handle_line(&mut a, &tx, b"{\"id\":1,\"method\":\"x\"}\r").await;
        let out = rx.recv().await.unwrap_or_default();
        assert_eq!(out["id"], json!(1));
    }

    #[tokio::test]
    async fn garbage_gets_parse_error() {
        let mut a = Adapter::new();
        let (tx, mut rx) = mpsc::unbounded_channel();
        handle_line(&mut a, &tx, b"not json at all {").await;
        let out = rx.recv().await.unwrap_or_default();
        assert_eq!(out["id"], json!(null));
        assert_eq!(out["error"]["code"], json!(-32700));
    }

    #[tokio::test]
    async fn oversized_line_is_rejected_without_parsing() {
        let mut a = Adapter::new();
        let (tx, mut rx) = mpsc::unbounded_channel();
        let huge = "x".repeat(MAX_FRAME_BYTES + 1);
        handle_line(&mut a, &tx, huge.as_bytes()).await;
        let out = rx.recv().await.unwrap_or_default();
        assert_eq!(out["error"]["code"], json!(-32700));
    }

    #[tokio::test]
    async fn loop_answers_and_exits_on_eof() {
        let mut adapter = Adapter::new();
        let input = tokio::io::BufReader::new(
            b"{\"jsonrpc\":\"2.0\",\"id\":9,\"method\":\"m\"}\r\n\n{\"jsonrpc\":\"2.0\",\"method\":\"silent/noise\"}\n".as_slice(),
        );
        let mut output = Vec::new();
        run(input, &mut output, &mut adapter).await.unwrap();
        let lines: Vec<&str> = std::str::from_utf8(&output).unwrap().lines().collect();
        assert_eq!(lines.len(), 1, "notification produced no frame: {lines:?}");
        let frame: Value = serde_json::from_str(lines[0]).unwrap();
        assert_eq!(frame["id"], json!(9));
        assert!(!lines[0].contains('\r'), "output is strictly LF");
    }

    #[tokio::test]
    async fn prompt_is_routed_to_start_prompt() {
        let mut a = Adapter::new();
        let (tx, mut rx) = mpsc::unbounded_channel();
        handle_line(
            &mut a,
            &tx,
            b"{\"jsonrpc\":\"2.0\",\"id\":4,\"method\":\"session/prompt\",\"params\":{}}",
        )
        .await;
        let out = rx.recv().await.unwrap_or_default();
        assert_eq!(out["id"], json!(4));
        assert_eq!(out["error"]["code"], json!(-32601));
    }
}
