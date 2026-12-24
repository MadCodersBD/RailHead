use crate::error::AppError;
use crate::git::blame::{self, FileBlameResult};
use crate::git::branches::{self, RebaseCommitItem, RebaseStep, RemoteTarget};
use crate::git::cli::{run_git_streaming, CommandLogEntry, CommandLogStore};
use crate::git::diff::{self, FileDiff, ImageDiffData, WorkingTreeStatus};
use crate::git::graph::{self, CommitDetail, GraphCommitRow, GraphQuery};
use crate::git::repository::{
    discover_repo_root, get_repo_summary, init_repository, RepoSummary,
};
use crate::watcher::RepoWatcherManager;
use std::path::Path;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn open_repo(
    app: AppHandle,
    watcher: State<'_, RepoWatcherManager>,
    path: String,
) -> Result<RepoSummary, AppError> {
    let root = discover_repo_root(&path)?;
    watcher.watch_repo(&app, &root)?;
    get_repo_summary(&path)
}

#[tauri::command]
pub async fn close_repo(
    watcher: State<'_, RepoWatcherManager>,
    path: String,
) -> Result<(), AppError> {
    watcher.unwatch_repo(Path::new(&path));
    Ok(())
}

#[tauri::command]
pub async fn get_repo_summary_cmd(path: String) -> Result<RepoSummary, AppError> {
    get_repo_summary(&path)
}

#[tauri::command]
pub async fn init_repo(
    app: AppHandle,
    watcher: State<'_, RepoWatcherManager>,
    path: String,
    initial_branch: Option<String>,
) -> Result<RepoSummary, AppError> {
    let summary = init_repository(&path, initial_branch.as_deref())?;
    let root = discover_repo_root(&summary.path)?;
    watcher.watch_repo(&app, &root)?;
    Ok(summary)
}

#[tauri::command]
pub async fn clone_repo(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    watcher: State<'_, RepoWatcherManager>,
    url: String,
    destination: String,
) -> Result<RepoSummary, AppError> {
    let trimmed_url = url.trim();
    if trimmed_url.is_empty() {
        return Err(AppError::InvalidPath("Clone URL cannot be empty".to_string()));
    }
    let trimmed_dest = destination.trim();
    if trimmed_dest.is_empty() {
        return Err(AppError::InvalidPath(
            "Destination path cannot be empty".to_string(),
        ));
    }

    run_git_streaming(
        Some(&app),
        &log_store,
        None,
        &["clone", "--progress", trimmed_url, trimmed_dest],
    )
    .await?;

    let root = discover_repo_root(trimmed_dest)?;
    watcher.watch_repo(&app, &root)?;
    get_repo_summary(trimmed_dest)
}

#[tauri::command]
pub async fn git_fetch(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
) -> Result<RepoSummary, AppError> {
    let root = discover_repo_root(&repo_path)?;
    run_git_streaming(
        Some(&app),
        &log_store,
        Some(&root),
        &["fetch", "--all", "--prune"],
    )
    .await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn git_pull(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
) -> Result<RepoSummary, AppError> {
    let root = discover_repo_root(&repo_path)?;
    run_git_streaming(Some(&app), &log_store, Some(&root), &["pull"]).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn git_push(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
) -> Result<RepoSummary, AppError> {
    let root = discover_repo_root(&repo_path)?;
    let summary = get_repo_summary(&repo_path)?;
    match summary.head_branch.filter(|_| !summary.is_detached) {
        // Plain `git push` refuses an upstream whose name differs from the branch.
        Some(branch) => {
            branches::push_branch(Some(&app), &log_store, &repo_path, &branch, None).await?
        }
        None => {
            run_git_streaming(Some(&app), &log_store, Some(&root), &["push"]).await?;
        }
    }
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn git_checkout(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    branch_name: String,
) -> Result<RepoSummary, AppError> {
    let root = discover_repo_root(&repo_path)?;
    run_git_streaming(
        Some(&app),
        &log_store,
        Some(&root),
        &["checkout", branch_name.trim()],
    )
    .await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn get_command_logs(
    log_store: State<'_, CommandLogStore>,
) -> Result<Vec<CommandLogEntry>, AppError> {
    Ok(log_store.list())
}

#[tauri::command]
pub async fn clear_command_logs(log_store: State<'_, CommandLogStore>) -> Result<(), AppError> {
    log_store.clear();
    Ok(())
}

// --- Phase 2: Commit Graph, Diffs, Staging, Branches, Tags, Stashes & Rebase ---

#[tauri::command]
pub async fn get_commit_graph(
    repo_path: String,
    query: Option<GraphQuery>,
) -> Result<Vec<GraphCommitRow>, AppError> {
    graph::get_commit_graph(&repo_path, query.unwrap_or_default())
}

#[tauri::command]
pub async fn get_commit_detail(
    repo_path: String,
    oid: String,
) -> Result<CommitDetail, AppError> {
    graph::get_commit_detail(&repo_path, &oid)
}

#[tauri::command]
pub async fn get_working_status(repo_path: String) -> Result<WorkingTreeStatus, AppError> {
    diff::get_working_status(&repo_path)
}

#[tauri::command]
pub async fn get_working_file_diff(
    repo_path: String,
    file_path: String,
    staged: bool,
    ignore_whitespace: bool,
) -> Result<FileDiff, AppError> {
    diff::get_working_file_diff(&repo_path, &file_path, staged, ignore_whitespace)
}

#[tauri::command]
pub async fn get_commit_file_diff(
    repo_path: String,
    oid: String,
    file_path: String,
    ignore_whitespace: bool,
) -> Result<FileDiff, AppError> {
    diff::get_commit_file_diff(&repo_path, &oid, &file_path, ignore_whitespace)
}

#[tauri::command]
pub async fn get_stash_diff(
    repo_path: String,
    stash_index: usize,
) -> Result<Vec<FileDiff>, AppError> {
    diff::get_stash_diff(&repo_path, stash_index)
}

#[tauri::command]
pub async fn commit_changes(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    message: String,
    amend: bool,
    sign: bool,
) -> Result<RepoSummary, AppError> {
    branches::commit_changes(Some(&app), &log_store, &repo_path, &message, amend, sign).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn get_last_commit_message(repo_path: String) -> Result<String, AppError> {
    branches::get_last_commit_message(&repo_path)
}

#[tauri::command]
pub async fn stage_files(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    paths: Vec<String>,
) -> Result<RepoSummary, AppError> {
    branches::stage_files(Some(&app), &log_store, &repo_path, &paths).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn unstage_files(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    paths: Vec<String>,
) -> Result<RepoSummary, AppError> {
    branches::unstage_files(Some(&app), &log_store, &repo_path, &paths).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn stage_all(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
) -> Result<RepoSummary, AppError> {
    branches::stage_all(Some(&app), &log_store, &repo_path).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn unstage_all(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
) -> Result<RepoSummary, AppError> {
    branches::unstage_all(Some(&app), &log_store, &repo_path).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn discard_file(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    file_path: String,
    is_untracked: bool,
) -> Result<RepoSummary, AppError> {
    branches::discard_file(Some(&app), &log_store, &repo_path, &file_path, is_untracked).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn apply_hunk_or_lines(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    file_path: String,
    hunk_index: usize,
    selected_lines: Option<Vec<usize>>,
    mode: String,
) -> Result<RepoSummary, AppError> {
    branches::apply_hunk_or_lines(
        Some(&app),
        &log_store,
        &repo_path,
        &file_path,
        hunk_index,
        selected_lines,
        &mode,
    )
    .await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn create_branch(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    name: String,
    start_point: Option<String>,
    checkout: bool,
) -> Result<RepoSummary, AppError> {
    branches::create_branch(
        Some(&app),
        &log_store,
        &repo_path,
        &name,
        start_point.as_deref(),
        checkout,
    )
    .await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn delete_branch(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    name: String,
    force: bool,
) -> Result<RepoSummary, AppError> {
    branches::delete_branch(Some(&app), &log_store, &repo_path, &name, force).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn rename_branch(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    old_name: String,
    new_name: String,
) -> Result<RepoSummary, AppError> {
    branches::rename_branch(Some(&app), &log_store, &repo_path, &old_name, &new_name).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn merge_branch(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    branch_name: String,
) -> Result<RepoSummary, AppError> {
    branches::merge_branch(Some(&app), &log_store, &repo_path, &branch_name).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn rebase_branch(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    onto_branch: String,
) -> Result<RepoSummary, AppError> {
    branches::rebase_branch(Some(&app), &log_store, &repo_path, &onto_branch).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn checkout_remote_branch(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    remote_branch: String,
) -> Result<RepoSummary, AppError> {
    branches::checkout_remote_branch(Some(&app), &log_store, &repo_path, &remote_branch).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn push_branch(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    branch_name: String,
    remote: Option<String>,
    remote_branch: Option<String>,
) -> Result<RepoSummary, AppError> {
    let target = RemoteTarget::from_parts(remote, remote_branch);
    branches::push_branch(Some(&app), &log_store, &repo_path, &branch_name, target).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn set_upstream(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    branch_name: String,
    remote: Option<String>,
    remote_branch: Option<String>,
) -> Result<RepoSummary, AppError> {
    let target = RemoteTarget::from_parts(remote, remote_branch);
    branches::set_upstream(Some(&app), &log_store, &repo_path, &branch_name, target).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn create_tag(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    name: String,
    target_oid: Option<String>,
    message: Option<String>,
) -> Result<RepoSummary, AppError> {
    branches::create_tag(
        Some(&app),
        &log_store,
        &repo_path,
        &name,
        target_oid.as_deref(),
        message.as_deref(),
    )
    .await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn delete_tag(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    name: String,
) -> Result<RepoSummary, AppError> {
    branches::delete_tag(Some(&app), &log_store, &repo_path, &name).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn create_stash(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    message: Option<String>,
    include_untracked: bool,
    staged_only: bool,
) -> Result<RepoSummary, AppError> {
    branches::create_stash(
        Some(&app),
        &log_store,
        &repo_path,
        message.as_deref(),
        include_untracked,
        staged_only,
    )
    .await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn apply_stash(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    index: usize,
) -> Result<RepoSummary, AppError> {
    branches::apply_stash(Some(&app), &log_store, &repo_path, index).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn pop_stash(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    index: usize,
) -> Result<RepoSummary, AppError> {
    branches::pop_stash(Some(&app), &log_store, &repo_path, index).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn drop_stash(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    index: usize,
) -> Result<RepoSummary, AppError> {
    branches::drop_stash(Some(&app), &log_store, &repo_path, index).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn cherry_pick(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    oid: String,
) -> Result<RepoSummary, AppError> {
    branches::cherry_pick(Some(&app), &log_store, &repo_path, &oid).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn revert_commit(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    oid: String,
) -> Result<RepoSummary, AppError> {
    branches::revert_commit(Some(&app), &log_store, &repo_path, &oid).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn reset_to_commit(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    oid: String,
    mode: String,
) -> Result<RepoSummary, AppError> {
    branches::reset_to_commit(Some(&app), &log_store, &repo_path, &oid, &mode).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn get_rebase_commits(
    repo_path: String,
    base_oid: String,
) -> Result<Vec<RebaseCommitItem>, AppError> {
    branches::get_rebase_commits(&repo_path, &base_oid)
}

#[tauri::command]
pub async fn run_interactive_rebase(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    base_oid: String,
    steps: Vec<RebaseStep>,
) -> Result<RepoSummary, AppError> {
    branches::run_interactive_rebase(Some(&app), &log_store, &repo_path, &base_oid, steps).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn get_working_image_diff(
    repo_path: String,
    file_path: String,
    staged: bool,
) -> Result<ImageDiffData, AppError> {
    diff::get_working_image_diff(&repo_path, &file_path, staged)
}

#[tauri::command]
pub async fn get_commit_image_diff(
    repo_path: String,
    oid: String,
    file_path: String,
) -> Result<ImageDiffData, AppError> {
    diff::get_commit_image_diff(&repo_path, &oid, &file_path)
}

#[tauri::command]
pub async fn get_file_blame(
    repo_path: String,
    file_path: String,
    commit_oid: Option<String>,
) -> Result<FileBlameResult, AppError> {
    blame::get_file_blame(&repo_path, &file_path, commit_oid.as_deref())
}
