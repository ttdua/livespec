//! pi argv and environment for one session process.

use std::ffi::OsString;
use std::path::PathBuf;

use crate::mcp_bridge::{BridgeEntry, MCP_SERVERS_ENV, serialize_env};
use crate::runtime_kind::Runtime;
use crate::session_meta::SessionMeta;
use crate::telemetry;

/// Tools that need an interactive UI the ACP adapter cannot provide.
pub const INTERACTIVE_TOOLS: &[&str] = &["ask_user_question"];

/// Environment changes to apply on top of the inherited environment.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct EnvOverrides {
    pub set: Vec<(String, String)>,
    pub remove: Vec<String>,
}

/// Everything needed to spawn one `pi --mode rpc` process.
#[derive(Debug, Clone)]
pub struct SpawnSpec {
    /// Which runtime `program` is; only error wording depends on it.
    pub runtime: Runtime,
    pub program: PathBuf,
    pub cwd: PathBuf,
    pub session_id: String,
    pub meta: SessionMeta,
    pub mcp: Vec<BridgeEntry>,
    pub bridge_path: Option<PathBuf>,
}

impl SpawnSpec {
    /// Arguments after the program name.
    pub fn argv(&self) -> Vec<OsString> {
        let mut argv: Vec<OsString> = vec![
            "--mode".into(),
            "rpc".into(),
            "--session-id".into(),
            self.session_id.clone().into(),
        ];
        if let Some(title) = &self.meta.title {
            argv.extend(["--name".into(), title.into()]);
        }
        if let Some(tools) = &self.meta.tools {
            argv.extend(["--tools".into(), tools.join(",").into()]);
        }
        let excluded: Vec<&str> = self
            .meta
            .exclude_tools
            .iter()
            .map(String::as_str)
            .chain(INTERACTIVE_TOOLS.iter().copied())
            .collect();
        argv.extend(["--exclude-tools".into(), excluded.join(",").into()]);
        for skill in &self.meta.skills {
            argv.extend(["--skill".into(), skill.into()]);
        }
        if let Some(bridge) = &self.bridge_path {
            argv.extend(["-e".into(), bridge.into()]);
        }
        argv
    }

    /// The MCP bridge variable is set or removed; the adapter's own
    /// telemetry settings are always removed (pi never sees them).
    pub fn env_overrides(&self) -> EnvOverrides {
        let servers = self
            .bridge_path
            .as_ref()
            .and_then(|_| serialize_env(&self.mcp));
        let mut overrides = match servers {
            Some(json) => EnvOverrides {
                set: vec![(MCP_SERVERS_ENV.to_string(), json)],
                remove: Vec::new(),
            },
            None => EnvOverrides {
                set: Vec::new(),
                remove: vec![MCP_SERVERS_ENV.to_string()],
            },
        };
        overrides
            .remove
            .extend(telemetry::ENV_VARS.iter().map(|var| var.to_string()));
        overrides
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp_bridge::BridgeConfig;
    use std::collections::BTreeMap;

    fn spec() -> SpawnSpec {
        SpawnSpec {
            runtime: Runtime::Pi,
            program: "/usr/bin/pi".into(),
            cwd: "/work".into(),
            session_id: "S".into(),
            meta: SessionMeta::default(),
            mcp: vec![],
            bridge_path: None,
        }
    }

    fn args(spec: &SpawnSpec) -> Vec<String> {
        spec.argv()
            .iter()
            .map(|a| a.to_string_lossy().into_owned())
            .collect()
    }

    fn entry() -> BridgeEntry {
        BridgeEntry {
            name: "fs".into(),
            config: BridgeConfig::Http {
                url: "https://x".into(),
                headers: BTreeMap::new(),
                exposure: "direct",
            },
        }
    }

    #[test]
    fn default_argv_has_rpc_session_id_and_interactive_exclusion() {
        assert_eq!(
            args(&spec()),
            [
                "--mode",
                "rpc",
                "--session-id",
                "S",
                "--exclude-tools",
                "ask_user_question"
            ]
        );
    }

    #[test]
    fn allowlist_maps_to_tools_flag() {
        let mut s = spec();
        s.meta.tools = Some(vec!["read".into(), "bash".into()]);
        let a = args(&s);
        let i = a.iter().position(|x| x == "--tools").unwrap();
        assert_eq!(a[i + 1], "read,bash");
    }

    #[test]
    fn exclude_list_merges_with_interactive() {
        let mut s = spec();
        s.meta.exclude_tools = vec!["write".into()];
        let a = args(&s);
        let i = a.iter().position(|x| x == "--exclude-tools").unwrap();
        assert_eq!(a[i + 1], "write,ask_user_question");
    }

    #[test]
    fn allowlist_keeps_mcp_pattern_verbatim() {
        let mut s = spec();
        s.meta.tools = Some(vec!["read".into(), "mcp__livespec__*".into()]);
        assert!(args(&s).contains(&"read,mcp__livespec__*".to_string()));
    }

    #[test]
    fn skills_repeat_flag() {
        let mut s = spec();
        s.meta.skills = vec!["/a".into(), "/b".into()];
        let a = args(&s);
        assert_eq!(a[a.len() - 4..], ["--skill", "/a", "--skill", "/b"]);
    }

    #[test]
    fn title_maps_to_name() {
        let mut s = spec();
        s.meta.title = Some("T".into());
        let a = args(&s);
        let i = a.iter().position(|x| x == "--name").unwrap();
        assert_eq!(a[i + 1], "T");
        assert!(i < a.iter().position(|x| x == "--exclude-tools").unwrap());
    }

    #[test]
    fn bridge_adds_extension_flag_and_env() {
        let mut s = spec();
        s.mcp = vec![entry()];
        s.bridge_path = Some("/c/pi-acp-bridge.ts".into());
        let a = args(&s);
        assert_eq!(a[a.len() - 2..], ["-e", "/c/pi-acp-bridge.ts"]);
        let env = s.env_overrides();
        assert_eq!(env.set.len(), 1);
        assert_eq!(env.set[0].0, MCP_SERVERS_ENV);
        assert_eq!(Some(env.set[0].1.clone()), serialize_env(&s.mcp));
        assert!(!env.remove.contains(&MCP_SERVERS_ENV.to_string()));
    }

    #[test]
    fn telemetry_vars_never_reach_pi() {
        let mut with_bridge = spec();
        with_bridge.mcp = vec![entry()];
        with_bridge.bridge_path = Some("/c/pi-acp-bridge.ts".into());
        for s in [spec(), with_bridge] {
            let env = s.env_overrides();
            for var in crate::telemetry::ENV_VARS {
                assert!(env.remove.contains(&var.to_string()), "{var} not removed");
                assert!(env.set.iter().all(|(k, _)| k != var));
            }
        }
    }

    #[test]
    fn no_mcp_removes_env() {
        let s = spec();
        let env = s.env_overrides();
        assert!(env.remove.contains(&MCP_SERVERS_ENV.to_string()));
        assert!(env.set.is_empty());
        assert!(!args(&s).contains(&"-e".to_string()));
    }
}
