use crate::error::AppError;
use crate::git::cli::CommandLogStore;
use crate::git::merge::{self, ConflictFileContent, ConflictState};
use crate::git::repository::{get_repo_summary, RepoSummary};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn get_conflict_state(repo_path: String) -> Result<ConflictState, AppError> {
    merge::get_conflict_state(&repo_path)
}

#[tauri::command]
pub async fn get_conflict_file(
    repo_path: String,
    file_path: String,
) -> Result<ConflictFileContent, AppError> {
    merge::get_conflict_file(&repo_path, &file_path)
}

#[tauri::command]
pub async fn resolve_conflict_file(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    file_path: String,
    resolved_content: Option<String>,
    delete_file: bool,
) -> Result<RepoSummary, AppError> {
    merge::resolve_conflict_file(
        Some(&app),
        &log_store,
        &repo_path,
        &file_path,
        resolved_content,
        delete_file,
    )
    .await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn use_conflict_side(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
    file_path: String,
    side: String,
) -> Result<RepoSummary, AppError> {
    merge::use_conflict_side(Some(&app), &log_store, &repo_path, &file_path, &side).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn continue_operation(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
) -> Result<RepoSummary, AppError> {
    merge::continue_operation(Some(&app), &log_store, &repo_path).await?;
    get_repo_summary(&repo_path)
}

#[tauri::command]
pub async fn abort_operation(
    app: AppHandle,
    log_store: State<'_, CommandLogStore>,
    repo_path: String,
) -> Result<RepoSummary, AppError> {
    merge::abort_operation(Some(&app), &log_store, &repo_path).await?;
    get_repo_summary(&repo_path)
}
