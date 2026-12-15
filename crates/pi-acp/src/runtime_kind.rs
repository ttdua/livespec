//! Which agent runtime `pi-acp` drives: pi (Node) or PiG (Go port).
//!
//! Chosen once by argv (`--runtime`); it selects discovery names and error
//! wording. The ACP-facing behaviour is shared.

/// The agent executable behind one adapter process.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Runtime {
    Pi,
    Pig,
}

impl Runtime {
    /// The `--runtime` value, `None` when unknown.
    pub fn parse(arg: &str) -> Option<Runtime> {
        match arg {
            "pi" => Some(Runtime::Pi),
            "pig" => Some(Runtime::Pig),
            _ => None,
        }
    }

    /// Executable name looked up on `PATH` and in install directories.
    pub fn binary(self) -> &'static str {
        self.display()
    }

    /// Env var holding the absolute path of the executable.
    pub fn bin_env(self) -> &'static str {
        match self {
            Runtime::Pi => "PI_ACP_PI_BIN",
            Runtime::Pig => "PI_ACP_PIG_BIN",
        }
    }

    /// Env var with extra `:`-separated directories to probe.
    pub fn candidates_env(self) -> &'static str {
        match self {
            Runtime::Pi => "PI_ACP_PI_CANDIDATES",
            Runtime::Pig => "PI_ACP_PIG_CANDIDATES",
        }
    }

    /// Name used in messages.
    pub fn display(self) -> &'static str {
        match self {
            Runtime::Pi => "pi",
            Runtime::Pig => "pig",
        }
    }

    /// One sentence telling the user how to install or update.
    pub fn install_hint(self) -> &'static str {
        match self {
            Runtime::Pi => "Install it with `npm install -g @earendil-works/pi-coding-agent`",
            Runtime::Pig => "Install PiG from https://pi-in-go.dev",
        }
    }
}

impl std::fmt::Display for Runtime {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.display())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_known_runtimes_only() {
        assert_eq!(Runtime::parse("pi"), Some(Runtime::Pi));
        assert_eq!(Runtime::parse("pig"), Some(Runtime::Pig));
        assert_eq!(Runtime::parse("node"), None);
    }
}
