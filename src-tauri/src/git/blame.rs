use crate::error::AppError;
use crate::git::repository::discover_repo_root;
use git2::{BlameOptions, Oid, Repository};
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameLine {
    pub line_number: usize,
    pub oid: String,
    pub short_oid: String,
    pub author_name: String,
    pub author_email: String,
    pub author_time: i64,
    pub summary: String,
    pub content: String,
    pub is_hunk_start: bool,
    pub heat_bucket: u8,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileBlameResult {
    pub path: String,
    pub commit_oid: Option<String>,
    pub lines: Vec<BlameLine>,
}

pub fn get_file_blame(
    repo_path: &str,
    file_path: &str,
    commit_oid: Option<&str>,
) -> Result<FileBlameResult, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;
    let norm_path = file_path.replace('\\', "/");

    let mut opts = BlameOptions::new();
    let target_oid = if let Some(oid_str) = commit_oid.map(str::trim).filter(|s| !s.is_empty()) {
        let oid = Oid::from_str(oid_str)?;
        opts.newest_commit(oid);
        Some(oid)
    } else {
        None
    };

    let blame = repo.blame_file(Path::new(&norm_path), Some(&mut opts))?;

    let raw_text = if let Some(oid) = target_oid {
        let commit = repo.find_commit(oid)?;
        let tree = commit.tree()?;
        let entry = tree.get_path(Path::new(&norm_path))?;
        let blob = repo.find_blob(entry.id())?;
        String::from_utf8_lossy(blob.content()).into_owned()
    } else {
        let work_path = root.join(&norm_path);
        if work_path.is_file() {
            std::fs::read_to_string(&work_path)?
        } else if let Ok(head) = repo.head() {
            let commit = head.peel_to_commit()?;
            let tree = commit.tree()?;
            let entry = tree.get_path(Path::new(&norm_path))?;
            let blob = repo.find_blob(entry.id())?;
            String::from_utf8_lossy(blob.content()).into_owned()
        } else {
            return Err(AppError::InvalidPath(format!(
                "File not found for blame: {norm_path}"
            )));
        }
    };

    let text_lines: Vec<&str> = raw_text
        .split('\n')
        .map(|l| l.strip_suffix('\r').unwrap_or(l))
        .collect();

    // Trim trailing empty element after final newline if non-empty file ends with '\n'.
    let line_count = if raw_text.ends_with('\n') && text_lines.len() > 1 {
        text_lines.len() - 1
    } else {
        text_lines.len()
    };

    struct RawBlameEntry {
        line_number: usize,
        oid: Oid,
        author_name: String,
        author_email: String,
        author_time: i64,
        summary: String,
        content: String,
        is_hunk_start: bool,
    }

    let mut summary_cache: HashMap<Oid, String> = HashMap::new();
    let mut raw_entries: Vec<RawBlameEntry> = Vec::with_capacity(line_count);
    let mut min_time = i64::MAX;
    let mut max_time = i64::MIN;
    let mut prev_oid: Option<Oid> = None;

    for (idx, line_text) in text_lines.iter().enumerate().take(line_count) {
        let line_number = idx + 1;
        let content = (*line_text).to_string();

        let Some(hunk) = blame.get_line(line_number) else {
            continue;
        };

        let oid = hunk.final_commit_id();
        let sig = hunk.final_signature();
        let author_name = sig.name().unwrap_or("Unknown").to_string();
        let author_email = sig.email().unwrap_or("").to_string();
        let author_time = sig.when().seconds();

        if author_time > 0 {
            min_time = min_time.min(author_time);
            max_time = max_time.max(author_time);
        }

        let summary = if let Some(cached) = summary_cache.get(&oid) {
            cached.clone()
        } else {
            let msg = if oid.is_zero() {
                "Not Committed Yet".to_string()
            } else {
                repo.find_commit(oid)
                    .ok()
                    .and_then(|c| c.summary().map(str::to_string))
                    .unwrap_or_default()
            };
            summary_cache.insert(oid, msg.clone());
            msg
        };

        let is_hunk_start = prev_oid != Some(oid);
        prev_oid = Some(oid);

        raw_entries.push(RawBlameEntry {
            line_number,
            oid,
            author_name,
            author_email,
            author_time,
            summary,
            content,
            is_hunk_start,
        });
    }

    let span = (max_time - min_time).max(1);
    let lines = raw_entries
        .into_iter()
        .map(|entry| {
            let full_oid = entry.oid.to_string();
            let short_oid = if entry.oid.is_zero() {
                "0000000".to_string()
            } else {
                full_oid.chars().take(7).collect()
            };
            let heat_bucket = if entry.oid.is_zero() {
                4
            } else if max_time <= min_time {
                2
            } else {
                let ratio = ((entry.author_time - min_time) as f64) / (span as f64);
                (ratio * 4.0).round().clamp(0.0, 4.0) as u8
            };

            BlameLine {
                line_number: entry.line_number,
                oid: full_oid,
                short_oid,
                author_name: entry.author_name,
                author_email: entry.author_email,
                author_time: entry.author_time,
                summary: entry.summary,
                content: entry.content,
                is_hunk_start: entry.is_hunk_start,
                heat_bucket,
            }
        })
        .collect();

    Ok(FileBlameResult {
        path: norm_path,
        commit_oid: target_oid.map(|o| o.to_string()),
        lines,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::repository::init_repository;
    use git2::Signature;
    use tempfile::TempDir;

    #[test]
    fn blame_tracks_per_line_attribution_across_commits() {
        let dir = TempDir::new().expect("temp");
        let path_str = dir.path().to_string_lossy().to_string();
        init_repository(&path_str, Some("main")).expect("init");
        let repo = Repository::open(dir.path()).expect("open");

        let file = dir.path().join("lib.rs");
        std::fs::write(&file, "line one\nline two\n").expect("write 1");
        let mut idx = repo.index().expect("idx");
        idx.add_path(Path::new("lib.rs")).expect("add 1");
        idx.write().expect("w 1");
        let t1 = repo.find_tree(idx.write_tree().unwrap()).unwrap();
        let sig1 = Signature::now("Alice", "alice@example.com").unwrap();
        let c1 = repo
            .commit(Some("HEAD"), &sig1, &sig1, "feat: initial lines", &t1, &[])
            .unwrap();

        std::fs::write(&file, "line one\nline two\nline three\n").expect("write 2");
        let mut idx2 = repo.index().expect("idx2");
        idx2.add_path(Path::new("lib.rs")).expect("add 2");
        idx2.write().expect("w 2");
        let t2 = repo.find_tree(idx2.write_tree().unwrap()).unwrap();
        let sig2 = Signature::now("Bob", "bob@example.com").unwrap();
        let c1_obj = repo.find_commit(c1).unwrap();
        let c2 = repo
            .commit(Some("HEAD"), &sig2, &sig2, "fix: add third line", &t2, &[&c1_obj])
            .unwrap();

        let blame = get_file_blame(&path_str, "lib.rs", None).expect("blame");
        assert_eq!(blame.lines.len(), 3);
        assert_eq!(blame.lines[0].author_name, "Alice");
        assert_eq!(blame.lines[0].oid, c1.to_string());
        assert_eq!(blame.lines[0].summary, "feat: initial lines");
        assert!(blame.lines[0].is_hunk_start);

        assert_eq!(blame.lines[1].author_name, "Alice");
        assert!(!blame.lines[1].is_hunk_start);

        assert_eq!(blame.lines[2].author_name, "Bob");
        assert_eq!(blame.lines[2].oid, c2.to_string());
        assert_eq!(blame.lines[2].summary, "fix: add third line");
        assert!(blame.lines[2].is_hunk_start);
    }
}
