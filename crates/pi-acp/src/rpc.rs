//! JSON-RPC 2.0 framing used by the ACP stdio transport.
//!
//! The adapter owns this layer (instead of the `agent-client-protocol`
//! crate's connection machinery) so it has exact control over the wire
//! contract: strict LF-delimited output, `\r\n`-tolerant input, and
//! spec error responses for malformed frames. Typed ACP payloads come
//! from the official schema via `agent_client_protocol::v1::schema`.

use agent_client_protocol::v1::schema::Error as AcpError;
use serde_json::{Value, json};

/// JSON-RPC 2.0 reserved codes we emit.
pub mod codes {
    pub const PARSE_ERROR: i32 = -32700;
    pub const INVALID_REQUEST: i32 = -32600;
    pub const METHOD_NOT_FOUND: i32 = -32601;
    pub const INVALID_PARAMS: i32 = -32602;
    /// ACP resource-not-found: an unknown session id.
    pub const SESSION_NOT_FOUND: i32 = -32002;
    /// A `session/prompt` while a turn of the same session runs.
    pub const TURN_IN_FLIGHT: i32 = -32003;
    /// The pi process failed (spawn, closed pipe, timeout, rejected
    /// command, extension file not writable).
    pub const RUNTIME_FAILURE: i32 = -32005;
}

/// A frame read from stdin, classified per JSON-RPC 2.0.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Incoming {
    /// A request expecting a response. `id` is echoed verbatim.
    Request {
        id: Value,
        method: String,
        params: Value,
    },
    /// A notification (no `id`): processed, never answered.
    Notification { method: String, params: Value },
    /// A structurally invalid notification. JSON-RPC 2.0 says invalid
    /// notifications are dropped without a response, so this variant
    /// carries no error.
    Ignored,
}

/// Classify a parsed JSON frame.
///
/// Lenient by design (unknown fields never crash):
/// - `jsonrpc` may be absent, but if present it must be `"2.0"`.
/// - `params` may be absent or `null`.
/// - Frames with an `id` that is neither number, string, nor absent are
///   rejected as invalid requests.
pub fn classify(frame: Value) -> Result<Incoming, AcpError> {
    let Some(obj) = frame.as_object() else {
        return Err(AcpError::new(
            codes::INVALID_REQUEST,
            "Invalid request: frame is not a JSON object",
        ));
    };

    let id = obj.get("id").filter(|v| !v.is_null());
    let has_id = id.is_some();

    if let Some(v) = obj.get("jsonrpc")
        && v.as_str() != Some("2.0")
    {
        return err_or_ignore(has_id, "Invalid request: jsonrpc must be \"2.0\"");
    }

    let Some(method) = obj.get("method").and_then(Value::as_str).map(str::to_owned) else {
        return err_or_ignore(has_id, "Invalid request: missing or non-string method");
    };
    if method.is_empty() {
        return err_or_ignore(has_id, "Invalid request: empty method");
    }

    let params = match obj.get("params") {
        None | Some(Value::Null) => Value::Null,
        Some(v @ (Value::Object(_) | Value::Array(_))) => v.clone(),
        Some(_) => {
            return err_or_ignore(has_id, "Invalid request: params must be an object or array");
        }
    };

    if let Some(id) = id {
        if !(id.is_number() || id.is_string()) {
            return Err(AcpError::new(
                codes::INVALID_REQUEST,
                "Invalid request: id must be a number or a string",
            ));
        }
        Ok(Incoming::Request {
            id: id.clone(),
            method,
            params,
        })
    } else {
        Ok(Incoming::Notification { method, params })
    }
}

fn err_or_ignore(has_id: bool, msg: &str) -> Result<Incoming, AcpError> {
    if has_id {
        Err(AcpError::new(codes::INVALID_REQUEST, msg))
    } else {
        // Invalid notifications get no reply (JSON-RPC 2.0 §4.2).
        Ok(Incoming::Ignored)
    }
}

/// Build a success response envelope.
pub fn ok_response(id: &Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

/// Build an error response envelope. `id` is `Value::Null` when the
/// offending frame could not be attributed (parse errors).
pub fn error_response(id: Value, error: AcpError) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": error })
}

/// Decode request params; `-32602` when they do not match `T`.
pub fn parse_params<T: serde::de::DeserializeOwned>(
    method: &str,
    params: Value,
) -> Result<T, AcpError> {
    serde_json::from_value(params).map_err(|e| {
        AcpError::new(
            codes::INVALID_PARAMS,
            format!("invalid params for {method}: {e}"),
        )
    })
}

/// Build a notification envelope (no `id`, never answered).
pub fn notification(method: &str, params: Value) -> Value {
    json!({ "jsonrpc": "2.0", "method": method, "params": params })
}

/// Response for a line that is not valid JSON.
pub fn parse_error_response(reason: &str) -> Value {
    error_response(
        Value::Null,
        AcpError::new(codes::PARSE_ERROR, format!("Parse error: {reason}")),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn classifies_valid_request() {
        let frame = json!({"jsonrpc": "2.0", "id": 7, "method": "initialize", "params": {"a": 1}});
        match classify(frame).unwrap() {
            Incoming::Request { id, method, params } => {
                assert_eq!(id, json!(7));
                assert_eq!(method, "initialize");
                assert_eq!(params, json!({"a": 1}));
            }
            other => panic!("expected request, got {other:?}"),
        }
    }

    #[test]
    fn classifies_notification_without_id() {
        let frame = json!({"jsonrpc": "2.0", "method": "session/update", "params": {}});
        match classify(frame).unwrap() {
            Incoming::Notification { method, .. } => assert_eq!(method, "session/update"),
            other => panic!("expected notification, got {other:?}"),
        }
    }

    #[test]
    fn null_id_is_notification() {
        let frame = json!({"jsonrpc": "2.0", "id": null, "method": "x"});
        assert!(matches!(
            classify(frame).unwrap(),
            Incoming::Notification { .. }
        ));
    }

    #[test]
    fn unknown_fields_are_tolerated() {
        let frame = json!({"jsonrpc": "2.0", "id": "s-1", "method": "m", "shinyNewField": [1, 2]});
        assert!(matches!(classify(frame).unwrap(), Incoming::Request { .. }));
    }

    #[test]
    fn params_may_be_absent() {
        let frame = json!({"jsonrpc": "2.0", "id": 1, "method": "m"});
        match classify(frame).unwrap() {
            Incoming::Request { params, .. } => assert!(params.is_null()),
            other => panic!("expected request, got {other:?}"),
        }
    }

    #[test]
    fn rejects_non_object() {
        let err = classify(json!([1, 2])).unwrap_err();
        assert_eq!(i32::from(err.code), codes::INVALID_REQUEST);
    }

    #[test]
    fn rejects_wrong_jsonrpc_version() {
        let frame = json!({"jsonrpc": "1.0", "id": 1, "method": "m"});
        assert_eq!(
            i32::from(classify(frame).unwrap_err().code),
            codes::INVALID_REQUEST
        );
    }

    #[test]
    fn rejects_non_string_method() {
        let frame = json!({"jsonrpc": "2.0", "id": 1, "method": 42});
        assert_eq!(
            i32::from(classify(frame).unwrap_err().code),
            codes::INVALID_REQUEST
        );
    }

    #[test]
    fn rejects_invalid_notification_silently() {
        // No id + invalid shape => Ignored, not an error.
        let frame = json!({"jsonrpc": "2.0", "method": {"nested": true}});
        assert!(matches!(classify(frame).unwrap(), Incoming::Ignored));
    }

    #[test]
    fn string_ids_are_echoed() {
        let frame = json!({"id": "abc", "method": "m"});
        match classify(frame).unwrap() {
            Incoming::Request { id, .. } => assert_eq!(id, json!("abc")),
            other => panic!("expected request, got {other:?}"),
        }
    }
}
