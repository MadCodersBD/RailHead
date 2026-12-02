use crate::error::AppError;
use crate::git::repository::discover_repo_root;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine as _;
use git2::{Diff, DiffOptions, Oid, Patch, Repository, Status, StatusOptions};
use serde::Serialize;
use std::path::Path;

const MAX_IMAGE_DIFF_BYTES: usize = 10 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageDiffData {
    pub path: String,
    pub mime_type: String,
    pub old_data_uri: Option<String>,
    pub new_data_uri: Option<String>,
    pub old_bytes: usize,
    pub new_bytes: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileStatusItem {
    pub path: String,
    pub old_path: Option<String>,
    pub status_code: String,
    pub staged: bool,
    pub unstaged: bool,
    pub untracked: bool,
    pub conflicted: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkingTreeStatus {
    pub staged: Vec<FileStatusItem>,
    pub unstaged: Vec<FileStatusItem>,
    pub conflicted: Vec<FileStatusItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub origin: String,
    pub old_lineno: Option<u32>,
    pub new_lineno: Option<u32>,
    pub content: String,
    pub line_index: usize,
    #[serde(skip_serializing)]
    pub raw_eol: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffHunk {
    pub index: usize,
    pub header: String,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub path: String,
    pub old_path: Option<String>,
    pub is_binary: bool,
    pub is_untracked: bool,
    pub additions: usize,
    pub deletions: usize,
    pub hunks: Vec<DiffHunk>,
}

pub fn get_working_status(repo_path: &str) -> Result<WorkingTreeStatus, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;

    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .renames_head_to_index(true)
        .renames_index_to_workdir(true)
        .exclude_submodules(true);

    let statuses = repo.statuses(Some(&mut opts))?;

    let mut staged = Vec::new();
    let mut unstaged = Vec::new();
    let mut conflicted = Vec::new();

    let staged_mask = Status::INDEX_NEW
        | Status::INDEX_MODIFIED
        | Status::INDEX_DELETED
        | Status::INDEX_RENAMED
        | Status::INDEX_TYPECHANGE;
    let unstaged_mask =
        Status::WT_MODIFIED | Status::WT_DELETED | Status::WT_RENAMED | Status::WT_TYPECHANGE;

    for entry in statuses.iter() {
        let s = entry.status();
        if s.is_ignored() || s == Status::CURRENT {
            continue;
        }

        let path = entry.path().unwrap_or("").replace('\\', "/");

        if s.intersects(Status::CONFLICTED) {
            conflicted.push(FileStatusItem {
                path: path.clone(),
                old_path: None,
                status_code: "U".to_string(),
                staged: false,
                unstaged: false,
                untracked: false,
                conflicted: true,
            });
            continue;
        }

        if s.intersects(staged_mask) {
            let code = if s.intersects(Status::INDEX_NEW) {
                "A"
            } else if s.intersects(Status::INDEX_DELETED) {
                "D"
            } else if s.intersects(Status::INDEX_RENAMED) {
                "R"
            } else if s.intersects(Status::INDEX_TYPECHANGE) {
                "T"
            } else {
                "M"
            };
            let old_path = entry
                .head_to_index()
                .and_then(|d| d.old_file().path())
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .filter(|op| op != &path);

            staged.push(FileStatusItem {
                path: path.clone(),
                old_path,
                status_code: code.to_string(),
                staged: true,
                unstaged: false,
                untracked: false,
                conflicted: false,
            });
        }

        if s.intersects(unstaged_mask) || s.intersects(Status::WT_NEW) {
            let is_untracked = s.intersects(Status::WT_NEW);
            let code = if is_untracked {
                "?"
            } else if s.intersects(Status::WT_DELETED) {
                "D"
            } else if s.intersects(Status::WT_RENAMED) {
                "R"
            } else if s.intersects(Status::WT_TYPECHANGE) {
                "T"
            } else {
                "M"
            };
            let old_path = entry
                .index_to_workdir()
                .and_then(|d| d.old_file().path())
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .filter(|op| op != &path);

            unstaged.push(FileStatusItem {
                path,
                old_path,
                status_code: code.to_string(),
                staged: false,
                unstaged: true,
                untracked: is_untracked,
                conflicted: false,
            });
        }
    }

    staged.sort_by(|a, b| a.path.cmp(&b.path));
    unstaged.sort_by(|a, b| a.path.cmp(&b.path));
    conflicted.sort_by(|a, b| a.path.cmp(&b.path));

    Ok(WorkingTreeStatus {
        staged,
        unstaged,
        conflicted,
    })
}

pub fn get_working_file_diff(
    repo_path: &str,
    file_path: &str,
    staged: bool,
    ignore_whitespace: bool,
) -> Result<FileDiff, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;
    let norm_path = file_path.replace('\\', "/");

    if !staged && is_untracked_file(&repo, &norm_path) {
        return build_untracked_file_diff(&root, &norm_path);
    }

    let mut opts = DiffOptions::new();
    opts.pathspec(&norm_path)
        .disable_pathspec_match(true)
        .context_lines(3)
        .ignore_whitespace(ignore_whitespace);

    let diff = if staged {
        let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
        repo.diff_tree_to_index(head_tree.as_ref(), None, Some(&mut opts))?
    } else {
        repo.diff_index_to_workdir(None, Some(&mut opts))?
    };

    extract_first_file_diff(&diff, &norm_path)
}

pub fn get_commit_file_diff(
    repo_path: &str,
    oid_str: &str,
    file_path: &str,
    ignore_whitespace: bool,
) -> Result<FileDiff, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;
    let oid = Oid::from_str(oid_str.trim())?;
    let commit = repo.find_commit(oid)?;
    let commit_tree = commit.tree()?;
    let parent_tree = if commit.parent_count() > 0 {
        Some(commit.parent(0)?.tree()?)
    } else {
        None
    };

    let norm_path = file_path.replace('\\', "/");
    let mut opts = DiffOptions::new();
    opts.pathspec(&norm_path)
        .disable_pathspec_match(true)
        .context_lines(3)
        .ignore_whitespace(ignore_whitespace);

    let diff = repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&commit_tree), Some(&mut opts))?;
    extract_first_file_diff(&diff, &norm_path)
}

pub fn get_stash_diff(repo_path: &str, stash_index: usize) -> Result<Vec<FileDiff>, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;
    let spec = format!("stash@{{{stash_index}}}");
    let stash_obj = repo.revparse_single(&spec)?;
    let stash_commit = stash_obj.peel_to_commit()?;
    let stash_tree = stash_commit.tree()?;
    let parent_tree = if stash_commit.parent_count() > 0 {
        Some(stash_commit.parent(0)?.tree()?)
    } else {
        None
    };

    let diff = repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&stash_tree), None)?;
    let mut files = Vec::new();
    for idx in 0..diff.deltas().len() {
        if let Some(delta) = diff.get_delta(idx) {
            let p = delta
                .new_file()
                .path()
                .or_else(|| delta.old_file().path())
                .map(|x| x.to_string_lossy().replace('\\', "/"))
                .unwrap_or_default();
            files.push(extract_delta_diff(&diff, idx, &p)?);
        }
    }
    Ok(files)
}

/// Build an exact unified patch for either an entire hunk or selected line indices within that hunk.
/// Preserves raw line endings (`\r\n` vs `\n`) so `git apply` works cleanly on Windows CRLF and LF files.
pub fn build_patch_bytes(
    file_diff: &FileDiff,
    hunk_index: usize,
    selected_lines: Option<&[usize]>,
    reverse: bool,
) -> Result<Vec<u8>, AppError> {
    let hunk = file_diff
        .hunks
        .get(hunk_index)
        .ok_or_else(|| AppError::Internal(format!("Hunk {hunk_index} out of range")))?;

    let old_path = file_diff.old_path.as_deref().unwrap_or(&file_diff.path);
    let new_path = &file_diff.path;

    let mut out_lines: Vec<String> = Vec::new();
    let mut old_count = 0u32;
    let mut new_count = 0u32;
    let mut has_changes = false;

    for line in &hunk.lines {
        let is_selected = selected_lines
            .map(|sel| sel.contains(&line.line_index))
            .unwrap_or(true);

        match line.origin.as_str() {
            " " => {
                old_count += 1;
                new_count += 1;
                out_lines.push(format!(" {}{}", line.content, line.raw_eol));
                if line.raw_eol.is_empty() {
                    out_lines.push("\\ No newline at end of file\n".to_string());
                }
            }
            "+" => {
                if is_selected {
                    has_changes = true;
                    new_count += 1;
                    out_lines.push(format!("+{}{}", line.content, line.raw_eol));
                    if line.raw_eol.is_empty() {
                        out_lines.push("\\ No newline at end of file\n".to_string());
                    }
                } else if reverse {
                    // Unstaging selected lines: unselected '+' lines are currently in the index,
                    // so keep them as context lines for `git apply --cached -R`.
                    old_count += 1;
                    new_count += 1;
                    out_lines.push(format!(" {}{}", line.content, line.raw_eol));
                    if line.raw_eol.is_empty() {
                        out_lines.push("\\ No newline at end of file\n".to_string());
                    }
                }
            }
            "-" => {
                if is_selected {
                    has_changes = true;
                    old_count += 1;
                    out_lines.push(format!("-{}{}", line.content, line.raw_eol));
                    if line.raw_eol.is_empty() {
                        out_lines.push("\\ No newline at end of file\n".to_string());
                    }
                } else if !reverse {
                    // Staging selected lines: unselected '-' lines still exist in HEAD/index,
                    // so keep them as context lines for `git apply --cached`.
                    old_count += 1;
                    new_count += 1;
                    out_lines.push(format!(" {}{}", line.content, line.raw_eol));
                    if line.raw_eol.is_empty() {
                        out_lines.push("\\ No newline at end of file\n".to_string());
                    }
                }
            }
            _ => {}
        }
    }

    if !has_changes {
        return Err(AppError::Internal(
            "No changed lines selected in hunk".to_string(),
        ));
    }

    let old_start = if old_count == 0 { 0 } else { hunk.old_start };
    let new_start = if new_count == 0 { 0 } else { hunk.new_start };

    let mut patch = format!(
        "diff --git a/{old_path} b/{new_path}\n--- a/{old_path}\n+++ b/{new_path}\n@@ -{old_start},{old_count} +{new_start},{new_count} @@\n"
    );
    for l in out_lines {
        patch.push_str(&l);
    }

    Ok(patch.into_bytes())
}

fn is_untracked_file(repo: &Repository, path: &str) -> bool {
    repo.status_file(Path::new(path))
        .map(|s| s.intersects(Status::WT_NEW))
        .unwrap_or(false)
}

fn build_untracked_file_diff(root: &Path, path: &str) -> Result<FileDiff, AppError> {
    let full = root.join(path);
    let bytes = std::fs::read(&full)?;
    let is_binary = bytes.iter().take(8192).any(|&b| b == 0);
    if is_binary {
        return Ok(FileDiff {
            path: path.to_string(),
            old_path: None,
            is_binary: true,
            is_untracked: true,
            additions: 0,
            deletions: 0,
            hunks: Vec::new(),
        });
    }

    let text = String::from_utf8_lossy(&bytes);
    let mut lines = Vec::new();

    for (idx, segment) in text.split_inclusive('\n').enumerate() {
        let (content, raw_eol) = if let Some(stripped) = segment.strip_suffix("\r\n") {
            (stripped.to_string(), "\r\n".to_string())
        } else if let Some(stripped) = segment.strip_suffix('\n') {
            (stripped.to_string(), "\n".to_string())
        } else {
            (segment.to_string(), String::new())
        };
        lines.push(DiffLine {
            origin: "+".to_string(),
            old_lineno: None,
            new_lineno: Some((idx + 1) as u32),
            content,
            line_index: idx,
            raw_eol,
        });
    }

    let count = lines.len() as u32;
    let hunks = if count == 0 {
        Vec::new()
    } else {
        vec![DiffHunk {
            index: 0,
            header: format!("@@ -0,0 +1,{count} @@"),
            old_start: 0,
            old_lines: 0,
            new_start: 1,
            new_lines: count,
            lines,
        }]
    };

    Ok(FileDiff {
        path: path.to_string(),
        old_path: None,
        is_binary: false,
        is_untracked: true,
        additions: count as usize,
        deletions: 0,
        hunks,
    })
}

fn extract_first_file_diff(diff: &Diff<'_>, fallback_path: &str) -> Result<FileDiff, AppError> {
    if diff.deltas().len() == 0 {
        return Ok(FileDiff {
            path: fallback_path.to_string(),
            old_path: None,
            is_binary: false,
            is_untracked: false,
            additions: 0,
            deletions: 0,
            hunks: Vec::new(),
        });
    }
    extract_delta_diff(diff, 0, fallback_path)
}

fn extract_delta_diff(diff: &Diff<'_>, idx: usize, fallback_path: &str) -> Result<FileDiff, AppError> {
    let delta = diff
        .get_delta(idx)
        .ok_or_else(|| AppError::Internal("Missing diff delta".to_string()))?;

    let path = delta
        .new_file()
        .path()
        .or_else(|| delta.old_file().path())
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_else(|| fallback_path.to_string());
    let old_path = delta
        .old_file()
        .path()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .filter(|op| op != &path);

    if delta.flags().is_binary() {
        return Ok(FileDiff {
            path,
            old_path,
            is_binary: true,
            is_untracked: false,
            additions: 0,
            deletions: 0,
            hunks: Vec::new(),
        });
    }

    let Some(patch) = Patch::from_diff(diff, idx)? else {
        return Ok(FileDiff {
            path,
            old_path,
            is_binary: delta.flags().is_binary(),
            is_untracked: false,
            additions: 0,
            deletions: 0,
            hunks: Vec::new(),
        });
    };

    let (_, additions, deletions) = patch.line_stats()?;
    let mut hunks = Vec::new();

    for h_idx in 0..patch.num_hunks() {
        let (hunk_hdr, line_count) = patch.hunk(h_idx)?;
        let header = String::from_utf8_lossy(hunk_hdr.header())
            .trim_end()
            .to_string();

        let mut lines = Vec::new();
        for l_idx in 0..line_count {
            let line = patch.line_in_hunk(h_idx, l_idx)?;
            let origin = line.origin();
            if origin != '+' && origin != '-' && origin != ' ' {
                continue;
            }
            let raw_str = String::from_utf8_lossy(line.content()).to_string();
            let (content, raw_eol) = if let Some(stripped) = raw_str.strip_suffix("\r\n") {
                (stripped.to_string(), "\r\n".to_string())
            } else if let Some(stripped) = raw_str.strip_suffix('\n') {
                (stripped.to_string(), "\n".to_string())
            } else {
                (raw_str, String::new())
            };

            lines.push(DiffLine {
                origin: origin.to_string(),
                old_lineno: line.old_lineno(),
                new_lineno: line.new_lineno(),
                content,
                line_index: lines.len(),
                raw_eol,
            });
        }

        hunks.push(DiffHunk {
            index: h_idx,
            header,
            old_start: hunk_hdr.old_start(),
            old_lines: hunk_hdr.old_lines(),
            new_start: hunk_hdr.new_start(),
            new_lines: hunk_hdr.new_lines(),
            lines,
        });
    }

    Ok(FileDiff {
        path,
        old_path,
        is_binary: false,
        is_untracked: false,
        additions,
        deletions,
        hunks,
    })
}

pub fn image_mime_type(file_path: &str) -> Option<&'static str> {
    let ext = Path::new(file_path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())?;
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"),
        "bmp" => Some("image/bmp"),
        "ico" => Some("image/x-icon"),
        _ => None,
    }
}

pub fn is_image_extension(file_path: &str) -> bool {
    image_mime_type(file_path).is_some()
}

fn encode_data_uri(mime: &str, bytes: &[u8]) -> Option<String> {
    if bytes.is_empty() || bytes.len() > MAX_IMAGE_DIFF_BYTES {
        return None;
    }
    Some(format!("data:{mime};base64,{}", BASE64_STANDARD.encode(bytes)))
}

fn read_tree_blob_bytes(
    repo: &Repository,
    tree: Option<&git2::Tree<'_>>,
    norm_path: &str,
) -> Option<Vec<u8>> {
    let t = tree?;
    let entry = t.get_path(Path::new(norm_path)).ok()?;
    let blob = repo.find_blob(entry.id()).ok()?;
    Some(blob.content().to_vec())
}

fn read_index_blob_bytes(repo: &Repository, norm_path: &str) -> Option<Vec<u8>> {
    let index = repo.index().ok()?;
    let entry = index.get_path(Path::new(norm_path), 0)?;
    let blob = repo.find_blob(entry.id).ok()?;
    Some(blob.content().to_vec())
}

pub fn get_working_image_diff(
    repo_path: &str,
    file_path: &str,
    staged: bool,
) -> Result<ImageDiffData, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;
    let norm_path = file_path.replace('\\', "/");
    let mime = image_mime_type(&norm_path).ok_or_else(|| {
        AppError::InvalidPath(format!("Unsupported image format for diff: {norm_path}"))
    })?;

    let (old_bytes_vec, new_bytes_vec) = if staged {
        let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
        let old_b = read_tree_blob_bytes(&repo, head_tree.as_ref(), &norm_path);
        let new_b = read_index_blob_bytes(&repo, &norm_path);
        (old_b, new_b)
    } else {
        let old_b = read_index_blob_bytes(&repo, &norm_path);
        let work_file = root.join(&norm_path);
        let new_b = if work_file.is_file() {
            std::fs::read(&work_file).ok()
        } else {
            None
        };
        (old_b, new_b)
    };

    let old_bytes = old_bytes_vec.as_ref().map_or(0, Vec::len);
    let new_bytes = new_bytes_vec.as_ref().map_or(0, Vec::len);

    Ok(ImageDiffData {
        path: norm_path,
        mime_type: mime.to_string(),
        old_data_uri: old_bytes_vec.as_deref().and_then(|b| encode_data_uri(mime, b)),
        new_data_uri: new_bytes_vec.as_deref().and_then(|b| encode_data_uri(mime, b)),
        old_bytes,
        new_bytes,
    })
}

pub fn get_commit_image_diff(
    repo_path: &str,
    oid_str: &str,
    file_path: &str,
) -> Result<ImageDiffData, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;
    let norm_path = file_path.replace('\\', "/");
    let mime = image_mime_type(&norm_path).ok_or_else(|| {
        AppError::InvalidPath(format!("Unsupported image format for diff: {norm_path}"))
    })?;

    let oid = Oid::from_str(oid_str.trim())?;
    let commit = repo.find_commit(oid)?;
    let commit_tree = commit.tree()?;
    let parent_tree = if commit.parent_count() > 0 {
        Some(commit.parent(0)?.tree()?)
    } else {
        None
    };

    let old_bytes_vec = read_tree_blob_bytes(&repo, parent_tree.as_ref(), &norm_path);
    let new_bytes_vec = read_tree_blob_bytes(&repo, Some(&commit_tree), &norm_path);

    let old_bytes = old_bytes_vec.as_ref().map_or(0, Vec::len);
    let new_bytes = new_bytes_vec.as_ref().map_or(0, Vec::len);

    Ok(ImageDiffData {
        path: norm_path,
        mime_type: mime.to_string(),
        old_data_uri: old_bytes_vec.as_deref().and_then(|b| encode_data_uri(mime, b)),
        new_data_uri: new_bytes_vec.as_deref().and_then(|b| encode_data_uri(mime, b)),
        old_bytes,
        new_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::cli::{run_git_with_stdin, CommandLogStore};
    use crate::git::repository::init_repository;
    use git2::Signature;
    use tempfile::TempDir;

    fn setup_repo_with_file(content: &str) -> (TempDir, String) {
        let dir = TempDir::new().expect("temp");
        let path_str = dir.path().to_string_lossy().to_string();
        init_repository(&path_str, Some("main")).expect("init");
        std::fs::write(dir.path().join("sample.txt"), content).expect("write");

        let repo = Repository::open(dir.path()).expect("open");
        let mut idx = repo.index().expect("idx");
        idx.add_path(Path::new("sample.txt")).expect("add");
        idx.write().expect("write idx");
        let tree_id = idx.write_tree().expect("tree");
        let tree = repo.find_tree(tree_id).expect("find tree");
        let sig = Signature::now("Railhead", "dev@railhead.dev").expect("sig");
        repo.commit(Some("HEAD"), &sig, &sig, "init", &tree, &[])
            .expect("commit");
        (dir, path_str)
    }

    #[tokio::test]
    async fn line_level_staging_and_unstaging_preserve_lf_and_crlf() {
        for eol in ["\n", "\r\n"] {
            let initial = format!("line1{eol}line2{eol}line3{eol}");
            let (dir, path_str) = setup_repo_with_file(&initial);

            let modified = format!("line1{eol}line2-edit{eol}line3{eol}line4-new{eol}");
            std::fs::write(dir.path().join("sample.txt"), modified).expect("modify");

            let diff = get_working_file_diff(&path_str, "sample.txt", false, false).expect("diff");
            assert_eq!(diff.hunks.len(), 1);

            // Find line index of "+line2-edit" and "-line2" (first hunk change lines)
            let sel: Vec<usize> = diff.hunks[0]
                .lines
                .iter()
                .filter(|l| l.content.contains("line2"))
                .map(|l| l.line_index)
                .collect();
            let patch = build_patch_bytes(&diff, 0, Some(&sel), false).expect("patch");

            let store = CommandLogStore::default();
            run_git_with_stdin(
                None,
                &store,
                Some(dir.path()),
                &["apply", "--cached", "--unidiff-zero", "-"],
                Some(&patch),
                &[],
            )
            .await
            .expect("apply cached");

            let staged = get_working_file_diff(&path_str, "sample.txt", true, false).expect("staged");
            assert_eq!(staged.additions, 1);
            assert_eq!(staged.deletions, 1);

            let remaining_unstaged =
                get_working_file_diff(&path_str, "sample.txt", false, false).expect("unstaged");
            assert_eq!(remaining_unstaged.additions, 1);
            assert_eq!(remaining_unstaged.deletions, 0);

            // Now unstage the staged hunk
            let unstage_patch = build_patch_bytes(&staged, 0, None, true).expect("unstage patch");
            run_git_with_stdin(
                None,
                &store,
                Some(dir.path()),
                &["apply", "--cached", "-R", "-"],
                Some(&unstage_patch),
                &[],
            )
            .await
            .expect("unstage");

            let after_unstage =
                get_working_file_diff(&path_str, "sample.txt", true, false).expect("after");
            assert!(after_unstage.hunks.is_empty());
        }
    }

    #[test]
    fn untracked_file_diff_builds_single_added_hunk() {
        let dir = TempDir::new().expect("temp");
        let path_str = dir.path().to_string_lossy().to_string();
        init_repository(&path_str, Some("main")).expect("init");
        std::fs::write(dir.path().join("notes.md"), "alpha\nbeta\n").expect("write");

        let status = get_working_status(&path_str).expect("status");
        assert_eq!(status.unstaged.len(), 1);
        assert!(status.unstaged[0].untracked);

        let diff = get_working_file_diff(&path_str, "notes.md", false, false).expect("diff");
        assert!(diff.is_untracked);
        assert_eq!(diff.additions, 2);
        assert_eq!(diff.hunks.len(), 1);
    }

    #[test]
    fn png_image_diff_encodes_old_and_new_data_uris() {
        let dir = TempDir::new().expect("temp");
        let path_str = dir.path().to_string_lossy().to_string();
        init_repository(&path_str, Some("main")).expect("init");
        let repo = Repository::open(dir.path()).expect("open");

        let old_png: Vec<u8> = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3];
        let new_png: Vec<u8> = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 4, 5, 6, 7];

        std::fs::write(dir.path().join("logo.png"), &old_png).expect("write old");
        let mut idx = repo.index().expect("idx");
        idx.add_path(Path::new("logo.png")).expect("add");
        idx.write().expect("w");
        let tree = repo.find_tree(idx.write_tree().unwrap()).unwrap();
        let sig = Signature::now("Railhead", "dev@railhead.dev").unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "add logo", &tree, &[])
            .unwrap();

        std::fs::write(dir.path().join("logo.png"), &new_png).expect("write new");

        let img_diff = get_working_image_diff(&path_str, "logo.png", false).expect("img diff");
        assert_eq!(img_diff.mime_type, "image/png");
        assert_eq!(img_diff.old_bytes, old_png.len());
        assert_eq!(img_diff.new_bytes, new_png.len());
        assert!(img_diff
            .old_data_uri
            .as_deref()
            .unwrap()
            .starts_with("data:image/png;base64,"));
        assert!(img_diff
            .new_data_uri
            .as_deref()
            .unwrap()
            .starts_with("data:image/png;base64,"));
    }
}
