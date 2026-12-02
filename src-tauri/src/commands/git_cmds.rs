use crate::error::AppError;
use crate::git::cli::{run_git_streaming, CommandLogEntry, CommandLogStore};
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
    run_git_streaming(Some(&app), &log_store, Some(&root), &["push"]).await?;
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
