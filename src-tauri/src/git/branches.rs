use crate::error::AppError;
use crate::git::cli::{run_git_streaming, run_git_with_stdin, CommandLogStore};
use crate::git::diff::{build_patch_bytes, get_working_file_diff};
use crate::git::repository::discover_repo_root;
use git2::{Oid, Repository, Sort};
use serde::{Deserialize, Serialize};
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

pub async fn push_branch(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: &str,
    branch_name: &str,
) -> Result<(), AppError> {
    let root = discover_repo_root(repo_path)?;
    let trimmed = branch_name.trim();
    if trimmed.is_empty() {
        return Err(AppError::GitCli("Branch name cannot be empty".to_string()));
    }

    let remote = {
        let repo = Repository::open(&root)?;
        let refname = format!("refs/heads/{trimmed}");
        let upstream_remote = repo
            .branch_upstream_remote(&refname)
            .ok()
            .and_then(|buf| buf.as_str().map(ToString::to_string));

        if let Some(name) = upstream_remote {
            name
        } else {
            let remotes = repo.remotes()?;
            let mut first: Option<String> = None;
            let mut has_origin = false;
            for r in remotes.iter().flatten() {
                if r == "origin" {
                    has_origin = true;
                    break;
                }
                if first.is_none() {
                    first = Some(r.to_string());
                }
            }
            if has_origin {
                "origin".to_string()
            } else if let Some(r) = first {
                r
            } else {
                return Err(AppError::GitCli(
                    "No remote configured for push".to_string(),
                ));
            }
        }
    };

    run_git_streaming(
        app,
        log_store,
        Some(&root),
        &["push", "-u", &remote, trimmed],
    )
    .await?;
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
    let original_branch = {
        let repo = Repository::open(&root)?;
        if repo.head_detached().unwrap_or(false) {
            None
        } else {
            repo.head()
                .ok()
                .and_then(|h| h.shorthand().map(ToString::to_string))
        }
    };

    run_git_streaming(
        app,
        log_store,
        Some(&root),
        &["checkout", "--detach", base_oid.trim()],
    )
    .await?;

    for step in &steps {
        let oid = step.oid.trim();
        match step.action.as_str() {
            "drop" => continue,
            "pick" => {
                run_git_streaming(app, log_store, Some(&root), &["cherry-pick", oid]).await?;
            }
            "reword" => {
                run_git_streaming(app, log_store, Some(&root), &["cherry-pick", oid]).await?;
                let new_msg = step.message.as_deref().unwrap_or("").trim();
                if !new_msg.is_empty() {
                    run_git_with_stdin(
                        app,
                        log_store,
                        Some(&root),
                        &["commit", "--amend", "-F", "-"],
                        Some(new_msg.as_bytes()),
                        &[],
                    )
                    .await?;
                }
            }
            "fixup" => {
                run_git_streaming(
                    app,
                    log_store,
                    Some(&root),
                    &["cherry-pick", "--no-commit", oid],
                )
                .await?;
                run_git_streaming(
                    app,
                    log_store,
                    Some(&root),
                    &["commit", "--amend", "--no-edit"],
                )
                .await?;
            }
            "squash" => {
                let (prev_msg, squash_msg) = {
                    let repo = Repository::open(&root)?;
                    let head_msg = repo
                        .head()?
                        .peel_to_commit()?
                        .message()
                        .unwrap_or("")
                        .trim_end()
                        .to_string();
                    let target_oid = Oid::from_str(oid)?;
                    let target_msg = repo
                        .find_commit(target_oid)?
                        .message()
                        .unwrap_or("")
                        .trim_end()
                        .to_string();
                    (head_msg, target_msg)
                };

                run_git_streaming(
                    app,
                    log_store,
                    Some(&root),
                    &["cherry-pick", "--no-commit", oid],
                )
                .await?;

                let combined = step
                    .message
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToString::to_string)
                    .unwrap_or_else(|| format!("{prev_msg}\n\n{squash_msg}"));

                run_git_with_stdin(
                    app,
                    log_store,
                    Some(&root),
                    &["commit", "--amend", "-F", "-"],
                    Some(combined.as_bytes()),
                    &[],
                )
                .await?;
            }
            _ => {
                run_git_streaming(app, log_store, Some(&root), &["cherry-pick", oid]).await?;
            }
        }
    }

    if let Some(branch) = original_branch {
        run_git_streaming(
            app,
            log_store,
            Some(&root),
            &["checkout", "-B", &branch, "HEAD"],
        )
        .await?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::repository::{get_repo_summary, init_repository};
    use std::path::Path;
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
        let no_remote_err = push_branch(None, &store, &local_str, "main")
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
