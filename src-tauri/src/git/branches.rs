use crate::error::AppError;
use crate::git::cli::{run_git_streaming, run_git_with_stdin, CommandLogStore};
use crate::git::diff::{build_patch_bytes, get_working_file_diff};
use crate::git::merge::run_rebase;
use crate::git::repository::discover_repo_root;
use git2::{BranchType, Oid, Repository, RepositoryState, Sort};
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RebaseCommitItem {
    pub oid: String,
    pub short_oid: String,
    pub summary: String,
    pub message: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RebaseStep {
    pub oid: String,
    pub action: String,
    pub message: Option<String>,
}

pub async fn commit_changes(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    message: &str,
    amend: bool,
    sign: bool,
) -> Result<(), AppError> {
    let trimmed = message.trim();
    if trimmed.is_empty() {
        return Err(AppError::GitCli("Commit message cannot be empty".to_string()));
    }
    let root = discover_repo_root(repo_path)?;
    let mut args = vec!["commit", "-F", "-"];
    if amend {
        args.push("--amend");
    }
    if sign {
        args.push("-S");
    }
    run_git_with_stdin(
        app,
        log_store,
        Some(&root),
        &args,
        Some(trimmed.as_bytes()),
        &[],
    )
    .await?;
    Ok(())
}

pub fn get_last_commit_message(repo_path: &str) -> Result<String, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;
    let head = repo.head()?;
    let commit = head.peel_to_commit()?;
    Ok(commit.message().unwrap_or("").trim_end().to_string())
}

pub async fn stage_files(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    paths: &[String],
) -> Result<(), AppError> {
    if paths.is_empty() {
        return Ok(());
    }
    let root = discover_repo_root(repo_path)?;
    let mut args = vec!["add", "--"];
    for p in paths {
        args.push(p.as_str());
    }
    run_git_streaming(app, log_store, Some(&root), &args).await?;
    Ok(())
}

pub async fn unstage_files(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    paths: &[String],
) -> Result<(), AppError> {
    if paths.is_empty() {
        return Ok(());
    }
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;
    let has_head = repo.head().is_ok();

    let mut args = if has_head {
        vec!["reset", "HEAD", "--"]
    } else {
        vec!["rm", "--cached", "--"]
    };
    for p in paths {
        args.push(p.as_str());
    }
    run_git_streaming(app, log_store, Some(&root), &args).await?;
    Ok(())
}

pub async fn stage_all(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    run_git_streaming(app, log_store, Some(&root), &["add", "-A"]).await?;
    Ok(())
}

pub async fn unstage_all(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;
    if repo.head().is_ok() {
        run_git_streaming(app, log_store, Some(&root), &["reset", "HEAD"]).await?;
    } else {
        run_git_streaming(app, log_store, Some(&root), &["rm", "-r", "--cached", "."]).await?;
    }
    Ok(())
}

pub async fn discard_file(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    file_path: &str,
    is_untracked: bool,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    if is_untracked {
        let target = root.join(file_path);
        if target.exists() {
            if target.is_dir() {
                std::fs::remove_dir_all(&target)?;
            } else {
                std::fs::remove_file(&target)?;
            }
        }
        return Ok(());
    }

    run_git_streaming(
        app,
        log_store,
        Some(&root),
        &["checkout", "--", file_path],
    )
    .await?;
    Ok(())
}

pub async fn apply_hunk_or_lines(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    file_path: &str,
    hunk_index: usize,
    selected_lines: Option<Vec<usize>>,
    mode: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let staged_diff = mode == "unstage";
    let file_diff = get_working_file_diff(repo_path, file_path, staged_diff, false)?;

    let reverse = mode == "unstage" || mode == "discard";
    let patch_bytes = build_patch_bytes(
        &file_diff,
        hunk_index,
        selected_lines.as_deref(),
        mode == "unstage",
    )?;

    let mut args = vec!["apply"];
    if mode == "stage" || mode == "unstage" {
        args.push("--cached");
    }
    if reverse {
        args.push("-R");
    }
    if selected_lines.is_some() {
        args.push("--unidiff-zero");
    }
    args.push("-");

    run_git_with_stdin(app, log_store, Some(&root), &args, Some(&patch_bytes), &[]).await?;
    Ok(())
}

pub async fn create_branch(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    name: &str,
    start_point: Option<&str>,
    checkout: bool,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::GitCli("Branch name cannot be empty".to_string()));
    }

    let mut args = if checkout {
        vec!["checkout", "-b", trimmed]
    } else {
        vec!["branch", trimmed]
    };
    if let Some(sp) = start_point.map(str::trim).filter(|s| !s.is_empty()) {
        // Git would make a branch cut from `origin/main` track it; only keep
        // that when the names match, i.e. it is a local copy of that branch.
        let repo = Repository::open(&root)?;
        if repo.find_branch(sp, BranchType::Remote).is_ok() {
            let remote = repo.branch_remote_name(&format!("refs/remotes/{sp}"))?;
            let source = remote
                .as_str()
                .and_then(|remote| sp.strip_prefix(remote)?.strip_prefix('/'));
            if source != Some(trimmed) {
                args.insert(1, "--no-track");
            }
        }
        args.push(sp);
    }
    run_git_streaming(app, log_store, Some(&root), &args).await?;
    Ok(())
}

pub async fn delete_branch(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    name: &str,
    force: bool,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let flag = if force { "-D" } else { "-d" };
    run_git_streaming(app, log_store, Some(&root), &["branch", flag, name.trim()]).await?;
    Ok(())
}

pub async fn rename_branch(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    old_name: &str,
    new_name: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    run_git_streaming(
        app,
        log_store,
        Some(&root),
        &["branch", "-m", old_name.trim(), new_name.trim()],
    )
    .await?;
    Ok(())
}

pub async fn merge_branch(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    branch_name: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    run_git_streaming(
        app,
        log_store,
        Some(&root),
        &["merge", branch_name.trim()],
    )
    .await?;
    Ok(())
}

pub async fn rebase_branch(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    onto_branch: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let trimmed = onto_branch.trim();
    if trimmed.is_empty() {
        return Err(AppError::GitCli("Target branch cannot be empty".to_string()));
    }
    run_git_streaming(app, log_store, Some(&root), &["rebase", trimmed]).await?;
    Ok(())
}

pub async fn checkout_remote_branch(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    remote_branch: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let trimmed = remote_branch.trim();
    if trimmed.is_empty() {
        return Err(AppError::GitCli("Remote branch cannot be empty".to_string()));
    }
    run_git_streaming(
        app,
        log_store,
        Some(&root),
        &["checkout", "--track", trimmed],
    )
    .await?;
    Ok(())
}

/// A branch on a configured remote, chosen by the user.
pub struct RemoteTarget {
    pub remote: String,
    pub branch: String,
}

impl RemoteTarget {
    pub fn from_parts(remote: Option<String>, branch: Option<String>) -> Option<Self> {
        Some(Self {
            remote: remote?,
            branch: branch?,
        })
    }
}

fn require_local_branch(repo: &Repository, name: &str) -> Result<(), AppError> {
    repo.find_branch(name, BranchType::Local)?;
    Ok(())
}

/// Pushes a local branch. With a target it publishes there and tracks it;
/// without one it goes where Git is configured to send it, publishing to the
/// default remote if the branch has no upstream yet.
pub async fn push_branch(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    branch_name: &str,
    target: Option<RemoteTarget>,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let trimmed = branch_name.trim();
    if trimmed.is_empty() {
        return Err(AppError::GitCli("Branch name cannot be empty".to_string()));
    }
    let local_ref = format!("refs/heads/{trimmed}");

    let args: Vec<String> = {
        let repo = Repository::open(&root)?;
        require_local_branch(&repo, trimmed)?;
        if let Some(target) = target {
            // Only a configured remote, so the value can never act as an option.
            repo.find_remote(&target.remote)?;
            vec![
                "-u".into(),
                target.remote,
                format!("{local_ref}:refs/heads/{}", target.branch.trim()),
            ]
        } else {
            let config = repo.config()?;
            let setting = |key: String| config.get_string(&key).ok();
            let push_remote = setting(format!("branch.{trimmed}.pushRemote"))
                .or_else(|| setting("remote.pushDefault".to_string()));
            let remote = setting(format!("branch.{trimmed}.remote"));
            let merge = setting(format!("branch.{trimmed}.merge"));
            match (push_remote, remote, merge) {
                // Triangular workflow: push elsewhere, keep tracking the upstream.
                (Some(push_remote), _, Some(_)) => vec![push_remote, local_ref],
                (None, Some(remote), Some(merge)) => {
                    vec![remote, format!("{local_ref}:{merge}")]
                }
                (push_remote, ..) => {
                    let remote = match push_remote {
                        Some(name) => name,
                        None => default_remote(&repo)?,
                    };
                    vec!["-u".into(), remote, local_ref]
                }
            }
        }
    };

    let mut full = vec!["push"];
    full.extend(args.iter().map(String::as_str));
    run_git_streaming(app, log_store, Some(&root), &full).await?;
    Ok(())
}

fn default_remote(repo: &Repository) -> Result<String, AppError> {
    let remotes = repo.remotes()?;
    let names: Vec<&str> = remotes.iter().flatten().collect();
    names
        .iter()
        .find(|name| **name == "origin")
        .or_else(|| names.first())
        .map(ToString::to_string)
        .ok_or_else(|| AppError::GitCli("No remote configured for push".to_string()))
}

/// Points a local branch at an existing remote branch, or stops tracking.
pub async fn set_upstream(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    branch_name: &str,
    target: Option<RemoteTarget>,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let trimmed = branch_name.trim();
    require_local_branch(&Repository::open(&root)?, trimmed)?;

    let option = match target {
        Some(t) => format!("--set-upstream-to=refs/remotes/{}/{}", t.remote, t.branch),
        None => "--unset-upstream".to_string(),
    };
    run_git_streaming(app, log_store, Some(&root), &["branch", &option, trimmed]).await?;
    Ok(())
}

pub async fn create_tag(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    name: &str,
    target_oid: Option<&str>,
    message: Option<&str>,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::GitCli("Tag name cannot be empty".to_string()));
    }

    let mut args: Vec<&str> = vec!["tag"];
    if let Some(msg) = message.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("-a");
        args.push(trimmed);
        args.push("-m");
        args.push(msg);
    } else {
        args.push(trimmed);
    }
    if let Some(target) = target_oid.map(str::trim).filter(|s| !s.is_empty()) {
        args.push(target);
    }
    run_git_streaming(app, log_store, Some(&root), &args).await?;
    Ok(())
}

pub async fn delete_tag(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    name: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    run_git_streaming(app, log_store, Some(&root), &["tag", "-d", name.trim()]).await?;
    Ok(())
}

pub async fn create_stash(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    message: Option<&str>,
    include_untracked: bool,
    staged_only: bool,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let mut args = vec!["stash", "push"];
    if include_untracked {
        args.push("-u");
    }
    if staged_only {
        args.push("-S");
    }
    if let Some(msg) = message.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("-m");
        args.push(msg);
    }
    run_git_streaming(app, log_store, Some(&root), &args).await?;
    Ok(())
}

pub async fn apply_stash(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    index: usize,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let spec = format!("stash@{{{index}}}");
    run_git_streaming(app, log_store, Some(&root), &["stash", "apply", &spec]).await?;
    Ok(())
}

pub async fn pop_stash(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    index: usize,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let spec = format!("stash@{{{index}}}");
    run_git_streaming(app, log_store, Some(&root), &["stash", "pop", &spec]).await?;
    Ok(())
}

pub async fn drop_stash(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    index: usize,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let spec = format!("stash@{{{index}}}");
    run_git_streaming(app, log_store, Some(&root), &["stash", "drop", &spec]).await?;
    Ok(())
}

pub async fn cherry_pick(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    oid: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    run_git_streaming(app, log_store, Some(&root), &["cherry-pick", oid.trim()]).await?;
    Ok(())
}

pub async fn revert_commit(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    oid: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    run_git_streaming(
        app,
        log_store,
        Some(&root),
        &["revert", "--no-edit", oid.trim()],
    )
    .await?;
    Ok(())
}

pub async fn reset_to_commit(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    oid: &str,
    mode: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let flag = match mode {
        "soft" => "--soft",
        "hard" => "--hard",
        _ => "--mixed",
    };
    run_git_streaming(app, log_store, Some(&root), &["reset", flag, oid.trim()]).await?;
    Ok(())
}

pub fn get_rebase_commits(repo_path: &str, base_oid_str: &str) -> Result<Vec<RebaseCommitItem>, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;
    let base_oid = Oid::from_str(base_oid_str.trim())?;
    let head = repo.head()?.peel_to_commit()?.id();

    let mut revwalk = repo.revwalk()?;
    revwalk.set_sorting(Sort::TOPOLOGICAL | Sort::REVERSE)?;
    revwalk.push(head)?;
    revwalk.hide(base_oid)?;

    let mut items = Vec::new();
    for oid_res in revwalk {
        let oid = oid_res?;
        let commit = repo.find_commit(oid)?;
        let full_oid = oid.to_string();
        items.push(RebaseCommitItem {
            short_oid: full_oid.chars().take(7).collect(),
            oid: full_oid,
            summary: commit.summary().unwrap_or("").to_string(),
            message: commit.message().unwrap_or("").trim_end().to_string(),
        });
    }
    Ok(items)
}

pub async fn run_interactive_rebase(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    base_oid: &str,
    steps: Vec<RebaseStep>,
) -> Result<(), AppError> {
    if steps.is_empty() {
        return Err(AppError::GitCli("No rebase steps provided".to_string()));
    }

    let first_non_drop = steps.iter().find(|s| s.action != "drop");
    if let Some(first) = first_non_drop {
        if first.action == "squash" || first.action == "fixup" {
            return Err(AppError::GitCli(
                "The first kept commit cannot be squashed or fixed up".to_string(),
            ));
        }
    }

    let root = discover_repo_root(repo_path)?;
    // Message files must outlive a paused rebase, so they live in the git dir.
    let state_dir = {
        let repo = Repository::open(&root)?;
        // Checked first: rewriting the files would corrupt a paused rebase.
        if repo.state() != RepositoryState::Clean {
            return Err(AppError::GitCli(
                "Finish or abort the operation in progress before rebasing".to_string(),
            ));
        }
        repo.path().join("railhead-rebase")
    };
    std::fs::create_dir_all(&state_dir)?;

    // Git runs the sequence editor and `exec` lines through its own POSIX shell.
    let shell_quote = |path: &Path| {
        let path = path.to_string_lossy().replace('\\', "/");
        format!("'{}'", path.replace('\'', r"'\''"))
    };

    let repo = Repository::open(&root)?;
    let mut todo = String::new();
    for (index, step) in steps.iter().enumerate() {
        // Parsing keeps anything but a commit id out of the todo script.
        let oid = Oid::from_str(step.oid.trim())?;
        // A todo line cannot replay a merge; leaving it out is how to drop one.
        if repo.find_commit(oid)?.parent_count() > 1 {
            if step.action == "drop" {
                continue;
            }
            return Err(AppError::GitCli(format!(
                "Cannot rebase merge commit {oid}; set it to drop or choose a later base"
            )));
        }
        let message = step
            .message
            .as_deref()
            .map(str::trim)
            .filter(|m| !m.is_empty());
        let (command, new_message) = match step.action.as_str() {
            "drop" => ("drop", None),
            "reword" => ("pick", message),
            // `fixup` + amend replaces the combined message with the edited one.
            "squash" if message.is_some() => ("fixup", message),
            "squash" => ("squash", None),
            "fixup" => ("fixup", None),
            _ => ("pick", None),
        };
        todo.push_str(&format!("{command} {oid}\n"));
        if let Some(text) = new_message {
            let file = state_dir.join(format!("message-{index}"));
            std::fs::write(&file, text)?;
            todo.push_str(&format!("exec git commit --amend -F {}\n", shell_quote(&file)));
        }
    }
    let todo_file = state_dir.join("todo");
    std::fs::write(&todo_file, todo)?;
    let sequence_editor = format!("cp {}", shell_quote(&todo_file));

    run_rebase(
        app,
        log_store,
        &root,
        &[
            "rebase",
            "--interactive",
            "--autostash",
            "--reschedule-failed-exec",
            base_oid.trim(),
        ],
        &[("GIT_SEQUENCE_EDITOR", &sequence_editor)],
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::merge::{abort_operation, continue_operation, resolve_conflict_file};
    use crate::git::repository::{get_repo_summary, init_repository};
    use tempfile::TempDir;

    async fn configure_git_identity(dir: &Path, store: &CommandLogStore) {
        run_git_streaming(None, store, Some(dir), &["config", "user.name", "Railhead"])
            .await
            .expect("config name");
        run_git_streaming(
            None,
            store,
            Some(dir),
            &["config", "user.email", "dev@railhead.dev"],
        )
        .await
        .expect("config email");
    }

    #[tokio::test]
    async fn daily_git_operations_and_interactive_rebase_work() {
        let dir = TempDir::new().expect("temp");
        let path_str = dir.path().to_string_lossy().to_string();
        init_repository(&path_str, Some("main")).expect("init");
        let store = CommandLogStore::default();
        configure_git_identity(dir.path(), &store).await;

        // Commit 1
        std::fs::write(dir.path().join("f.txt"), "one\n").expect("w1");
        stage_all(None, &store, &path_str).await.expect("stage 1");
        commit_changes(None, &store, &path_str, "feat: first", false, false)
            .await
            .expect("commit 1");
        let s1 = get_repo_summary(&path_str).expect("s1");
        let base_oid = s1.head_oid.clone().expect("base oid");

        // Commit 2
        std::fs::write(dir.path().join("f.txt"), "one\ntwo\n").expect("w2");
        stage_all(None, &store, &path_str).await.expect("stage 2");
        commit_changes(None, &store, &path_str, "feat: second", false, false)
            .await
            .expect("commit 2");

        // Commit 3
        std::fs::write(dir.path().join("f.txt"), "one\ntwo\nthree\n").expect("w3");
        stage_all(None, &store, &path_str).await.expect("stage 3");
        commit_changes(None, &store, &path_str, "feat: third", false, false)
            .await
            .expect("commit 3");

        let rebase_list = get_rebase_commits(&path_str, &base_oid).expect("rebase commits");
        assert_eq!(rebase_list.len(), 2);
        assert_eq!(rebase_list[0].summary, "feat: second");
        assert_eq!(rebase_list[1].summary, "feat: third");

        // Reword first of the two commits and drop the second
        run_interactive_rebase(
            None,
            &store,
            &path_str,
            &base_oid,
            vec![
                RebaseStep {
                    oid: rebase_list[0].oid.clone(),
                    action: "reword".to_string(),
                    message: Some("feat: second reworded".to_string()),
                },
                RebaseStep {
                    oid: rebase_list[1].oid.clone(),
                    action: "drop".to_string(),
                    message: None,
                },
            ],
        )
        .await
        .expect("interactive rebase");

        let last_msg = get_last_commit_message(&path_str).expect("last msg");
        assert_eq!(last_msg, "feat: second reworded");

        // Branches, tags & stashes
        create_branch(None, &store, &path_str, "feat/temp", None, false)
            .await
            .expect("branch");
        rename_branch(None, &store, &path_str, "feat/temp", "feat/renamed")
            .await
            .expect("rename");
        delete_branch(None, &store, &path_str, "feat/renamed", true)
            .await
            .expect("del branch");

        create_tag(None, &store, &path_str, "v0.2.0", None, Some("Tag msg"))
            .await
            .expect("tag");
        delete_tag(None, &store, &path_str, "v0.2.0")
            .await
            .expect("del tag");

        std::fs::write(dir.path().join("f.txt"), "stash-me\n").expect("write stash");
        create_stash(None, &store, &path_str, Some("wip"), false, false)
            .await
            .expect("stash");
        pop_stash(None, &store, &path_str, 0)
            .await
            .expect("pop stash");
        let content = std::fs::read_to_string(dir.path().join("f.txt")).expect("read");
        assert_eq!(content.trim_end(), "stash-me");
    }

    /// main: base -> "two" -> "three" (same line) -> adds g.txt
    async fn setup_rebase_repo() -> (TempDir, String, CommandLogStore, String, Vec<String>) {
        let dir = TempDir::new().expect("temp");
        let path = dir.path().to_string_lossy().to_string();
        init_repository(&path, Some("main")).expect("init");
        let store = CommandLogStore::default();
        configure_git_identity(dir.path(), &store).await;

        let mut base = String::new();
        for (file, content, message) in [
            ("f.txt", "one\n", "base"),
            ("f.txt", "two\n", "set two"),
            ("f.txt", "three\n", "set three"),
            ("g.txt", "g\n", "add g"),
        ] {
            std::fs::write(dir.path().join(file), content).expect("write");
            stage_all(None, &store, &path).await.expect("stage");
            commit_changes(None, &store, &path, message, false, false)
                .await
                .expect("commit");
            if base.is_empty() {
                base = get_repo_summary(&path).expect("summary").head_oid.expect("oid");
            }
        }
        let oids = get_rebase_commits(&path, &base)
            .expect("commits")
            .into_iter()
            .map(|c| c.oid)
            .collect();
        (dir, path, store, base, oids)
    }

    fn step(oid: &str, action: &str, message: Option<&str>) -> RebaseStep {
        RebaseStep {
            oid: oid.to_string(),
            action: action.to_string(),
            message: message.map(ToString::to_string),
        }
    }

    async fn resolve_f(store: &CommandLogStore, path: &str, content: &str) {
        resolve_conflict_file(None, store, path, "f.txt", Some(content.to_string()), false)
            .await
            .expect("resolve");
    }

    fn summaries(path: &str, base: &str) -> Vec<String> {
        get_rebase_commits(path, base)
            .expect("commits")
            .into_iter()
            .map(|c| c.summary)
            .collect()
    }

    #[tokio::test]
    async fn interactive_rebase_conflicts_can_be_continued_to_completion() {
        let (dir, path, store, base, oids) = setup_rebase_repo().await;

        // Swapping the two edits of f.txt conflicts twice; "add g" is still pending.
        run_interactive_rebase(
            None,
            &store,
            &path,
            &base,
            vec![
                step(&oids[1], "pick", None),
                step(&oids[0], "pick", None),
                step(&oids[2], "reword", Some("add g reworded")),
            ],
        )
        .await
        .expect("a conflict pauses the rebase");
        let paused = get_repo_summary(&path).expect("paused");
        assert_eq!(paused.in_progress_state.as_deref(), Some("Rebase"));
        assert_eq!(paused.conflicted_count, 1);

        resolve_f(&store, &path, "three\n").await;
        continue_operation(None, &store, &path)
            .await
            .expect("the next conflict pauses again");
        assert_eq!(get_repo_summary(&path).expect("second").conflicted_count, 1);

        resolve_f(&store, &path, "two\n").await;
        continue_operation(None, &store, &path).await.expect("finish");

        let done = get_repo_summary(&path).expect("done");
        assert!(done.in_progress_state.is_none());
        assert_eq!(done.head_branch.as_deref(), Some("main"));
        assert_eq!(summaries(&path, &base), ["set three", "set two", "add g reworded"]);
        assert!(dir.path().join("g.txt").exists());
    }

    #[tokio::test]
    async fn interactive_rebase_conflict_abort_restores_branch() {
        let (_dir, path, store, base, oids) = setup_rebase_repo().await;
        let before = get_repo_summary(&path).expect("before").head_oid;

        run_interactive_rebase(
            None,
            &store,
            &path,
            &base,
            vec![step(&oids[0], "drop", None), step(&oids[1], "pick", None)],
        )
        .await
        .expect("a conflict pauses the rebase");
        abort_operation(None, &store, &path).await.expect("abort");

        let after = get_repo_summary(&path).expect("after");
        assert_eq!(after.head_branch.as_deref(), Some("main"));
        assert_eq!(after.head_oid, before);
    }

    #[tokio::test]
    async fn interactive_rebase_squash_and_fixup_keep_messages() {
        let (_dir, path, store, base, oids) = setup_rebase_repo().await;

        run_interactive_rebase(
            None,
            &store,
            &path,
            &base,
            vec![
                step(&oids[0], "pick", None),
                step(&oids[1], "squash", Some("combined")),
                step(&oids[2], "fixup", None),
            ],
        )
        .await
        .expect("rebase");

        assert_eq!(summaries(&path, &base), ["combined"]);
    }

    #[tokio::test]
    async fn interactive_rebase_refuses_merge_commits_before_starting() {
        let (dir, path, store, base, _) = setup_rebase_repo().await;
        create_branch(None, &store, &path, "side", Some(&base), true)
            .await
            .expect("side");
        std::fs::write(dir.path().join("s.txt"), "s\n").expect("write");
        stage_all(None, &store, &path).await.expect("stage");
        commit_changes(None, &store, &path, "side work", false, false)
            .await
            .expect("commit");
        run_git_streaming(None, &store, Some(dir.path()), &["merge", "--no-ff", "main"])
            .await
            .expect("merge");
        let steps = get_rebase_commits(&path, &base)
            .expect("commits")
            .iter()
            .map(|c| step(&c.oid, "pick", None))
            .collect();

        let error = run_interactive_rebase(None, &store, &path, &base, steps)
            .await
            .expect_err("merge commits are refused");

        assert!(error.to_string().contains("merge commit"));
        assert!(get_repo_summary(&path).expect("summary").in_progress_state.is_none());
    }

    #[tokio::test]
    async fn publish_retarget_and_push_follow_the_chosen_upstream() {
        let remote_dir = TempDir::new().expect("remote");
        let (dir, path, store, _, _) = setup_rebase_repo().await;
        let remote_path = remote_dir.path().to_string_lossy().to_string();
        for args in [
            vec!["init", "--bare", remote_path.as_str()],
            vec!["remote", "add", "origin", remote_path.as_str()],
        ] {
            run_git_streaming(None, &store, Some(dir.path()), &args)
                .await
                .expect("set up remote");
        }
        let remote = Repository::open_bare(remote_dir.path()).expect("bare");
        let remote_tip = |name: &str| {
            remote
                .find_reference(&format!("refs/heads/{name}"))
                .ok()
                .and_then(|r| r.target())
                .map(|id| id.to_string())
        };
        let upstream_of = |name: &str| {
            get_repo_summary(&path)
                .expect("summary")
                .local_branches
                .into_iter()
                .find(|b| b.name == name)
                .expect("branch")
                .upstream
        };
        let target = |branch: &str| RemoteTarget::from_parts(Some("origin".into()), Some(branch.into()));

        // Publish under a different name, then a plain push must follow it.
        push_branch(None, &store, &path, "main", target("trunk")).await.expect("publish");
        assert_eq!(upstream_of("main").as_deref(), Some("origin/trunk"));
        std::fs::write(dir.path().join("h.txt"), "h\n").expect("write");
        stage_all(None, &store, &path).await.expect("stage");
        commit_changes(None, &store, &path, "more", false, false).await.expect("commit");
        push_branch(None, &store, &path, "main", None).await.expect("push");
        assert_eq!(remote_tip("trunk"), get_repo_summary(&path).expect("s").head_oid);
        assert_eq!(remote_tip("main"), None);

        set_upstream(None, &store, &path, "main", None).await.expect("unset");
        assert_eq!(upstream_of("main"), None);
        set_upstream(None, &store, &path, "main", target("trunk")).await.expect("set");
        assert_eq!(upstream_of("main").as_deref(), Some("origin/trunk"));

        // A new name from a remote branch must not silently track it.
        create_branch(None, &store, &path, "feature", Some("origin/trunk"), false)
            .await
            .expect("create");
        assert_eq!(upstream_of("feature"), None);
        create_branch(None, &store, &path, "trunk", Some("origin/trunk"), false)
            .await
            .expect("create same name");
        assert_eq!(upstream_of("trunk").as_deref(), Some("origin/trunk"));

        let unknown = RemoteTarget::from_parts(Some("--mirror".into()), Some("x".into()));
        assert!(push_branch(None, &store, &path, "main", unknown).await.is_err());
    }

    #[tokio::test]
    async fn branch_rebase_push_and_remote_checkout_work() {
        let local_dir = TempDir::new().expect("local temp");
        let store = CommandLogStore::default();

        let local_str = local_dir.path().to_string_lossy().to_string();
        init_repository(&local_str, Some("main")).expect("init local");
        configure_git_identity(local_dir.path(), &store).await;

        std::fs::write(local_dir.path().join("a.txt"), "base\n").expect("write base");
        stage_all(None, &store, &local_str).await.expect("stage base");
        commit_changes(None, &store, &local_str, "init", false, false)
            .await
            .expect("commit base");

        // push_branch should fail cleanly when no remote is configured
        let no_remote_err = push_branch(None, &store, &local_str, "main", None)
            .await
            .unwrap_err();
        assert!(no_remote_err
            .to_string()
            .contains("No remote configured for push"));

        create_branch(None, &store, &local_str, "feat/topic", None, true)
            .await
            .expect("create feat/topic");
        std::fs::write(local_dir.path().join("topic.txt"), "topic\n").expect("write topic");
        stage_all(None, &store, &local_str).await.expect("stage topic");
        commit_changes(None, &store, &local_str, "feat: topic", false, false)
            .await
            .expect("commit topic");

        // Advance main, then rebase feat/topic onto main
        run_git_streaming(None, &store, Some(local_dir.path()), &["checkout", "main"])
            .await
            .expect("checkout main");
        std::fs::write(local_dir.path().join("main.txt"), "main\n").expect("write main");
        stage_all(None, &store, &local_str).await.expect("stage main");
        commit_changes(None, &store, &local_str, "chore: main update", false, false)
            .await
            .expect("commit main");

        run_git_streaming(
            None,
            &store,
            Some(local_dir.path()),
            &["checkout", "feat/topic"],
        )
        .await
        .expect("checkout feat/topic");
        rebase_branch(None, &store, &local_str, "main")
            .await
            .expect("rebase onto main");
        assert!(local_dir.path().join("main.txt").exists());
        assert!(local_dir.path().join("topic.txt").exists());

        // Simulate a fetched remote-tracking ref and checkout_remote_branch
        {
            let repo = Repository::open(local_dir.path()).expect("open repo");
            repo.remote("origin", "https://example.com/org/repo.git")
                .expect("add remote");
            let head_oid = repo.head().expect("head").target().expect("head oid");
            repo.reference(
                "refs/remotes/origin/remote-feat",
                head_oid,
                true,
                "simulate fetch",
            )
            .expect("create remote ref");
        }

        checkout_remote_branch(None, &store, &local_str, "origin/remote-feat")
            .await
            .expect("checkout remote branch");
        let summary = get_repo_summary(&local_str).expect("summary");
        assert_eq!(summary.head_branch.as_deref(), Some("remote-feat"));
        let active_branch = summary
            .local_branches
            .iter()
            .find(|b| b.name == "remote-feat")
            .expect("remote-feat local branch");
        assert_eq!(active_branch.upstream.as_deref(), Some("origin/remote-feat"));
    }
}
