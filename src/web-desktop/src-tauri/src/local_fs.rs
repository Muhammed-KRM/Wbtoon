use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// Sanitizes a relative storage key and enforces strict confinement inside `base_dir`.
pub fn resolve_safe_path(base_dir: &Path, relative_key: &str) -> Result<PathBuf, String> {
    let normalized = relative_key.replace('\\', "/");
    let mut clean = PathBuf::from(base_dir);
    let mut segment_count = 0usize;

    for raw in normalized.split('/') {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed == "." {
            continue;
        }
        if trimmed == ".." || trimmed.contains(':') {
            return Err(format!("Unsafe path traversal token rejected: '{trimmed}'"));
        }
        let candidate = Path::new(trimmed);
        for comp in candidate.components() {
            match comp {
                Component::Normal(part) => {
                    clean.push(part);
                    segment_count += 1;
                }
                _ => return Err("Non-normal path component rejected.".to_string()),
            }
        }
    }

    if segment_count == 0 {
        return Err("Empty storage key rejected.".to_string());
    }
    Ok(clean)
}

/// Writes translated page bytes safely inside a user-approved PC folder and returns (path, sha256_hex).
pub fn save_chapter_page_safely(
    base_dir: &Path,
    relative_key: &str,
    bytes: &[u8],
) -> Result<(PathBuf, String), String> {
    let target = resolve_safe_path(base_dir, relative_key)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Directory create failed: {e}"))?;
    }
    fs::write(&target, bytes).map_err(|e| format!("File write failed: {e}"))?;

    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();

    Ok((target, digest))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_parent_traversal_and_drive_prefixes() {
        let base = std::env::temp_dir().join("wbtoon_rust_fs_test_reject");
        assert!(resolve_safe_path(&base, "../../etc/passwd").is_err());
        assert!(resolve_safe_path(&base, "C:/Windows/win.ini").is_err());
        assert!(resolve_safe_path(&base, "").is_err());
    }

    #[test]
    fn writes_page_inside_user_folder_with_sha256() {
        let base = std::env::temp_dir().join("wbtoon_rust_fs_test_ok");
        let _ = fs::remove_dir_all(&base);

        let payload = b"\x89PNG\r\n\x1a\nwbtoon_page";
        let (saved_path, sha) =
            save_chapter_page_safely(&base, "crazy_demon/ch_222/page_001.png", payload).unwrap();

        assert!(saved_path.starts_with(&base));
        assert_eq!(fs::read(&saved_path).unwrap(), payload);
        assert_eq!(sha.len(), 64);

        let _ = fs::remove_dir_all(&base);
    }
}
