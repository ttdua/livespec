//! The `model` and `thinkingLevel` session config options, built from
//! pi's catalog and applied through `set_model` / `set_thinking_level`.

use agent_client_protocol::v1::schema::{
    Error as AcpError, SessionConfigKind, SessionConfigOption, SessionConfigOptionCategory,
    SessionConfigSelectOption, SessionConfigSelectOptions,
};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::rpc::codes;
use crate::runtime::{PiRuntime, RuntimeError};

pub const MODEL_CONFIG_ID: &str = "model";
pub const THINKING_CONFIG_ID: &str = "thinkingLevel";

/// The pi `Model` fields the options need; other fields are ignored.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
struct PiModel {
    id: String,
    #[serde(default)]
    name: Option<String>,
    provider: String,
}

/// The `get_state` fields the adapter uses.
#[derive(Debug, Clone, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PiState {
    #[serde(default)]
    model: Option<PiModel>,
    #[serde(default)]
    thinking_level: Option<String>,
    #[serde(default)]
    pub message_count: u64,
}

/// A validated option change, ready to send to pi.
#[derive(Debug, Clone, PartialEq, Eq)]
enum ConfigChange {
    Model { provider: String, model_id: String },
    ThinkingLevel(String),
}

/// Query pi's models, thinking levels and state, and build the options.
///
/// # Errors
/// Fails when `get_available_models` or `get_state` fails. A failing
/// `get_available_thinking_levels` only omits that option (warning on
/// stderr).
pub async fn refresh(
    runtime: &PiRuntime,
) -> Result<(Vec<SessionConfigOption>, PiState), RuntimeError> {
    let models_data = runtime.call("get_available_models", Value::Null).await?;
    let models = parse_models(&models_data);
    let levels = match runtime
        .call("get_available_thinking_levels", Value::Null)
        .await
    {
        Ok(data) => parse_levels(&data),
        Err(e) => {
            eprintln!("pi-acp: thinking levels unavailable, omitting the option: {e}");
            Vec::new()
        }
    };
    let state_data = runtime.call("get_state", Value::Null).await?;
    let state: PiState = serde_json::from_value(state_data).unwrap_or_default();
    Ok((build(&models, &levels, &state), state))
}

/// Validate `value` against the advertised `options`, then send it to pi.
///
/// # Errors
/// `-32602` for an unknown `config_id` or a value outside the advertised
/// values (nothing is sent); `-32005` when pi fails the command.
pub async fn apply(
    runtime: &PiRuntime,
    options: &[SessionConfigOption],
    config_id: &str,
    value: &str,
) -> Result<(), AcpError> {
    let (command, fields) = match validate(options, config_id, value)? {
        ConfigChange::Model { provider, model_id } => (
            "set_model",
            json!({"provider": provider, "modelId": model_id}),
        ),
        ConfigChange::ThinkingLevel(level) => ("set_thinking_level", json!({"level": level})),
    };
    runtime.call(command, fields).await?;
    Ok(())
}

fn validate(
    options: &[SessionConfigOption],
    config_id: &str,
    value: &str,
) -> Result<ConfigChange, AcpError> {
    let invalid = |message: String| AcpError::new(codes::INVALID_PARAMS, message);
    let option = options
        .iter()
        .find(|o| &*o.id.0 == config_id)
        .ok_or_else(|| invalid(format!("unknown configId `{config_id}`")))?;
    if !advertised_values(option).any(|v| v == value) {
        return Err(invalid(format!(
            "invalid value `{value}` for config option `{config_id}`"
        )));
    }
    match config_id {
        MODEL_CONFIG_ID => split_model_value(value)
            .map(|(provider, model_id)| ConfigChange::Model {
                provider: provider.to_owned(),
                model_id: model_id.to_owned(),
            })
            .ok_or_else(|| invalid(format!("model value must be `provider/id`, got `{value}`"))),
        THINKING_CONFIG_ID => Ok(ConfigChange::ThinkingLevel(value.to_owned())),
        other => Err(invalid(format!("unknown configId `{other}`"))),
    }
}

fn advertised_values(option: &SessionConfigOption) -> impl Iterator<Item = &str> {
    let options: &[SessionConfigSelectOption] = match &option.kind {
        SessionConfigKind::Select(select) => match &select.options {
            SessionConfigSelectOptions::Ungrouped(options) => options,
            _ => &[],
        },
        _ => &[],
    };
    options.iter().map(|o| &*o.value.0)
}

fn parse_models(data: &Value) -> Vec<PiModel> {
    // An entry that does not parse is skipped, so one odd custom model
    // cannot break the whole option.
    data.get("models")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|item| PiModel::deserialize(item).ok())
                .collect()
        })
        .unwrap_or_default()
}

fn parse_levels(data: &Value) -> Vec<String> {
    data.get("levels")
        .and_then(Value::as_array)
        .map(|levels| {
            levels
                .iter()
                .filter_map(|l| l.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

/// One `model` option (values `provider/id`, name `name || id`) and one
/// `thinkingLevel` option (pi's levels verbatim); each is omitted when
/// pi offers no values.
fn build(models: &[PiModel], levels: &[String], state: &PiState) -> Vec<SessionConfigOption> {
    let mut options = Vec::new();
    if !models.is_empty() {
        let choices: Vec<SessionConfigSelectOption> = models
            .iter()
            .map(|m| {
                let name = m.name.as_deref().filter(|n| !n.is_empty()).unwrap_or(&m.id);
                SessionConfigSelectOption::new(model_value(&m.provider, &m.id), name)
            })
            .collect();
        let current = state
            .model
            .as_ref()
            .map(|m| model_value(&m.provider, &m.id))
            .unwrap_or_default();
        options.push(
            SessionConfigOption::select(MODEL_CONFIG_ID, "Model", current, choices)
                .description("The pi model powering this session")
                .category(SessionConfigOptionCategory::Model),
        );
    }
    if let Some(first) = levels.first() {
        let choices: Vec<SessionConfigSelectOption> = levels
            .iter()
            .map(|l| SessionConfigSelectOption::new(l.clone(), l.clone()))
            .collect();
        let current = state
            .thinking_level
            .clone()
            .unwrap_or_else(|| first.clone());
        options.push(
            SessionConfigOption::select(THINKING_CONFIG_ID, "Thinking level", current, choices)
                .description("Reasoning effort pi applies to each turn")
                .category(SessionConfigOptionCategory::ThoughtLevel),
        );
    }
    options
}

fn model_value(provider: &str, id: &str) -> String {
    format!("{provider}/{id}")
}

/// Split `provider/id` on the first `/`; both parts must be non-empty.
fn split_model_value(value: &str) -> Option<(&str, &str)> {
    let (provider, model) = value.split_once('/')?;
    (!provider.is_empty() && !model.is_empty()).then_some((provider, model))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn models() -> Vec<PiModel> {
        parse_models(&json!({"models": [
            {"id": "claude-x", "name": "Claude X", "provider": "anthropic", "reasoning": true},
            {"id": "gpt-6", "name": "", "provider": "openai"},
            {"broken": true}
        ]}))
    }

    fn levels() -> Vec<String> {
        vec!["off".into(), "low".into(), "high".into()]
    }

    fn state() -> PiState {
        serde_json::from_value(json!({
            "model": {"id": "claude-x", "provider": "anthropic"},
            "thinkingLevel": "low",
            "messageCount": 3,
            "isStreaming": false
        }))
        .unwrap()
    }

    #[test]
    fn builds_model_and_thinking_options() {
        let options = serde_json::to_value(build(&models(), &levels(), &state())).unwrap();
        assert_eq!(
            options,
            json!([
                {"id": "model", "name": "Model", "description": "The pi model powering this session",
                 "category": "model", "type": "select", "currentValue": "anthropic/claude-x",
                 "options": [{"value": "anthropic/claude-x", "name": "Claude X"},
                             {"value": "openai/gpt-6", "name": "gpt-6"}]},
                {"id": "thinkingLevel", "name": "Thinking level",
                 "description": "Reasoning effort pi applies to each turn",
                 "category": "thought_level", "type": "select", "currentValue": "low",
                 "options": [{"value": "off", "name": "off"}, {"value": "low", "name": "low"},
                             {"value": "high", "name": "high"}]}
            ])
        );
        assert_eq!(state().message_count, 3);
    }

    #[test]
    fn empty_catalogs_omit_options() {
        assert!(build(&[], &[], &PiState::default()).is_empty());
        let only_levels = build(&[], &levels(), &PiState::default());
        assert_eq!(only_levels.len(), 1);
        let current = serde_json::to_value(&only_levels[0]).unwrap()["currentValue"].clone();
        assert_eq!(current, json!("off"), "first level when state has none");
    }

    #[test]
    fn split_model_value_on_first_slash() {
        assert_eq!(split_model_value("openai/gpt-6"), Some(("openai", "gpt-6")));
        assert_eq!(
            split_model_value("or/meta/llama"),
            Some(("or", "meta/llama"))
        );
        assert_eq!(split_model_value("nope"), None);
        assert_eq!(split_model_value("/x"), None);
        assert_eq!(split_model_value("x/"), None);
    }

    #[test]
    fn validate_accepts_advertised_values_only() {
        let options = build(&models(), &levels(), &state());
        assert_eq!(
            validate(&options, "model", "openai/gpt-6").unwrap(),
            ConfigChange::Model {
                provider: "openai".into(),
                model_id: "gpt-6".into()
            }
        );
        assert_eq!(
            validate(&options, "thinkingLevel", "high").unwrap(),
            ConfigChange::ThinkingLevel("high".into())
        );
        for (id, value) in [
            ("thinkingLevel", "none"),
            ("model", "openai/other"),
            ("temperature", "1"),
        ] {
            let err = validate(&options, id, value).unwrap_err();
            assert_eq!(i32::from(err.code), -32602, "{id}={value}");
        }
    }
}
