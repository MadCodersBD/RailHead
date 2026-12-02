use crate::error::AppError;
use crate::forge::auth::ForgeAuthStore;
use crate::forge::forgejo::ForgejoProvider;
use crate::forge::github::GitHubProvider;
use crate::forge::gitlab::GitLabProvider;
use crate::forge::{
    self, workflow_yaml, CommitCiStatus, CreateReleaseInput, DeviceFlowPollResult, DeviceFlowStart,
    ForgeAuthStatus, ForgeKind, ForgeProvider, LocalWorkflowFile, PackageInfo, ReleaseAsset,
    ReleaseInfo, RepoForgeInfo, WorkflowArtifact, WorkflowJob, WorkflowRun, WorkflowSummary,
    WorkflowTemplate,
};
use std::collections::HashMap;
use tauri::State;

fn resolve_provider(
    auth: &State<'_, ForgeAuthStore>,
    repo_path: &str,
) -> Result<(RepoForgeInfo, Box<dyn ForgeProvider>), AppError> {
    let info = forge::detect_repo_forge(repo_path)?.ok_or_else(|| {
        AppError::Forge("No supported Git remote found in this repository.".to_string())
    })?;

    let token = auth.current_token_for(info.kind);
    let provider: Box<dyn ForgeProvider> = match info.kind {
        ForgeKind::GitHub => Box::new(GitHubProvider::new(token)?),
        ForgeKind::GitLab => Box::new(GitLabProvider::new(&info.host, token)?),
        ForgeKind::Forgejo => Box::new(ForgejoProvider::new(&info.host, token)?),
        ForgeKind::Unknown => {
            return Err(AppError::Forge(format!(
                "Remote '{}' ({}) does not match GitHub, GitLab, or Forgejo/Gitea.",
                info.remote_name, info.host
            )));
        }
    };

    Ok((info, provider))
}

#[tauri::command]
pub async fn detect_forge_repo(repo_path: String) -> Result<Option<RepoForgeInfo>, AppError> {
    forge::detect_repo_forge(&repo_path)
}

#[tauri::command]
pub async fn forge_get_auth_status(
    auth: State<'_, ForgeAuthStore>,
) -> Result<ForgeAuthStatus, AppError> {
    auth.get_auth_status().await
}

#[tauri::command]
pub async fn forge_get_all_auth_statuses(
    auth: State<'_, ForgeAuthStore>,
) -> Result<Vec<ForgeAuthStatus>, AppError> {
    auth.get_all_auth_statuses().await
}

#[tauri::command]
pub async fn forge_save_pat(
    auth: State<'_, ForgeAuthStore>,
    token: String,
) -> Result<ForgeAuthStatus, AppError> {
    auth.save_pat(&token).await
}

#[tauri::command]
pub async fn forge_save_provider_pat(
    auth: State<'_, ForgeAuthStore>,
    provider: ForgeKind,
    host: Option<String>,
    token: String,
) -> Result<ForgeAuthStatus, AppError> {
    auth.save_provider_pat(provider, host, &token).await
}

#[tauri::command]
pub async fn forge_start_device_flow(
    auth: State<'_, ForgeAuthStore>,
    client_id: Option<String>,
) -> Result<DeviceFlowStart, AppError> {
    auth.start_device_flow(client_id).await
}

#[tauri::command]
pub async fn forge_poll_device_flow(
    auth: State<'_, ForgeAuthStore>,
    client_id: Option<String>,
    device_code: String,
) -> Result<DeviceFlowPollResult, AppError> {
    auth.poll_device_flow(client_id, &device_code).await
}

#[tauri::command]
pub async fn forge_logout(auth: State<'_, ForgeAuthStore>) -> Result<(), AppError> {
    auth.clear_token()
}

#[tauri::command]
pub async fn forge_logout_provider(
    auth: State<'_, ForgeAuthStore>,
    provider: ForgeKind,
) -> Result<(), AppError> {
    auth.logout_provider(provider)
}

#[tauri::command]
pub async fn forge_list_workflows(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
) -> Result<Vec<WorkflowSummary>, AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider.list_workflows(&info.owner, &info.repo).await
}

#[tauri::command]
pub async fn forge_list_runs(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    workflow_id: Option<u64>,
    branch: Option<String>,
) -> Result<Vec<WorkflowRun>, AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider
        .list_workflow_runs(&info.owner, &info.repo, workflow_id, branch.as_deref())
        .await
}

#[tauri::command]
pub async fn forge_list_run_jobs(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    run_id: u64,
) -> Result<Vec<WorkflowJob>, AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider.list_run_jobs(&info.owner, &info.repo, run_id).await
}

#[tauri::command]
pub async fn forge_get_job_logs(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    job_id: u64,
) -> Result<String, AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider.get_job_logs(&info.owner, &info.repo, job_id).await
}

#[tauri::command]
pub async fn forge_dispatch_workflow(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    workflow_id: String,
    git_ref: String,
    inputs: HashMap<String, String>,
) -> Result<(), AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider
        .dispatch_workflow(&info.owner, &info.repo, &workflow_id, &git_ref, inputs)
        .await
}

#[tauri::command]
pub async fn forge_rerun_workflow(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    run_id: u64,
) -> Result<(), AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider.rerun_workflow(&info.owner, &info.repo, run_id).await
}

#[tauri::command]
pub async fn forge_rerun_failed_jobs(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    run_id: u64,
) -> Result<(), AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider
        .rerun_failed_jobs(&info.owner, &info.repo, run_id)
        .await
}

#[tauri::command]
pub async fn forge_cancel_run(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    run_id: u64,
) -> Result<(), AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider.cancel_run(&info.owner, &info.repo, run_id).await
}

#[tauri::command]
pub async fn forge_list_artifacts(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    run_id: u64,
) -> Result<Vec<WorkflowArtifact>, AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider
        .list_artifacts(&info.owner, &info.repo, run_id)
        .await
}

#[tauri::command]
pub async fn forge_download_artifact(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    artifact_id: u64,
    destination_path: String,
) -> Result<String, AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider
        .download_artifact(&info.owner, &info.repo, artifact_id, &destination_path)
        .await
}

#[tauri::command]
pub async fn forge_get_commit_ci_statuses(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
) -> Result<HashMap<String, CommitCiStatus>, AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider.get_commit_ci_statuses(&info.owner, &info.repo).await
}

#[tauri::command]
pub async fn forge_list_local_workflows(
    repo_path: String,
) -> Result<Vec<LocalWorkflowFile>, AppError> {
    workflow_yaml::list_local_workflows(&repo_path)
}

#[tauri::command]
pub async fn forge_save_local_workflow(
    repo_path: String,
    file_name: String,
    content: String,
) -> Result<LocalWorkflowFile, AppError> {
    workflow_yaml::save_local_workflow(&repo_path, &file_name, &content)
}

#[tauri::command]
pub async fn forge_get_workflow_templates() -> Result<Vec<WorkflowTemplate>, AppError> {
    Ok(workflow_yaml::get_workflow_templates())
}

#[tauri::command]
pub async fn forge_list_releases(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
) -> Result<Vec<ReleaseInfo>, AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider.list_releases(&info.owner, &info.repo).await
}

#[tauri::command]
pub async fn forge_create_release(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    input: CreateReleaseInput,
) -> Result<ReleaseInfo, AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider.create_release(&info.owner, &info.repo, input).await
}

#[tauri::command]
pub async fn forge_update_release(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    release_id: u64,
    input: CreateReleaseInput,
) -> Result<ReleaseInfo, AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider
        .update_release(&info.owner, &info.repo, release_id, input)
        .await
}

#[tauri::command]
pub async fn forge_delete_release(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    release_id: u64,
) -> Result<(), AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider
        .delete_release(&info.owner, &info.repo, release_id)
        .await
}

#[tauri::command]
pub async fn forge_upload_release_asset(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    upload_url: String,
    file_path: String,
) -> Result<ReleaseAsset, AppError> {
    let (_, provider) = resolve_provider(&auth, &repo_path)?;
    provider.upload_release_asset(&upload_url, &file_path).await
}

#[tauri::command]
pub async fn forge_generate_release_notes(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
    tag_name: String,
    target_commitish: Option<String>,
    previous_tag_name: Option<String>,
) -> Result<String, AppError> {
    if let Ok((info, provider)) = resolve_provider(&auth, &repo_path) {
        if auth.current_token_for(info.kind).is_some() {
            if let Ok(notes) = provider
                .generate_release_notes(
                    &info.owner,
                    &info.repo,
                    &tag_name,
                    target_commitish.as_deref(),
                    previous_tag_name.as_deref(),
                )
                .await
            {
                return Ok(notes);
            }
        }
    }
    workflow_yaml::generate_local_changelog(
        &repo_path,
        previous_tag_name.as_deref(),
        target_commitish.as_deref(),
    )
}

#[tauri::command]
pub async fn forge_list_packages(
    auth: State<'_, ForgeAuthStore>,
    repo_path: String,
) -> Result<Vec<PackageInfo>, AppError> {
    let (info, provider) = resolve_provider(&auth, &repo_path)?;
    provider.list_packages(&info.owner, &info.repo).await
}
