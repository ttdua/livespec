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
#[cfg(test)]
use crate::discovery::DiscoveryError;
use crate::rpc::{self, Incoming};
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::mpsc;

/// Upper bound on a single incoming frame. Larger lines are rejected
/// without parsing; the line is already buffered by then, so this does
/// not bound allocation.
pub const MAX_FRAME_BYTES: usize = 16 * 1024 * 1024;

/// Run the adapter over `input`/`output` until `input` reaches EOF.
///
/// The read loop interleaves reading inbound frames with draining the
/// adapter's outbound queue, so `session/update` notifications streamed
/// by an in-flight turn reach stdout promptly and in send
/// order — a turn's updates always precede its `session/prompt`
/// response, because the turn sends the response through the same queue
/// only after its last update. At EOF, running turns are allowed to
/// finish and answer before the sessions are reaped.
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
    // `buf` accumulates one line across loop iterations: a cancelled
    // `read_until` keeps the bytes it already read, so it is cleared only
    // after a complete line has been consumed.
    loop {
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
        if read == 0 && buf.is_empty() {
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
            buf.clear();
            continue;
        }

        handle_line(adapter, &outbound_tx, line).await;
        buf.clear();

        if !ended_with_newline {
            // Trailing bytes after the final newline: the peer closed
            // mid-frame; we answered what we could, now stop.
            break;
        }
    }

    // Drain whatever remains queued. Shutdown first lets in-flight turns
    // finish (they answer after EOF), then closes the sessions and drops
    // the adapter's sender, so recv terminates once every turn has
    // queued its response.
    drop(outbound_tx);
    adapter.shutdown().await;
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
            adapter.after_response();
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
    use crate::runtime_kind::Runtime;
    use serde_json::json;

    #[tokio::test]
    async fn unknown_method_gets_method_not_found() {
        let mut a = Adapter::new(
            Runtime::Pi,
            Err(DiscoveryError::NotFound {
                runtime: Runtime::Pi,
            }),
        );
        let (tx, mut rx) = mpsc::unbounded_channel();
        handle_line(
            &mut a,
            &tx,
            b"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"nope/x\",\"params\":{}}",
        )
        .await;
        let out = rx.recv().await.unwrap_or_default();
        assert_eq!(out["id"], json!(1));
        assert_eq!(out["error"]["code"], json!(-32601));
    }

    #[tokio::test]
    async fn crlf_is_tolerated() {
        let mut a = Adapter::new(
            Runtime::Pi,
            Err(DiscoveryError::NotFound {
                runtime: Runtime::Pi,
            }),
        );
        let (tx, mut rx) = mpsc::unbounded_channel();
        handle_line(&mut a, &tx, b"{\"id\":1,\"method\":\"x\"}\r").await;
        let out = rx.recv().await.unwrap_or_default();
        assert_eq!(out["id"], json!(1));
    }

    #[tokio::test]
    async fn garbage_gets_parse_error() {
        let mut a = Adapter::new(
            Runtime::Pi,
            Err(DiscoveryError::NotFound {
                runtime: Runtime::Pi,
            }),
        );
        let (tx, mut rx) = mpsc::unbounded_channel();
        handle_line(&mut a, &tx, b"not json at all {").await;
        let out = rx.recv().await.unwrap_or_default();
        assert_eq!(out["id"], json!(null));
        assert_eq!(out["error"]["code"], json!(-32700));
    }

    #[tokio::test]
    async fn oversized_line_is_rejected_without_parsing() {
        let mut a = Adapter::new(
            Runtime::Pi,
            Err(DiscoveryError::NotFound {
                runtime: Runtime::Pi,
            }),
        );
        let (tx, mut rx) = mpsc::unbounded_channel();
        let huge = "x".repeat(MAX_FRAME_BYTES + 1);
        handle_line(&mut a, &tx, huge.as_bytes()).await;
        let out = rx.recv().await.unwrap_or_default();
        assert_eq!(out["error"]["code"], json!(-32700));
    }

    #[tokio::test]
    async fn loop_answers_and_exits_on_eof() {
        let mut adapter = Adapter::new(
            Runtime::Pi,
            Err(DiscoveryError::NotFound {
                runtime: Runtime::Pi,
            }),
        );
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
        let mut a = Adapter::new(
            Runtime::Pi,
            Err(DiscoveryError::NotFound {
                runtime: Runtime::Pi,
            }),
        );
        let (tx, mut rx) = mpsc::unbounded_channel();
        handle_line(
            &mut a,
            &tx,
            b"{\"jsonrpc\":\"2.0\",\"id\":4,\"method\":\"session/prompt\",\"params\":{\"sessionId\":\"nope\",\"prompt\":[]}}",
        )
        .await;
        let out = rx.recv().await.unwrap_or_default();
        assert_eq!(out["id"], json!(4));
        // No such session: `start_prompt` answered (not method dispatch).
        assert_eq!(out["error"]["code"], json!(-32002));
    }

    #[tokio::test]
    async fn partial_line_survives_interleaved_outbound_frame() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        let (mut client, server) = tokio::io::duplex(4096);
        let (server_read, server_write) = tokio::io::split(server);
        let mut adapter = Adapter::new(
            Runtime::Pi,
            Err(DiscoveryError::NotFound {
                runtime: Runtime::Pi,
            }),
        );
        let queue = adapter.outbound();
        let task = tokio::spawn(async move {
            run(BufReader::new(server_read), server_write, &mut adapter).await
        });

        // Half a request line, then an outbound frame wins the select!.
        client
            .write_all(b"{\"jsonrpc\":\"2.0\",\"id\":5,")
            .await
            .unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        queue.send(json!({"interleaved": true})).unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        client.write_all(b"\"method\":\"x\"}\n").await.unwrap();
        client.shutdown().await.unwrap();
        drop(queue);

        let mut out = String::new();
        client.read_to_string(&mut out).await.unwrap();
        task.await.unwrap().unwrap();
        let frames: Vec<Value> = out
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(frames.len(), 2, "no spurious parse error: {out}");
        assert_eq!(frames[0], json!({"interleaved": true}));
        assert_eq!(frames[1]["id"], json!(5));
        assert_eq!(frames[1]["error"]["code"], json!(-32601));
    }
}
