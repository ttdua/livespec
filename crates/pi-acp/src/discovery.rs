//! pi discovery and version floor.
//!
//! Resolution order: `PI_ACP_PI_BIN`, then `pi` on `PATH`, then
//! well-known install directories, then `PI_ACP_PI_CANDIDATES` extras.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use agent_client_protocol::v1::schema::Error as AcpError;
use tokio::process::Command;

pub const PI_BIN_ENV: &str = "PI_ACP_PI_BIN";
pub const PI_CANDIDATES_ENV: &str = "PI_ACP_PI_CANDIDATES";
const PI_BINARY: &str = "pi";

/// System install prefixes probed after user-level locations.
const SYSTEM_PI_DIRS: &[&str] = &["/opt/homebrew/bin", "/usr/local/bin"];
/// Test-only knob (not a public contract, intentionally undocumented in
/// README): `1` skips `SYSTEM_PI_DIRS` so black-box tests are hermetic.
pub const NO_SYSTEM_DIRS_ENV: &str = "PI_ACP_TEST_NO_SYSTEM_DIRS";

/// Lowest supported pi version.
pub const MIN_PI_VERSION: (u32, u32, u32) = (1, 0, 4);
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum DiscoveryError {
    #[error(
        "pi was not found on PATH or in well-known install locations. Install it with \
         `npm install -g @earendil-works/pi-coding-agent`, or set PI_ACP_PI_BIN to the pi executable"
    )]
    NotFound,
    #[error(
        "PI_ACP_PI_BIN is set to `{}` but that is not an executable file; fix the path or unset it",
        path.display()
    )]
    OverrideInvalid { path: PathBuf },
    #[error(
        "pi {}.{}.{} is not supported; pi-acp needs pi >= {}.{}.{} (update with npm install -g @earendil-works/pi-coding-agent)",
        found.0, found.1, found.2, MIN_PI_VERSION.0, MIN_PI_VERSION.1, MIN_PI_VERSION.2
    )]
    TooOld { found: (u32, u32, u32) },
    #[error(
        "could not determine the pi version (pi-acp needs pi >= 1.0.4); `pi --version` gave: {output}"
    )]
    Unparseable { output: String },
}

impl From<DiscoveryError> for AcpError {
    fn from(err: DiscoveryError) -> Self {
        let code = match err {
            DiscoveryError::NotFound | DiscoveryError::OverrideInvalid { .. } => -32001,
            DiscoveryError::TooOld { .. } | DiscoveryError::Unparseable { .. } => -32004,
        };
        AcpError::new(code, err.to_string())
    }
}

/// Resolve the pi executable from an environment lookup.
pub fn resolve_pi(get_env: impl Fn(&str) -> Option<String>) -> Result<PathBuf, DiscoveryError> {
    if let Some(value) = get_env(PI_BIN_ENV).filter(|v| !v.trim().is_empty()) {
        let path = PathBuf::from(value);
        return if is_executable_file(&path) {
            Ok(path)
        } else {
            Err(DiscoveryError::OverrideInvalid { path })
        };
    }
    let system_dirs = if get_env(NO_SYSTEM_DIRS_ENV).as_deref() == Some("1") {
        &[]
    } else {
        SYSTEM_PI_DIRS
    };
    find_on_path(PI_BINARY, get_env("PATH").as_deref())
        .or_else(|| {
            well_known_pi_locations(&get_env, system_dirs)
                .into_iter()
                .find(|p| is_executable_file(p))
        })
        .ok_or(DiscoveryError::NotFound)
}

fn well_known_pi_locations(
    get_env: &impl Fn(&str) -> Option<String>,
    system_dirs: &[&str],
) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(home) = get_env("HOME")
        .filter(|v| !v.trim().is_empty())
        .map(PathBuf::from)
    {
        for rel in [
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
        ] {
            out.push(home.join(rel).join(PI_BINARY));
        }
        let mut nvm = list_subdirs(&home.join(".nvm/versions/node"));
        nvm.sort();
        out.extend(nvm.into_iter().rev().map(|v| v.join("bin").join(PI_BINARY)));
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
                    .map(|v| v.join("installation/bin").join(PI_BINARY)),
            );
        }
    }
    out.extend(system_dirs.iter().map(|d| Path::new(d).join(PI_BINARY)));
    if let Some(extra) = get_env(PI_CANDIDATES_ENV).filter(|v| !v.trim().is_empty()) {
        out.extend(
            extra
                .split(':')
                .filter(|d| !d.is_empty())
                .map(|d| PathBuf::from(d).join(PI_BINARY)),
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
pub async fn check_version(program: &Path) -> Result<(u32, u32, u32), DiscoveryError> {
    let run = Command::new(program)
        .arg("--version")
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true)
        .output();
    let output = match tokio::time::timeout(VERSION_TIMEOUT, run).await {
        Ok(Ok(out)) => out,
        Ok(Err(e)) => return unparseable(format!("failed to run `--version`: {e}")),
        Err(_) => return unparseable("`--version` timed out after 5s".to_owned()),
    };
    if !output.status.success() {
        return unparseable(format!(
            "exit status {}: {}{}",
            output.status,
            String::from_utf8_lossy(&output.stdout).trim(),
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    // Older pi builds print the version on stderr.
    let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
    if text.trim().is_empty() {
        text = String::from_utf8_lossy(&output.stderr).into_owned();
    }
    let version = parse_version(&text).ok_or_else(|| DiscoveryError::Unparseable {
        output: text.trim().to_owned(),
    })?;
    if version < MIN_PI_VERSION {
        return Err(DiscoveryError::TooOld { found: version });
    }
    Ok(version)
}

fn unparseable(output: String) -> Result<(u32, u32, u32), DiscoveryError> {
    Err(DiscoveryError::Unparseable { output })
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
        let msg = super::DiscoveryError::TooOld { found: (1, 0, 0) }.to_string();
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
        let got = resolve_pi(env(&[
            (PI_BIN_ENV, bin.to_str().unwrap()),
            ("PATH", on_path.parent().unwrap().to_str().unwrap()),
        ]));
        assert_eq!(got, Ok(bin));
    }

    #[test]
    fn invalid_override_is_reported() {
        let got = resolve_pi(env(&[(PI_BIN_ENV, "/nonexistent/pi")]));
        assert!(matches!(got, Err(DiscoveryError::OverrideInvalid { .. })));
    }

    #[test]
    fn candidates_env_is_probed() {
        let dir = scratch("cand");
        let pi = touch_exec(&dir.join("c"), "pi");
        let got = resolve_pi(env(&[
            ("PATH", "/nonexistent"),
            ("HOME", "/nonexistent"),
            (PI_CANDIDATES_ENV, dir.join("c").to_str().unwrap()),
            (NO_SYSTEM_DIRS_ENV, "1"),
        ]));
        assert_eq!(got, Ok(pi));
    }

    #[test]
    fn test_knob_disables_system_dirs() {
        let on = well_known_pi_locations(&env(&[]), SYSTEM_PI_DIRS);
        assert!(on.iter().any(|p| p.starts_with("/usr/local/bin")));
        let off = well_known_pi_locations(&env(&[]), &[]);
        assert!(off.is_empty());
    }

    #[tokio::test]
    async fn nonzero_exit_is_unparseable() {
        let dir = scratch("exit");
        let bin = dir.join("pi-fail");
        fs::write(&bin, "#!/bin/sh\necho 'pi 1.8.0'\nexit 3\n").unwrap();
        fs::set_permissions(&bin, fs::Permissions::from_mode(0o755)).unwrap();
        let err = check_version(&bin).await.unwrap_err();
        assert!(
            matches!(&err, DiscoveryError::Unparseable { output } if output.contains("pi 1.8.0"))
        );
    }

    #[test]
    fn missing_pi_is_not_found_with_actionable_message() {
        let err = DiscoveryError::NotFound.to_string();
        assert!(err.contains("PI_ACP_PI_BIN"));
        assert!(err.contains("npm install -g @earendil-works/pi-coding-agent"));
    }
}
