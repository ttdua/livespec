//! Per-turn token usage (`_meta.piAcp.usage`) and the context-window
//! `usage_update` built from `get_session_stats` (design D7).

use agent_client_protocol::v1::schema::{Cost, SessionUpdate, UsageUpdate};
use serde_json::{Value, json};

/// Token sums over the assistant `message_end` events of one turn.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct TurnUsage {
    pub input: u64,
    pub output: u64,
    pub cache_read: u64,
    pub cache_write: u64,
}

impl TurnUsage {
    /// Add the usage of an assistant `message_end`; other events are ignored.
    pub fn add_message_end(&mut self, event: &Value) {
        if !is_assistant_message_end(event) {
            return;
        }
        let Some(usage) = event.pointer("/message/usage") else {
            return;
        };
        let field = |key: &str| usage.get(key).and_then(Value::as_u64).unwrap_or(0);
        self.input = self.input.saturating_add(field("input"));
        self.output = self.output.saturating_add(field("output"));
        self.cache_read = self.cache_read.saturating_add(field("cacheRead"));
        self.cache_write = self.cache_write.saturating_add(field("cacheWrite"));
    }

    /// The `_meta.piAcp.usage` object of the `session/prompt` response.
    pub fn to_meta(&self) -> Value {
        let total = self
            .input
            .saturating_add(self.output)
            .saturating_add(self.cache_read)
            .saturating_add(self.cache_write);
        json!({
            "inputTokens": self.input,
            "outputTokens": self.output,
            "cachedReadTokens": self.cache_read,
            "cachedWriteTokens": self.cache_write,
            "totalTokens": total,
        })
    }
}

/// Whether `event` is a `message_end` of an assistant message.
pub fn is_assistant_message_end(event: &Value) -> bool {
    event.get("type").and_then(Value::as_str) == Some("message_end")
        && event.pointer("/message/role").and_then(Value::as_str) == Some("assistant")
}

/// A `usage_update` from `get_session_stats` data, when pi reports a
/// context window with a known token count.
pub fn usage_update(stats: &Value) -> Option<SessionUpdate> {
    let context = stats.get("contextUsage")?;
    let used = context.get("tokens")?.as_u64()?;
    let size = context.get("contextWindow")?.as_u64()?;
    let cost = stats
        .get("cost")
        .and_then(Value::as_f64)
        .map(|amount| Cost::new(amount, "USD"));
    Some(SessionUpdate::UsageUpdate(
        UsageUpdate::new(used, size).cost(cost),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn assistant_end(input: u64, output: u64, cache_read: u64, cache_write: u64) -> Value {
        json!({"type": "message_end", "message": {"role": "assistant", "usage": {
            "input": input, "output": output, "cacheRead": cache_read,
            "cacheWrite": cache_write, "totalTokens": input + output
        }}})
    }

    #[test]
    fn sums_assistant_message_end_usage() {
        let mut usage = TurnUsage::default();
        usage.add_message_end(&assistant_end(100, 20, 80, 5));
        usage.add_message_end(&assistant_end(50, 10, 40, 0));
        assert_eq!(
            usage,
            TurnUsage {
                input: 150,
                output: 30,
                cache_read: 120,
                cache_write: 5
            }
        );
        assert_eq!(
            usage.to_meta(),
            json!({"inputTokens": 150, "outputTokens": 30, "cachedReadTokens": 120,
                "cachedWriteTokens": 5, "totalTokens": 305})
        );
    }

    #[test]
    fn ignores_non_assistant_messages() {
        let mut usage = TurnUsage::default();
        let user =
            json!({"type": "message_end", "message": {"role": "user", "usage": {"input": 9}}});
        let update = json!({"type": "message_update", "usage": {"input": 9}});
        usage.add_message_end(&user);
        usage.add_message_end(&update);
        assert_eq!(usage, TurnUsage::default());
        assert!(!is_assistant_message_end(&user));
        assert!(is_assistant_message_end(&assistant_end(1, 1, 0, 0)));
        assert_eq!(usage.to_meta()["totalTokens"], json!(0));
    }

    #[test]
    fn usage_update_from_stats() {
        let stats = json!({"cost": 0.45, "contextUsage": {"tokens": 60000, "contextWindow": 200000, "percent": 30}});
        let Some(SessionUpdate::UsageUpdate(update)) = usage_update(&stats) else {
            panic!("expected usage_update");
        };
        assert_eq!(update.used, 60000);
        assert_eq!(update.size, 200000);
        let cost = update.cost.expect("cost");
        assert!((cost.amount - 0.45).abs() < f64::EPSILON);
        assert_eq!(cost.currency, "USD");
    }

    #[test]
    fn no_update_when_context_tokens_null() {
        let null_tokens =
            json!({"cost": 0.1, "contextUsage": {"tokens": null, "contextWindow": 200000}});
        assert!(usage_update(&null_tokens).is_none());
        assert!(usage_update(&json!({"cost": 0.1})).is_none());
        let no_cost = json!({"contextUsage": {"tokens": 5, "contextWindow": 10}});
        let Some(SessionUpdate::UsageUpdate(update)) = usage_update(&no_cost) else {
            panic!("expected usage_update");
        };
        assert!(update.cost.is_none());
    }
}
