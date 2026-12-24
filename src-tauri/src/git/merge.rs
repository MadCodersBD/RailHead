use crate::error::AppError;
use crate::git::cli::{run_git_streaming, run_git_with_stdin, CommandLogStore};
use crate::git::repository::discover_repo_root;
use git2::{IndexEntry, Repository, RepositoryState, Status, StatusOptions};
use serde::Serialize;
use std::path::Path;
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictedFileSummary {
    pub path: String,
    pub conflict_count: usize,
    pub has_base: bool,
    pub has_ours: bool,
    pub has_theirs: bool,
    pub is_binary: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictState {
    pub in_progress: Option<String>,
    pub ours_label: String,
    pub theirs_label: String,
    pub conflicted_files: Vec<ConflictedFileSummary>,
    pub resolved_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictBlock {
    pub index: usize,
    pub start_line: usize,
    pub end_line: usize,
    pub ours_text: String,
    pub base_text: Option<String>,
    pub theirs_text: String,
    pub ours_label: String,
    pub theirs_label: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictFileContent {
    pub path: String,
    pub is_binary: bool,
    pub has_base: bool,
    pub has_ours: bool,
    pub has_theirs: bool,
    pub base_content: Option<String>,
    pub ours_content: Option<String>,
    pub theirs_content: Option<String>,
    pub working_content: String,
    pub ours_label: String,
    pub theirs_label: String,
    pub blocks: Vec<ConflictBlock>,
}

pub fn get_conflict_state(repo_path: &str) -> Result<ConflictState, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;

    let in_progress = map_repo_state(repo.state());
    let (ours_label, theirs_label) = detect_side_labels(&repo);

    let index = repo.index()?;
    let mut conflicted_files = Vec::new();

    for entry_res in index.conflicts()? {
        let conflict = entry_res?;
        let path = conflict_entry_path(&conflict.our, &conflict.their, &conflict.ancestor);
        if path.is_empty() {
            continue;
        }

        let base_bytes = read_stage_bytes(&repo, conflict.ancestor.as_ref());
        let ours_bytes = read_stage_bytes(&repo, conflict.our.as_ref());
        let theirs_bytes = read_stage_bytes(&repo, conflict.their.as_ref());

        let disk_path = root.join(&path);
        let disk_bytes = std::fs::read(&disk_path).ok();

        let is_binary = [&base_bytes, &ours_bytes, &theirs_bytes, &disk_bytes]
            .iter()
            .filter_map(|opt| opt.as_deref())
            .any(bytes_look_binary);

        let conflict_count = if is_binary {
            1
        } else if let Some(ref bytes) = disk_bytes {
            let text = String::from_utf8_lossy(bytes);
            parse_conflict_blocks(&text).len().max(1)
        } else {
            1
        };

        conflicted_files.push(ConflictedFileSummary {
            path,
            conflict_count,
            has_base: conflict.ancestor.is_some(),
            has_ours: conflict.our.is_some(),
            has_theirs: conflict.their.is_some(),
            is_binary,
        });
    }

    conflicted_files.sort_by(|a, b| a.path.cmp(&b.path));

    let mut resolved_files = Vec::new();
    if in_progress.is_some() || !conflicted_files.is_empty() {
        let mut opts = StatusOptions::new();
        opts.include_untracked(false).exclude_submodules(true);
        let statuses = repo.statuses(Some(&mut opts))?;
        let staged_mask = Status::INDEX_NEW
            | Status::INDEX_MODIFIED
            | Status::INDEX_DELETED
            | Status::INDEX_RENAMED
            | Status::INDEX_TYPECHANGE;
        for entry in statuses.iter() {
            let s = entry.status();
            if !s.intersects(Status::CONFLICTED) && s.intersects(staged_mask) {
                if let Some(p) = entry.path() {
                    resolved_files.push(p.replace('\\', "/"));
                }
            }
        }
        resolved_files.sort();
    }

    Ok(ConflictState {
        in_progress,
        ours_label,
        theirs_label,
        conflicted_files,
        resolved_files,
    })
}

pub fn get_conflict_file(repo_path: &str, file_path: &str) -> Result<ConflictFileContent, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;
    let norm_target = file_path.replace('\\', "/");
    let (ours_label, theirs_label) = detect_side_labels(&repo);

    let index = repo.index()?;
    let mut matched = None;
    for entry_res in index.conflicts()? {
        let conflict = entry_res?;
        let p = conflict_entry_path(&conflict.our, &conflict.their, &conflict.ancestor);
        if p == norm_target {
            matched = Some(conflict);
            break;
        }
    }

    let conflict = matched.ok_or_else(|| {
        AppError::InvalidPath(format!("File is not currently conflicted: {norm_target}"))
    })?;

    let base_bytes = read_stage_bytes(&repo, conflict.ancestor.as_ref());
    let ours_bytes = read_stage_bytes(&repo, conflict.our.as_ref());
    let theirs_bytes = read_stage_bytes(&repo, conflict.their.as_ref());

    let disk_path = root.join(&norm_target);
    let disk_bytes = std::fs::read(&disk_path).ok();

    let is_binary = [&base_bytes, &ours_bytes, &theirs_bytes, &disk_bytes]
        .iter()
        .filter_map(|opt| opt.as_deref())
        .any(bytes_look_binary);

    let base_content = if is_binary {
        None
    } else {
        base_bytes.map(|b| String::from_utf8_lossy(&b).to_string())
    };
    let ours_content = if is_binary {
        None
    } else {
        ours_bytes.map(|b| String::from_utf8_lossy(&b).to_string())
    };
    let theirs_content = if is_binary {
        None
    } else {
        theirs_bytes.map(|b| String::from_utf8_lossy(&b).to_string())
    };
    let working_content = if is_binary {
        String::new()
    } else {
        disk_bytes
            .map(|b| String::from_utf8_lossy(&b).to_string())
            .unwrap_or_default()
    };

    let blocks = if is_binary {
        Vec::new()
    } else {
        parse_conflict_blocks(&working_content)
    };

    Ok(ConflictFileContent {
        path: norm_target,
        is_binary,
        has_base: conflict.ancestor.is_some(),
        has_ours: conflict.our.is_some(),
        has_theirs: conflict.their.is_some(),
        base_content,
        ours_content,
        theirs_content,
        working_content,
        ours_label,
        theirs_label,
        blocks,
    })
}

pub async fn resolve_conflict_file(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    file_path: &str,
    resolved_content: Option<String>,
    delete_file: bool,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let norm_path = file_path.replace('\\', "/");

    if delete_file {
        run_git_streaming(app, log_store, Some(&root), &["rm", "--", &norm_path]).await?;
        return Ok(());
    }

    let content = resolved_content.ok_or_else(|| {
        AppError::InvalidPath("Resolved content is required when not deleting file".to_string())
    })?;

    let target = root.join(&norm_path);
    if let Some(parent) = target.parent() {
        if !parent.exists() {
            std::fs::create_dir_all(parent)?;
        }
    }
    std::fs::write(&target, content.as_bytes())?;

    run_git_streaming(app, log_store, Some(&root), &["add", "--", &norm_path]).await?;
    Ok(())
}

pub async fn use_conflict_side(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    file_path: &str,
    side: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let norm_path = file_path.replace('\\', "/");
    let flag = match side {
        "ours" => "--ours",
        "theirs" => "--theirs",
        _ => {
            return Err(AppError::InvalidPath(format!(
                "Invalid conflict side: {side}"
            )))
        }
    };

    run_git_streaming(
        app,
        log_store,
        Some(&root),
        &["checkout", flag, "--", &norm_path],
    )
    .await?;
    run_git_streaming(app, log_store, Some(&root), &["add", "--", &norm_path]).await?;
    Ok(())
}

/// Runs a `git rebase` command. Stopping on a conflict is a normal pause, not a
/// failure: the user resolves it and uses Continue or Abort.
pub(crate) async fn run_rebase(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    root: &Path,
    args: &[&str],
    extra_env: &[(&str, &str)],
) -> Result<(), AppError> {
    let mut env = vec![("GIT_EDITOR", "true")];
    env.extend_from_slice(extra_env);

    let Err(error) = run_git_with_stdin(app, log_store, Some(root), args, None, &env).await else {
        return Ok(());
    };

    let repo = Repository::open(root)?;
    let rebasing = matches!(
        repo.state(),
        RepositoryState::Rebase
            | RepositoryState::RebaseInteractive
            | RepositoryState::RebaseMerge
    );
    if rebasing && repo.index()?.has_conflicts() {
        Ok(())
    } else {
        Err(error)
    }
}

pub async fn continue_operation(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let state = {
        let repo = Repository::open(&root)?;
        repo.state()
    };

    match state {
        RepositoryState::Merge
        | RepositoryState::CherryPick
        | RepositoryState::CherryPickSequence
        | RepositoryState::Revert
        | RepositoryState::RevertSequence => {
            run_git_streaming(app, log_store, Some(&root), &["commit", "--no-edit"]).await?;
        }
        RepositoryState::Rebase
        | RepositoryState::RebaseInteractive
        | RepositoryState::RebaseMerge => {
            run_rebase(app, log_store, &root, &["rebase", "--continue"], &[]).await?;
        }
        RepositoryState::Clean => {
            return Err(AppError::GitCli(
                "No merge, rebase, cherry-pick, or revert is currently in progress".to_string(),
            ));
        }
        other => {
            return Err(AppError::GitCli(format!(
                "Cannot continue operation in state: {other:?}"
            )));
        }
    }

    Ok(())
}

pub async fn abort_operation(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let state = {
        let repo = Repository::open(&root)?;
        repo.state()
    };

    let args: &[&str] = match state {
        RepositoryState::Merge => &["merge", "--abort"],
        RepositoryState::Rebase
        | RepositoryState::RebaseInteractive
        | RepositoryState::RebaseMerge => &["rebase", "--abort"],
        RepositoryState::CherryPick | RepositoryState::CherryPickSequence => {
            &["cherry-pick", "--abort"]
        }
        RepositoryState::Revert | RepositoryState::RevertSequence => &["revert", "--abort"],
        RepositoryState::Clean => {
            return Err(AppError::GitCli(
                "No merge, rebase, cherry-pick, or revert is currently in progress".to_string(),
            ));
        }
        other => {
            return Err(AppError::GitCli(format!(
                "Cannot abort operation in state: {other:?}"
            )));
        }
    };

    run_git_streaming(app, log_store, Some(&root), args).await?;
    Ok(())
}

pub fn parse_conflict_blocks(text: &str) -> Vec<ConflictBlock> {
    let mut blocks = Vec::new();
    let lines: Vec<&str> = text.lines().collect();
    let mut i = 0usize;

    while i < lines.len() {
        let line = lines[i];
        if let Some(ours_rest) = line.strip_prefix("<<<<<<<") {
            let start_line = i + 1;
            let ours_label = ours_rest.trim().to_string();
            let mut ours_lines: Vec<&str> = Vec::new();
            let mut base_lines: Option<Vec<&str>> = None;
            let mut theirs_lines: Vec<&str> = Vec::new();
            let mut theirs_label = String::new();

            enum Section {
                Ours,
                Base,
                Theirs,
            }
            let mut section = Section::Ours;
            let mut j = i + 1;
            let mut closed = false;

            while j < lines.len() {
                let cur = lines[j];
                if cur.starts_with("|||||||") && matches!(section, Section::Ours) {
                    section = Section::Base;
                    base_lines = Some(Vec::new());
                } else if cur.starts_with("=======")
                    && matches!(section, Section::Ours | Section::Base)
                {
                    section = Section::Theirs;
                } else if let Some(theirs_rest) = cur.strip_prefix(">>>>>>>") {
                    theirs_label = theirs_rest.trim().to_string();
                    closed = true;
                    break;
                } else {
                    match section {
                        Section::Ours => ours_lines.push(cur),
                        Section::Base => {
                            if let Some(ref mut bl) = base_lines {
                                bl.push(cur);
                            }
                        }
                        Section::Theirs => theirs_lines.push(cur),
                    }
                }
                j += 1;
            }

            if closed {
                blocks.push(ConflictBlock {
                    index: blocks.len(),
                    start_line,
                    end_line: j + 1,
                    ours_text: ours_lines.join("\n"),
                    base_text: base_lines.map(|b| b.join("\n")),
                    theirs_text: theirs_lines.join("\n"),
                    ours_label,
                    theirs_label,
                });
                i = j + 1;
                continue;
            }
        }
        i += 1;
    }

    blocks
}

fn map_repo_state(state: RepositoryState) -> Option<String> {
    match state {
        RepositoryState::Clean => None,
        RepositoryState::Merge => Some("Merge".to_string()),
        RepositoryState::Revert | RepositoryState::RevertSequence => Some("Revert".to_string()),
        RepositoryState::CherryPick | RepositoryState::CherryPickSequence => {
            Some("CherryPick".to_string())
        }
        RepositoryState::Bisect => Some("Bisect".to_string()),
        RepositoryState::Rebase
        | RepositoryState::RebaseInteractive
        | RepositoryState::RebaseMerge => Some("Rebase".to_string()),
        RepositoryState::ApplyMailbox | RepositoryState::ApplyMailboxOrRebase => {
            Some("ApplyMailbox".to_string())
        }
    }
}

fn detect_side_labels(repo: &Repository) -> (String, String) {
    let ours = repo
        .head()
        .ok()
        .and_then(|h| {
            if repo.head_detached().unwrap_or(false) {
                h.target().map(|id| id.to_string().chars().take(7).collect())
            } else {
                h.shorthand().map(ToString::to_string)
            }
        })
        .unwrap_or_else(|| "HEAD".to_string());

    let git_dir = repo.path();
    let theirs = read_theirs_from_merge_msg(git_dir)
        .or_else(|| read_short_oid_file(&git_dir.join("MERGE_HEAD")))
        .or_else(|| read_short_oid_file(&git_dir.join("CHERRY_PICK_HEAD")))
        .or_else(|| read_short_oid_file(&git_dir.join("REBASE_HEAD")))
        .or_else(|| read_short_oid_file(&git_dir.join("REVERT_HEAD")))
        .unwrap_or_else(|| "incoming".to_string());

    (ours, theirs)
}

fn read_theirs_from_merge_msg(git_dir: &Path) -> Option<String> {
    let raw = std::fs::read_to_string(git_dir.join("MERGE_MSG")).ok()?;
    let first = raw.lines().next()?.trim();
    // Typical formats: "Merge branch 'feature'" or "Merge remote-tracking branch 'origin/main'"
    if let Some(start) = first.find('\'') {
        if let Some(end) = first[start + 1..].find('\'') {
            return Some(first[start + 1..start + 1 + end].to_string());
        }
    }
    None
}

fn read_short_oid_file(path: &Path) -> Option<String> {
    let text = std::fs::read_to_string(path).ok()?;
    let first = text.lines().next()?.trim();
    if first.len() >= 7 {
        Some(first.chars().take(7).collect())
    } else if !first.is_empty() {
        Some(first.to_string())
    } else {
        None
    }
}

fn conflict_entry_path(
    our: &Option<IndexEntry>,
    their: &Option<IndexEntry>,
    ancestor: &Option<IndexEntry>,
) -> String {
    our.as_ref()
        .or(their.as_ref())
        .or(ancestor.as_ref())
        .map(|e| String::from_utf8_lossy(&e.path).replace('\\', "/"))
        .unwrap_or_default()
}

fn read_stage_bytes(repo: &Repository, entry: Option<&IndexEntry>) -> Option<Vec<u8>> {
    let entry = entry?;
    let blob = repo.find_blob(entry.id).ok()?;
    Some(blob.content().to_vec())
}

fn bytes_look_binary(bytes: &[u8]) -> bool {
    bytes.iter().take(8192).any(|&b| b == 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::branches::{commit_changes, create_branch, merge_branch, stage_all};
    use crate::git::repository::{get_repo_summary, init_repository};
    use tempfile::TempDir;

    async fn setup_conflicted_repo() -> (TempDir, String, CommandLogStore) {
        let dir = TempDir::new().expect("temp");
        let path_str = dir.path().to_string_lossy().to_string();
        init_repository(&path_str, Some("main")).expect("init");
        let store = CommandLogStore::default();

        run_git_streaming(None, &store, Some(dir.path()), &["config", "user.name", "Railhead"])
            .await
            .expect("user.name");
        run_git_streaming(
            None,
            &store,
            Some(dir.path()),
            &["config", "user.email", "dev@railhead.dev"],
        )
        .await
        .expect("user.email");

        // Common ancestor commit with two distant sections
        let base = "alpha\nline1\nline2\nline3\nline4\nline5\nline6\nline7\nomega\n";
        std::fs::write(dir.path().join("conflict.txt"), base).expect("write base");
        stage_all(None, &store, &path_str).await.expect("stage");
        commit_changes(None, &store, &path_str, "base commit", false, false)
            .await
            .expect("base commit");

        // Create feature branch with edits on both top and bottom
        create_branch(None, &store, &path_str, "feature", None, true)
            .await
            .expect("branch feature");
        let theirs = "alpha-theirs\nline1\nline2\nline3\nline4\nline5\nline6\nline7\nomega-theirs\n";
        std::fs::write(dir.path().join("conflict.txt"), theirs).expect("write theirs");
        stage_all(None, &store, &path_str).await.expect("stage theirs");
        commit_changes(None, &store, &path_str, "feature changes", false, false)
            .await
            .expect("theirs commit");

        // Switch back to main and make conflicting edits
        run_git_streaming(None, &store, Some(dir.path()), &["checkout", "main"])
            .await
            .expect("checkout main");
        let ours = "alpha-ours\nline1\nline2\nline3\nline4\nline5\nline6\nline7\nomega-ours\n";
        std::fs::write(dir.path().join("conflict.txt"), ours).expect("write ours");
        stage_all(None, &store, &path_str).await.expect("stage ours");
        commit_changes(None, &store, &path_str, "main changes", false, false)
            .await
            .expect("ours commit");

        // Trigger merge conflict
        let merge_res = merge_branch(None, &store, &path_str, "feature").await;
        assert!(merge_res.is_err());

        (dir, path_str, store)
    }

    #[tokio::test]
    async fn merge_conflict_extracts_three_way_stages_resolves_and_continues() {
        let (_dir, path_str, store) = setup_conflicted_repo().await;

        let state = get_conflict_state(&path_str).expect("conflict state");
        assert_eq!(state.in_progress.as_deref(), Some("Merge"));
        assert_eq!(state.ours_label, "main");
        assert_eq!(state.theirs_label, "feature");
        assert_eq!(state.conflicted_files.len(), 1);
        assert_eq!(state.conflicted_files[0].path, "conflict.txt");
        assert_eq!(state.conflicted_files[0].conflict_count, 2);

        let file = get_conflict_file(&path_str, "conflict.txt").expect("conflict file");
        assert!(file.has_base && file.has_ours && file.has_theirs);
        assert!(file.base_content.as_deref().unwrap().contains("alpha"));
        assert!(file.ours_content.as_deref().unwrap().contains("alpha-ours"));
        assert!(file.theirs_content.as_deref().unwrap().contains("alpha-theirs"));
        assert_eq!(file.blocks.len(), 2);

        // Resolve both conflicts cleanly and mark resolved
        let resolved = "alpha-ours\nline1\nline2\nline3\nline4\nline5\nline6\nline7\nomega-theirs\n";
        resolve_conflict_file(
            None,
            &store,
            &path_str,
            "conflict.txt",
            Some(resolved.to_string()),
            false,
        )
        .await
        .expect("resolve");

        let after_resolve = get_conflict_state(&path_str).expect("state after resolve");
        assert!(after_resolve.conflicted_files.is_empty());
        assert_eq!(after_resolve.resolved_files, vec!["conflict.txt".to_string()]);

        continue_operation(None, &store, &path_str)
            .await
            .expect("continue merge");

        let summary = get_repo_summary(&path_str).expect("summary");
        assert!(summary.in_progress_state.is_none());
        assert_eq!(summary.conflicted_count, 0);
        assert_eq!(summary.changed_count, 0);
    }

    #[tokio::test]
    async fn merge_conflict_abort_restores_clean_head() {
        let (_dir, path_str, store) = setup_conflicted_repo().await;
        abort_operation(None, &store, &path_str)
            .await
            .expect("abort");

        let summary = get_repo_summary(&path_str).expect("summary");
        assert!(summary.in_progress_state.is_none());
        assert_eq!(summary.conflicted_count, 0);
        assert_eq!(summary.changed_count, 0);
    }

    #[test]
    fn parse_conflict_blocks_handles_standard_and_diff3() {
        let diff3 = "\
before
<<<<<<< HEAD
ours line
||||||| base-sha
base line
=======
theirs line
>>>>>>> feature
after
";
        let blocks = parse_conflict_blocks(diff3);
        assert_eq!(blocks.len(), 1);
        assert_eq!(blocks[0].ours_text, "ours line");
        assert_eq!(blocks[0].base_text.as_deref(), Some("base line"));
        assert_eq!(blocks[0].theirs_text, "theirs line");
        assert_eq!(blocks[0].ours_label, "HEAD");
        assert_eq!(blocks[0].theirs_label, "feature");
    }
}
