//! Secret and content scrubbing applied before telemetry leaves the
//! process. Same rules as the TypeScript scrubber; both pass the shared
//! `packages/telemetry/tests/scrub.vectors.json`.

use regex::{Regex, RegexSet};
use sentry::protocol::Log;
use serde_json::Value;

/// Replacement for every filtered value.
pub const FILTERED: &str = "[Filtered]";

/// Fields removed from any object stored under the key `request`.
const REQUEST_REMOVED: [&str; 4] = ["cookies", "data", "env", "query_string"];

/// A scrubbing rule does not compile.
#[derive(Debug, thiserror::Error)]
#[error("invalid scrubbing rule")]
pub struct InvalidRule(#[from] regex::Error);

/// Compiled scrubbing rules: key patterns and string patterns.
#[derive(Debug)]
pub struct Scrubber {
    keys: RegexSet,
    strings: Vec<Regex>,
}

impl Scrubber {
    /// The shipped rules. Keys whose whole value is replaced match the full
    /// key, case-insensitively; string matches are replaced by [`FILTERED`].
    ///
    /// # Errors
    ///
    /// [`InvalidRule`] when a shipped rule does not compile.
    pub fn new() -> Result<Self, InvalidRule> {
        Self::compile(
            &[
                r"(?i)^(cookie|set-cookie|authorization)$",
                r"(?i)token|secret|password|api[-_]?key|private[-_]?key|dsn",
                r"(?i)^(env|environ|prompts?|contents?|text|diff|patch|body|args|arguments)$",
            ],
            &[
                r"\bgh[pousr]_[A-Za-z0-9]{20,}",
                r"\bgithub_pat_[A-Za-z0-9_]{20,}",
                r#"(?i)\b(?:token|bearer)\s+[^\s,;"']+"#,
            ],
        )
    }

    /// Deep-scrub an event, transaction or breadcrumb in its JSON form.
    pub fn scrub_value(&self, value: &mut Value) {
        self.walk(value, "");
    }

    /// Scrub a log record: the attributes like an event, the body by string
    /// patterns only (the body is never key-filtered).
    pub fn scrub_log(&self, log: &mut Log) {
        log.body = self.scrub_string(&log.body);
        let attributes = std::mem::take(&mut log.attributes);
        for (key, mut attribute) in attributes {
            if self.is_filtered_key(&key) {
                attribute.0 = Value::String(FILTERED.to_owned());
            } else {
                self.walk(&mut attribute.0, &key);
            }
            log.attributes.insert(key, attribute);
        }
    }

    /// Compile both rule lists.
    ///
    /// # Errors
    ///
    /// [`InvalidRule`] for the first rule that does not compile.
    pub(crate) fn compile(keys: &[&str], strings: &[&str]) -> Result<Self, InvalidRule> {
        Ok(Self {
            keys: RegexSet::new(keys)?,
            strings: strings
                .iter()
                .copied()
                .map(Regex::new)
                .collect::<Result<_, _>>()?,
        })
    }

    fn scrub_string(&self, text: &str) -> String {
        self.strings.iter().fold(text.to_owned(), |out, pattern| {
            pattern.replace_all(&out, FILTERED).into_owned()
        })
    }

    fn is_filtered_key(&self, key: &str) -> bool {
        self.keys.is_match(key)
    }

    /// Walk `value` (stored under `key`), filtering keys and string patterns.
    fn walk(&self, value: &mut Value, key: &str) {
        match value {
            Value::String(text) => *text = self.scrub_string(text),
            Value::Array(items) => {
                for item in items {
                    self.walk(item, "");
                }
            }
            Value::Object(fields) => {
                if key == "request" {
                    fields.retain(|field, _| !REQUEST_REMOVED.contains(&field.as_str()));
                }
                for (field, child) in fields.iter_mut() {
                    if self.is_filtered_key(field) {
                        *child = Value::String(FILTERED.to_owned());
                    } else {
                        self.walk(child, field);
                    }
                }
            }
            Value::Null | Value::Bool(_) | Value::Number(_) => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sentry::protocol::{LogAttribute, LogLevel};
    use std::time::SystemTime;

    const VECTORS: &str = include_str!("../../../packages/telemetry/tests/scrub.vectors.json");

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
    fn broken_rules_are_refused_in_one_line() {
        for built in [
            Scrubber::compile(&["("], &[]),
            Scrubber::compile(&[], &["("]),
        ] {
            let error = built.expect_err("a broken rule is refused");
            assert_eq!(error.to_string(), "invalid scrubbing rule");
            assert!(std::error::Error::source(&error).is_some());
        }
    }

    #[test]
    fn event_vectors_pass() {
        let scrubber = Scrubber::new().expect("shipped rules compile");
        let cases = vectors("event");
        assert!(!cases.is_empty(), "no event vectors");
        for (name, mut input, expected) in cases {
            scrubber.scrub_value(&mut input);
            assert_eq!(input, expected, "vector {name:?}");
        }
    }

    #[test]
    fn log_vectors_pass() {
        let scrubber = Scrubber::new().expect("shipped rules compile");
        let cases = vectors("log");
        assert!(!cases.is_empty(), "no log vectors");
        for (name, input, expected) in cases {
            let mut log = log_from(&input);
            scrubber.scrub_log(&mut log);
            assert_eq!(log_to_json(&log), expected, "vector {name:?}");
        }
    }

    #[test]
    fn scrubbing_is_idempotent() {
        let scrubber = Scrubber::new().expect("shipped rules compile");
        let mut value =
            serde_json::json!({"msg": "ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8", "token": "x"});
        scrubber.scrub_value(&mut value);
        let once = value.clone();
        scrubber.scrub_value(&mut value);
        assert_eq!(value, once);
    }
}
