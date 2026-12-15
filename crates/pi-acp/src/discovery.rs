//! pi / PiG discovery and version floor.
//!
//! Resolution order per runtime: its `*_BIN` override (`PI_ACP_PI_BIN` or
//! `PI_ACP_PIG_BIN`), then the binary on `PATH`, then well-known install
//! directories, then its `*_CANDIDATES` extras. A runtime never reads the
//! other one's variables.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use agent_client_protocol::v1::schema::Error as AcpError;
use tokio::process::Command;

use crate::runtime_kind::Runtime;

/// System install prefixes probed after user-level locations.
const SYSTEM_DIRS: &[&str] = &["/opt/homebrew/bin", "/usr/local/bin"];
/// Test-only knob (not a public contract, intentionally undocumented in
/// README): `1` skips `SYSTEM_DIRS` so black-box tests are hermetic.
pub const NO_SYSTEM_DIRS_ENV: &str = "PI_ACP_TEST_NO_SYSTEM_DIRS";

/// Lowest supported pi version.
pub const MIN_PI_VERSION: (u32, u32, u32) = (1, 0, 4);
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum DiscoveryError {
    #[error(
        "{rt} was not found on PATH or in well-known install locations. {hint}, or set {env} to the {rt} executable",
        rt = runtime.display(), hint = runtime.install_hint(), env = runtime.bin_env()
    )]
    NotFound { runtime: Runtime },
    #[error(
        "{env} is set to `{}` but that is not an executable file; fix the path or unset it",
        path.display(), env = runtime.bin_env()
    )]
    OverrideInvalid { runtime: Runtime, path: PathBuf },
    #[error(
        "{rt} {}.{}.{} is not supported; pi-acp needs {rt} >= {}.{}.{} ({hint})",
        found.0, found.1, found.2, MIN_PI_VERSION.0, MIN_PI_VERSION.1, MIN_PI_VERSION.2,
        rt = runtime.display(), hint = runtime.install_hint()
    )]
    TooOld {
        runtime: Runtime,
        found: (u32, u32, u32),
    },
    #[error(
        "could not determine the {rt} version (pi-acp needs {rt} >= 1.0.4); `{rt} --version` gave: {output}",
        rt = runtime.display()
    )]
    Unparseable { runtime: Runtime, output: String },
}

impl From<DiscoveryError> for AcpError {
    fn from(err: DiscoveryError) -> Self {
        let code = match err {
            DiscoveryError::NotFound { .. } | DiscoveryError::OverrideInvalid { .. } => -32001,
            DiscoveryError::TooOld { .. } | DiscoveryError::Unparseable { .. } => -32004,
        };
        AcpError::new(code, err.to_string())
    }
}

/// Resolve the runtime executable from an environment lookup.
pub fn resolve(
    runtime: Runtime,
    get_env: impl Fn(&str) -> Option<String>,
) -> Result<PathBuf, DiscoveryError> {
    if let Some(value) = get_env(runtime.bin_env()).filter(|v| !v.trim().is_empty()) {
        let path = PathBuf::from(value);
        return if is_executable_file(&path) {
            Ok(path)
        } else {
            Err(DiscoveryError::OverrideInvalid { runtime, path })
        };
    }
    let system_dirs = if get_env(NO_SYSTEM_DIRS_ENV).as_deref() == Some("1") {
        &[]
    } else {
        SYSTEM_DIRS
    };
    find_on_path(runtime.binary(), get_env("PATH").as_deref())
        .or_else(|| {
            well_known_locations(runtime, &get_env, system_dirs)
                .into_iter()
                .find(|p| is_executable_file(p))
        })
        .ok_or(DiscoveryError::NotFound { runtime })
}

fn well_known_locations(
    runtime: Runtime,
    get_env: &impl Fn(&str) -> Option<String>,
    system_dirs: &[&str],
) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(home) = get_env("HOME")
        .filter(|v| !v.trim().is_empty())
        .map(PathBuf::from)
    {
        if runtime == Runtime::Pig {
            out.push(home.join(".local/bin").join(runtime.binary()));
        } else {
            out.extend(node_home_locations(&home));
        }
    }
    out.extend(
        system_dirs
            .iter()
            .map(|d| Path::new(d).join(runtime.binary())),
    );
    if let Some(extra) = get_env(runtime.candidates_env()).filter(|v| !v.trim().is_empty()) {
        out.extend(
            extra
                .split(':')
                .filter(|d| !d.is_empty())
                .map(|d| PathBuf::from(d).join(runtime.binary())),
        );
    }
    out
}

/// pi's usual home-relative install locations (npm, bun, version managers).
fn node_home_locations(home: &Path) -> Vec<PathBuf> {
    let binary = Runtime::Pi.binary();
    let mut out: Vec<PathBuf> = [
        ".pi/agent/bin",
        ".local/bin",
        ".bun/bin",
        "bin",
        ".bin",
        "local/bin",
        ".volta/bin",
        ".npm-global/bin",
        ".yarn/bin",
        "Library/pnpm",
        ".local/share/pnpm",
        ".asdf/shims",
        ".local/share/mise/shims",
    ]
    .iter()
    .map(|rel| home.join(rel).join(binary))
    .collect();
    let mut nvm = list_subdirs(&home.join(".nvm/versions/node"));
    nvm.sort();
    out.extend(nvm.into_iter().rev().map(|v| v.join("bin").join(binary)));
    for root in [
        home.join("Library/Application Support/fnm/node-versions"),
        home.join(".local/share/fnm/node-versions"),
    ] {
        let mut versions = list_subdirs(&root);
        versions.sort();
        out.extend(
            versions
                .into_iter()
                .rev()
                .map(|v| v.join("installation/bin").join(binary)),
        );
    }
    out
}

fn list_subdirs(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .map(|e| e.path())
                .filter(|p| p.is_dir())
                .collect()
        })
        .unwrap_or_default()
}

fn find_on_path(name: &str, path_value: Option<&str>) -> Option<PathBuf> {
    path_value?
        .split(':')
        .map(|dir| Path::new(if dir.is_empty() { "." } else { dir }).join(name))
        .find(|candidate| is_executable_file(candidate))
}

fn is_executable_file(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(path)
        .map(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

/// Run `<program> --version` and enforce [`MIN_PI_VERSION`].
pub async fn check_version(
    runtime: Runtime,
    program: &Path,
) -> Result<(u32, u32, u32), DiscoveryError> {
    let run = Command::new(program)
        .arg("--version")
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true)
        .output();
    let output = match tokio::time::timeout(VERSION_TIMEOUT, run).await {
        Ok(Ok(out)) => out,
        Ok(Err(e)) => return unparseable(runtime, format!("failed to run `--version`: {e}")),
        Err(_) => return unparseable(runtime, "`--version` timed out after 5s".to_owned()),
    };
    if !output.status.success() {
        return unparseable(
            runtime,
            format!(
                "exit status {}: {}{}",
                output.status,
                String::from_utf8_lossy(&output.stdout).trim(),
                String::from_utf8_lossy(&output.stderr).trim()
            ),
        );
    }
    // Older pi builds print the version on stderr.
    let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
    if text.trim().is_empty() {
        text = String::from_utf8_lossy(&output.stderr).into_owned();
    }
    let version = parse_version(&text).ok_or_else(|| DiscoveryError::Unparseable {
        runtime,
        output: text.trim().to_owned(),
    })?;
    if version < MIN_PI_VERSION {
        return Err(DiscoveryError::TooOld {
            runtime,
            found: version,
        });
    }
    Ok(version)
}

fn unparseable(runtime: Runtime, output: String) -> Result<(u32, u32, u32), DiscoveryError> {
    Err(DiscoveryError::Unparseable { runtime, output })
}

/// Parse the last whitespace-separated token as `major.minor.patch`
/// (a `v` prefix and `-`/`+` suffixes are tolerated).
fn parse_version(text: &str) -> Option<(u32, u32, u32)> {
    let token = text.split_whitespace().last()?;
    let core = token.trim_start_matches('v');
    let core = core.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let triple = (
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
    );
    parts.next().is_none().then_some(triple)
}

#[cfg(test)]
mod tests {
    #[test]
    fn too_old_message_hints_at_update() {
        let msg = super::DiscoveryError::TooOld {
            runtime: Runtime::Pi,
            found: (1, 0, 0),
        }
        .to_string();
        assert!(
            msg.contains("npm install -g @earendil-works/pi-coding-agent"),
            "{msg}"
        );
    }

    use super::*;
    use std::collections::HashMap;
    use std::os::unix::fs::PermissionsExt;

    fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        move |k| map.get(k).cloned()
    }

    /// Only for path resolution, which stats the file: never exec the
    /// result (use `crate::test_scripts`, see its doc).
    fn touch_exec(dir: &Path, name: &str) -> PathBuf {
        fs::create_dir_all(dir).unwrap();
        let p = dir.join(name);
        fs::write(&p, b"#!/bin/sh\n").unwrap();
        fs::set_permissions(&p, fs::Permissions::from_mode(0o755)).unwrap();
        p
    }

    fn scratch(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("pi-acp-disc-{tag}-{}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn parses_last_token_semver() {
        assert_eq!(parse_version("pi 1.8.0"), Some((1, 8, 0)));
        assert_eq!(parse_version("1.8.0"), Some((1, 8, 0)));
        assert_eq!(parse_version("banana"), None);
        assert_eq!(parse_version("pi 1.8"), None);
    }

    #[test]
    fn override_wins_over_path() {
        let dir = scratch("override");
        let bin = touch_exec(&dir.join("o"), "fake");
        let on_path = touch_exec(&dir.join("p"), "pi");
        let got = resolve(
            Runtime::Pi,
            env(&[
                ("PI_ACP_PI_BIN", bin.to_str().unwrap()),
                ("PATH", on_path.parent().unwrap().to_str().unwrap()),
            ]),
        );
        assert_eq!(got, Ok(bin));
    }

    #[test]
    fn invalid_override_is_reported() {
        let got = resolve(Runtime::Pi, env(&[("PI_ACP_PI_BIN", "/nonexistent/pi")]));
        assert!(matches!(got, Err(DiscoveryError::OverrideInvalid { .. })));
    }

    #[test]
    fn candidates_env_is_probed() {
        let dir = scratch("cand");
        let pi = touch_exec(&dir.join("c"), "pi");
        let got = resolve(
            Runtime::Pi,
            env(&[
                ("PATH", "/nonexistent"),
                ("HOME", "/nonexistent"),
                ("PI_ACP_PI_CANDIDATES", dir.join("c").to_str().unwrap()),
                (NO_SYSTEM_DIRS_ENV, "1"),
            ]),
        );
        assert_eq!(got, Ok(pi));
    }

    #[test]
    fn test_knob_disables_system_dirs() {
        let on = well_known_locations(Runtime::Pi, &env(&[]), SYSTEM_DIRS);
        assert!(on.iter().any(|p| p.starts_with("/usr/local/bin")));
        let off = well_known_locations(Runtime::Pi, &env(&[]), &[]);
        assert!(off.is_empty());
    }

    #[tokio::test]
    async fn nonzero_exit_is_unparseable() {
        let bin = crate::test_scripts::path("pi-fail.sh");
        let err = check_version(Runtime::Pi, &bin).await.unwrap_err();
        assert!(
            matches!(&err, DiscoveryError::Unparseable { output, .. } if output.contains("pi 1.8.0"))
        );
    }

    #[test]
    fn missing_pi_is_not_found_with_actionable_message() {
        let err = DiscoveryError::NotFound {
            runtime: Runtime::Pi,
        }
        .to_string();
        assert!(err.contains("PI_ACP_PI_BIN"));
        assert!(err.contains("npm install -g @earendil-works/pi-coding-agent"));
    }
}

#[cfg(test)]
mod pig_tests {
    use super::*;
    use crate::runtime_kind::Runtime;
    use std::collections::HashMap;
    use std::os::unix::fs::PermissionsExt;

    fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        move |k| map.get(k).cloned()
    }

    fn touch_exec(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pi-acp-pig-{tag}-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let p = dir.join("bin");
        fs::write(&p, b"#!/bin/sh\n").unwrap();
        fs::set_permissions(&p, fs::Permissions::from_mode(0o755)).unwrap();
        p
    }

    #[test]
    fn pig_bin_env_is_used() {
        let bin = touch_exec("bin");
        let got = resolve(
            Runtime::Pig,
            env(&[("PI_ACP_PIG_BIN", bin.to_str().unwrap())]),
        );
        assert_eq!(got, Ok(bin));
    }

    #[test]
    fn pig_missing_ignores_pi_bin() {
        let bin = touch_exec("pibin");
        let got = resolve(
            Runtime::Pig,
            env(&[
                ("PI_ACP_PI_BIN", bin.to_str().unwrap()),
                ("PATH", "/nonexistent"),
                ("HOME", "/nonexistent"),
                (NO_SYSTEM_DIRS_ENV, "1"),
            ]),
        );
        let err = got.unwrap_err();
        assert_eq!(
            err,
            DiscoveryError::NotFound {
                runtime: Runtime::Pig
            }
        );
        let msg = err.to_string();
        assert!(
            msg.contains("pig") && msg.contains("PI_ACP_PIG_BIN"),
            "{msg}"
        );
    }

    #[test]
    fn pig_candidates_env_is_probed() {
        let bin = touch_exec("cand");
        let dir = bin.parent().unwrap().join("d");
        fs::create_dir_all(&dir).unwrap();
        fs::copy(&bin, dir.join("pig")).unwrap();
        let got = resolve(
            Runtime::Pig,
            env(&[
                ("PATH", "/nonexistent"),
                ("HOME", "/nonexistent"),
                ("PI_ACP_PIG_CANDIDATES", dir.to_str().unwrap()),
                (NO_SYSTEM_DIRS_ENV, "1"),
            ]),
        );
        assert_eq!(got, Ok(dir.join("pig")));
    }

    #[test]
    fn pig_too_old_names_pig_and_floor() {
        let msg = DiscoveryError::TooOld {
            runtime: Runtime::Pig,
            found: (1, 0, 3),
        }
        .to_string();
        assert!(
            msg.contains("pig") && msg.contains("1.0.4") && msg.contains("1.0.3"),
            "{msg}"
        );
    }

    #[test]
    fn pig_invalid_override_names_pig_env() {
        let got = resolve(Runtime::Pig, env(&[("PI_ACP_PIG_BIN", "/nonexistent/pig")]));
        let msg = got.unwrap_err().to_string();
        assert!(msg.contains("PI_ACP_PIG_BIN"), "{msg}");
    }
}
