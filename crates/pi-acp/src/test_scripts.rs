//! Committed shell scripts that unit tests exec.
//!
//! Tests must never write a script and then exec it: `cargo test` runs
//! tests on many threads, and any fork from another thread while a
//! writable descriptor to the script is open (during the write, or inherited
//! by a child that has not exec'd yet) makes the exec fail with `ETXTBSY`.
//! Writing elsewhere and renaming does not help: the inherited descriptor
//! still points at the same inode. Scripts that already exist on disk never
//! have a writable descriptor, so they cannot race.

use std::path::PathBuf;

/// Absolute path of `tests/fixtures/bin/<name>`.
pub fn path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/bin")
        .join(name)
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn every_script_is_executable() {
        let dir = super::path("");
        let mut seen = 0;
        for entry in std::fs::read_dir(&dir).unwrap() {
            let entry = entry.unwrap();
            let mode = entry.metadata().unwrap().permissions().mode();
            assert!(
                mode & 0o111 != 0,
                "{} is not executable",
                entry.path().display()
            );
            seen += 1;
        }
        assert!(seen > 0, "no scripts in {}", dir.display());
    }
}
