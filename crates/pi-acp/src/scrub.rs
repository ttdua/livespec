//! Secret and content scrubbing applied before telemetry leaves the
//! process. Same rules as the TypeScript scrubber; both pass the shared
//! `packages/telemetry/src/scrub.vectors.json`.

use std::sync::LazyLock;

use regex::{Regex, RegexSet};
use sentry::protocol::Log;
use serde_json::Value;

/// Replacement for every filtered value.
pub const FILTERED: &str = "[Filtered]";

/// Keys whose whole value is replaced (matched against the full key,
/// case-insensitive).
static KEY_PATTERNS: LazyLock<RegexSet> = LazyLock::new(|| {
    RegexSet::new([
        r"(?i)^(cookie|set-cookie|authorization)$",
        r"(?i)token|secret|password|api[-_]?key|private[-_]?key|dsn",
        r"(?i)^(env|environ|prompts?|contents?|text|diff|patch|body|args|arguments)$",
    ])
    .expect("key patterns are valid regexes")
});

/// String patterns; each match is replaced by the paired replacement.
static STRING_PATTERNS: LazyLock<[(Regex, &'static str); 4]> = LazyLock::new(|| {
    let re = |p: &str| Regex::new(p).expect("string patterns are valid regexes");
    [
        (re(r#"([?&;]t=)[^&#\s"']*"#), "${1}[Filtered]"),
        (re(r"\bgh[pousr]_[A-Za-z0-9]{20,}"), FILTERED),
        (re(r"\bgithub_pat_[A-Za-z0-9_]{20,}"), FILTERED),
        (re(r#"(?i)\b(?:token|bearer)\s+[^\s,;"']+"#), FILTERED),
    ]
});

/// Fields removed from any object stored under the key `request`.
const REQUEST_REMOVED: [&str; 4] = ["cookies", "data", "env", "query_string"];

/// Deep-scrub an event, transaction or breadcrumb in its JSON form.
pub fn scrub_value(value: &mut Value) {
    walk(value, "");
}

/// Scrub a log record: the attributes like an event, the body by string
/// patterns only (the body is never key-filtered).
pub fn scrub_log(log: &mut Log) {
    log.body = scrub_string(&log.body);
    let attributes = std::mem::take(&mut log.attributes);
    for (key, mut attribute) in attributes {
        if is_filtered_key(&key) {
            attribute.0 = Value::String(FILTERED.to_owned());
        } else {
            walk(&mut attribute.0, &key);
        }
        log.attributes.insert(key, attribute);
    }
}

fn scrub_string(text: &str) -> String {
    STRING_PATTERNS
        .iter()
        .fold(text.to_owned(), |out, (pattern, replacement)| {
            pattern.replace_all(&out, *replacement).into_owned()
        })
}

fn is_filtered_key(key: &str) -> bool {
    KEY_PATTERNS.is_match(key)
}

/// Walk `value` (stored under `key`), filtering keys and string patterns.
fn walk(value: &mut Value, key: &str) {
    match value {
        Value::String(text) => *text = scrub_string(text),
        Value::Array(items) => {
            for item in items {
                walk(item, "");
            }
        }
        Value::Object(fields) => {
            if key == "request" {
                fields.retain(|field, _| !REQUEST_REMOVED.contains(&field.as_str()));
            }
            for (field, child) in fields.iter_mut() {
                if is_filtered_key(field) {
                    *child = Value::String(FILTERED.to_owned());
                } else {
                    walk(child, field);
                }
            }
        }
        Value::Null | Value::Bool(_) | Value::Number(_) => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sentry::protocol::{LogAttribute, LogLevel};
    use std::time::SystemTime;

    const VECTORS: &str = include_str!("../../../packages/telemetry/src/scrub.vectors.json");

    fn vectors(kind: &str) -> Vec<(String, Value, Value)> {
        let file: Value = serde_json::from_str(VECTORS).expect("vectors file is JSON");
        file["vectors"]
            .as_array()
            .expect("vectors array")
            .iter()
            .filter(|v| v["kind"] == kind)
            .map(|v| {
                (
                    v["name"].as_str().expect("vector name").to_owned(),
                    v["input"].clone(),
                    v["expected"].clone(),
                )
            })
            .collect()
    }

    fn log_from(input: &Value) -> Log {
        let level: LogLevel =
            serde_json::from_value(input["level"].clone()).expect("vector log level");
        let attributes = input["attributes"]
            .as_object()
            .expect("vector log attributes")
            .iter()
            .map(|(k, v)| (k.clone(), LogAttribute(v.clone())))
            .collect();
        Log {
            level,
            body: input["body"].as_str().expect("vector log body").to_owned(),
            trace_id: None,
            timestamp: SystemTime::UNIX_EPOCH,
            severity_number: None,
            attributes,
        }
    }

    fn log_to_json(log: &Log) -> Value {
        let attributes: serde_json::Map<String, Value> = log
            .attributes
            .iter()
            .map(|(k, v)| (k.clone(), v.0.clone()))
            .collect();
        serde_json::json!({
            "level": serde_json::to_value(log.level).expect("level serializes"),
            "body": log.body,
            "attributes": attributes,
        })
    }

    #[test]
    fn event_vectors_pass() {
        let cases = vectors("event");
        assert!(!cases.is_empty(), "no event vectors");
        for (name, mut input, expected) in cases {
            scrub_value(&mut input);
            assert_eq!(input, expected, "vector {name:?}");
        }
    }

    #[test]
    fn log_vectors_pass() {
        let cases = vectors("log");
        assert!(!cases.is_empty(), "no log vectors");
        for (name, input, expected) in cases {
            let mut log = log_from(&input);
            scrub_log(&mut log);
            assert_eq!(log_to_json(&log), expected, "vector {name:?}");
        }
    }

    #[test]
    fn scrubbing_is_idempotent() {
        let mut value = serde_json::json!({"url": "http://h/?t=SECRET", "token": "x"});
        scrub_value(&mut value);
        let once = value.clone();
        scrub_value(&mut value);
        assert_eq!(value, once);
    }
}
