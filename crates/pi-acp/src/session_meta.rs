//! Parsing and validation of the `_meta.piAcp` request extension.

use std::path::PathBuf;

use agent_client_protocol::v1::schema::Error as AcpError;
use serde_json::{Map, Value};

const META_KEY: &str = "piAcp";

/// Per-session launch options carried in `_meta.piAcp`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SessionMeta {
    pub tools: Option<Vec<String>>,
    pub exclude_tools: Vec<String>,
    pub skills: Vec<PathBuf>,
    pub title: Option<String>,
}

/// An invalid `_meta.piAcp` value.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("invalid _meta.piAcp.{key}: {reason}")]
pub struct MetaError {
    pub key: &'static str,
    pub reason: String,
}

impl From<MetaError> for AcpError {
    fn from(err: MetaError) -> Self {
        AcpError::new(-32602, err.to_string())
    }
}

impl SessionMeta {
    /// Parse the request `_meta` map; absent `_meta` or `piAcp` yields defaults.
    pub fn parse(meta: Option<&Map<String, Value>>) -> Result<SessionMeta, MetaError> {
        let Some(raw) = meta.and_then(|m| m.get(META_KEY)) else {
            return Ok(SessionMeta::default());
        };
        let Value::Object(obj) = raw else {
            return Err(invalid(META_KEY, "must be an object"));
        };
        let tools = obj
            .get("tools")
            .map(|v| tool_list(v, "tools"))
            .transpose()?;
        let exclude_tools = obj
            .get("excludeTools")
            .map(|v| tool_list(v, "excludeTools"))
            .transpose()?
            .unwrap_or_default();
        let skills = obj
            .get("skills")
            .map(skill_paths)
            .transpose()?
            .unwrap_or_default();
        let title = obj.get("title").map(title).transpose()?;
        Ok(SessionMeta {
            tools,
            exclude_tools,
            skills,
            title,
        })
    }
}

fn invalid(key: &'static str, reason: &str) -> MetaError {
    MetaError {
        key,
        reason: reason.to_string(),
    }
}

fn string_array<'a>(value: &'a Value, key: &'static str) -> Result<Vec<&'a str>, MetaError> {
    let Value::Array(items) = value else {
        return Err(invalid(key, "must be an array of strings"));
    };
    items
        .iter()
        .map(|item| {
            item.as_str()
                .ok_or_else(|| invalid(key, "must be an array of strings"))
        })
        .collect()
}

/// Tool names are joined with `,` on the pi command line, so they cannot
/// contain one. An allowlist must name tools: pi treats an empty list as
/// "no tools" and `+x`/`-x` entries as modifiers of its defaults.
fn tool_list(value: &Value, key: &'static str) -> Result<Vec<String>, MetaError> {
    let names = string_array(value, key)?;
    if key == "tools" && names.is_empty() {
        return Err(invalid(key, "must list at least one tool"));
    }
    names
        .into_iter()
        .map(|name| {
            if name.trim().is_empty() || name.contains(',') {
                Err(invalid(
                    key,
                    "entries must be non-blank and contain no comma",
                ))
            } else if key == "tools" && name.starts_with(['+', '-']) {
                Err(invalid(key, "entries must not start with `+` or `-`"))
            } else {
                Ok(name.to_string())
            }
        })
        .collect()
}

fn skill_paths(value: &Value) -> Result<Vec<PathBuf>, MetaError> {
    string_array(value, "skills")?
        .into_iter()
        .map(|raw| {
            let path = PathBuf::from(raw);
            if path.is_absolute() {
                Ok(path)
            } else {
                Err(invalid("skills", "paths must be absolute"))
            }
        })
        .collect()
}

fn title(value: &Value) -> Result<String, MetaError> {
    match value.as_str() {
        Some(text) if !text.trim().is_empty() => Ok(text.to_string()),
        _ => Err(invalid("title", "must be a non-empty string")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn meta(value: Value) -> Map<String, Value> {
        let Value::Object(map) = value else {
            panic!("test meta must be an object")
        };
        map
    }

    #[test]
    fn absent_meta_yields_defaults() {
        assert_eq!(SessionMeta::parse(None), Ok(SessionMeta::default()));
        let no_key = meta(json!({"other": 1}));
        assert_eq!(
            SessionMeta::parse(Some(&no_key)),
            Ok(SessionMeta::default())
        );
    }

    #[test]
    fn parses_all_keys() {
        let m = meta(json!({"piAcp": {
            "tools": ["read", "mcp__livespec__*"],
            "excludeTools": ["write"],
            "skills": ["/abs/skill"],
            "title": "My session"
        }}));
        let parsed = SessionMeta::parse(Some(&m)).unwrap();
        assert_eq!(
            parsed.tools,
            Some(vec!["read".into(), "mcp__livespec__*".into()])
        );
        assert_eq!(parsed.exclude_tools, vec!["write".to_string()]);
        assert_eq!(parsed.skills, vec![PathBuf::from("/abs/skill")]);
        assert_eq!(parsed.title.as_deref(), Some("My session"));
    }

    #[test]
    fn relative_skill_is_rejected_naming_skills() {
        let m = meta(json!({"piAcp": {"skills": ["rel/skill"]}}));
        assert_eq!(SessionMeta::parse(Some(&m)).unwrap_err().key, "skills");
    }

    #[test]
    fn tool_entry_with_comma_is_rejected() {
        let m = meta(json!({"piAcp": {"tools": ["a,b"]}}));
        assert_eq!(SessionMeta::parse(Some(&m)).unwrap_err().key, "tools");
        let m = meta(json!({"piAcp": {"excludeTools": ["a,b"]}}));
        assert_eq!(
            SessionMeta::parse(Some(&m)).unwrap_err().key,
            "excludeTools"
        );
    }

    #[test]
    fn empty_or_modifier_allowlist_is_rejected() {
        for tools in [
            json!([]),
            json!(["-bash"]),
            json!(["+bash"]),
            json!(["read", "  "]),
            json!([""]),
        ] {
            let m = meta(json!({"piAcp": {"tools": tools}}));
            assert_eq!(
                SessionMeta::parse(Some(&m)).unwrap_err().key,
                "tools",
                "{tools}"
            );
        }
        let m = meta(json!({"piAcp": {"excludeTools": ["write", " "]}}));
        assert_eq!(
            SessionMeta::parse(Some(&m)).unwrap_err().key,
            "excludeTools"
        );
        let m = meta(json!({"piAcp": {"excludeTools": []}}));
        assert!(SessionMeta::parse(Some(&m)).is_ok());
    }

    #[test]
    fn empty_title_is_rejected() {
        let m = meta(json!({"piAcp": {"title": "  "}}));
        assert_eq!(SessionMeta::parse(Some(&m)).unwrap_err().key, "title");
    }

    #[test]
    fn unknown_meta_keys_are_ignored() {
        let m = meta(json!({"piAcp": {"future": 1, "title": "t"}, "x": true}));
        let parsed = SessionMeta::parse(Some(&m)).unwrap();
        assert_eq!(parsed.title.as_deref(), Some("t"));
    }

    #[test]
    fn non_object_pi_acp_is_rejected() {
        let m = meta(json!({"piAcp": "nope"}));
        assert_eq!(SessionMeta::parse(Some(&m)).unwrap_err().key, "piAcp");
    }
}
