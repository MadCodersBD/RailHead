use crate::error::AppError;
use crate::forge::{
    CommitCiStatus, CreateReleaseInput, ForgeProvider, PackageInfo, PackageVersionInfo,
    ReleaseAsset, ReleaseInfo, WorkflowArtifact, WorkflowJob, WorkflowRun, WorkflowStep,
    WorkflowSummary,
};
use async_trait::async_trait;
use reqwest::{Client, Method, Response, StatusCode};
use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;
use std::path::Path;

const DEFAULT_API_BASE: &str = "https://api.github.com";
const USER_AGENT: &str = concat!("Railhead/", env!("CARGO_PKG_VERSION"));
const API_VERSION: &str = "2022-11-28";

pub struct GitHubProvider {
    client: Client,
    api_base: String,
    token: Option<String>,
}

impl GitHubProvider {
    pub fn new(token: Option<String>) -> Result<Self, AppError> {
        Self::with_base_url(DEFAULT_API_BASE, token)
    }

    pub fn with_base_url(api_base: &str, token: Option<String>) -> Result<Self, AppError> {
        let mut builder = Client::builder().user_agent(USER_AGENT);
        if api_base.starts_with("http://127.0.0.1") || api_base.starts_with("http://localhost") {
            builder = builder.no_proxy();
        }
        let client = builder
            .build()
            .map_err(|e| AppError::Forge(format!("Failed to build HTTP client: {e}")))?;
        Ok(Self {
            client,
            api_base: api_base.trim_end_matches('/').to_string(),
            token: token.filter(|t| !t.trim().is_empty()),
        })
    }

    fn request(&self, method: Method, path: &str) -> reqwest::RequestBuilder {
        let url = if path.starts_with("http://") || path.starts_with("https://") {
            path.to_string()
        } else {
            format!("{}{}", self.api_base, path)
        };
        let mut builder = self
            .client
            .request(method, url)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", API_VERSION);
        if let Some(tok) = &self.token {
            builder = builder.bearer_auth(tok);
        }
        builder
    }

    async fn send_json<T: for<'de> Deserialize<'de>>(
        &self,
        builder: reqwest::RequestBuilder,
    ) -> Result<T, AppError> {
        let resp = builder
            .send()
            .await
            .map_err(|e| AppError::Forge(format!("GitHub request failed: {e}")))?;
        let resp = check_response(resp).await?;
        resp.json::<T>()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to parse GitHub JSON response: {e}")))
    }

    async fn send_empty(&self, builder: reqwest::RequestBuilder) -> Result<(), AppError> {
        let resp = builder
            .send()
            .await
            .map_err(|e| AppError::Forge(format!("GitHub request failed: {e}")))?;
        let _ = check_response(resp).await?;
        Ok(())
    }
}

async fn check_response(resp: Response) -> Result<Response, AppError> {
    let status = resp.status();
    if status.is_success() {
        return Ok(resp);
    }

    let rate_remaining = resp
        .headers()
        .get("x-ratelimit-remaining")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let rate_reset = resp
        .headers()
        .get("x-ratelimit-reset")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<i64>().ok());

    let body_text = resp.text().await.unwrap_or_default();

    #[derive(Deserialize)]
    struct GhErrorBody {
        message: Option<String>,
    }

    let parsed_msg = serde_json::from_str::<GhErrorBody>(&body_text)
        .ok()
        .and_then(|b| b.message)
        .filter(|m| !m.is_empty())
        .unwrap_or_else(|| {
            if body_text.trim().is_empty() {
                status.canonical_reason().unwrap_or("HTTP error").to_string()
            } else {
                body_text.trim().to_string()
            }
        });

    if status == StatusCode::UNAUTHORIZED {
        return Err(AppError::Auth(format!(
            "GitHub authentication failed (401): {parsed_msg}"
        )));
    }

    if status == StatusCode::FORBIDDEN || status == StatusCode::TOO_MANY_REQUESTS {
        let mut detail = format!("GitHub API HTTP {}: {}", status.as_u16(), parsed_msg);
        if rate_remaining.as_deref() == Some("0") {
            if let Some(reset_ts) = rate_reset {
                detail.push_str(&format!(" (rate limit resets at unix {reset_ts})"));
            } else {
                detail.push_str(" (rate limit exhausted)");
            }
        }
        return Err(AppError::Forge(detail));
    }

    Err(AppError::Forge(format!(
        "GitHub API HTTP {}: {}",
        status.as_u16(),
        parsed_msg
    )))
}

#[derive(Deserialize)]
struct GhWorkflowsEnvelope {
    workflows: Vec<GhWorkflow>,
}

#[derive(Deserialize)]
struct GhWorkflow {
    id: u64,
    name: String,
    path: String,
    state: String,
    html_url: String,
}

#[derive(Deserialize)]
struct GhRunsEnvelope {
    workflow_runs: Vec<GhRun>,
}

#[derive(Deserialize)]
struct GhActor {
    login: String,
}

#[derive(Deserialize)]
struct GhRun {
    id: u64,
    workflow_id: u64,
    name: Option<String>,
    display_title: Option<String>,
    run_number: u64,
    event: String,
    status: Option<String>,
    conclusion: Option<String>,
    head_branch: Option<String>,
    head_sha: String,
    created_at: String,
    updated_at: String,
    html_url: String,
    actor: Option<GhActor>,
}

#[derive(Deserialize)]
struct GhJobsEnvelope {
    jobs: Vec<GhJob>,
}

#[derive(Deserialize)]
struct GhStep {
    name: String,
    status: String,
    conclusion: Option<String>,
    number: u64,
    started_at: Option<String>,
    completed_at: Option<String>,
}

#[derive(Deserialize)]
struct GhJob {
    id: u64,
    run_id: u64,
    name: String,
    status: String,
    conclusion: Option<String>,
    started_at: Option<String>,
    completed_at: Option<String>,
    html_url: String,
    #[serde(default)]
    steps: Vec<GhStep>,
}

#[derive(Deserialize)]
struct GhArtifactsEnvelope {
    artifacts: Vec<GhArtifact>,
}

#[derive(Deserialize)]
struct GhArtifact {
    id: u64,
    name: String,
    size_in_bytes: u64,
    archive_download_url: String,
    expired: bool,
    created_at: String,
}

#[derive(Deserialize)]
struct GhReleaseAsset {
    id: u64,
    name: String,
    size: u64,
    download_count: u64,
    content_type: String,
    browser_download_url: String,
}

#[derive(Deserialize)]
struct GhRelease {
    id: u64,
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    draft: bool,
    prerelease: bool,
    target_commitish: String,
    created_at: String,
    published_at: Option<String>,
    html_url: String,
    upload_url: String,
    #[serde(default)]
    assets: Vec<GhReleaseAsset>,
}

#[derive(Deserialize)]
struct GhGeneratedNotes {
    body: String,
}

#[derive(Deserialize)]
struct GhPackage {
    id: u64,
    name: String,
    package_type: String,
    visibility: String,
    html_url: String,
    updated_at: String,
}

#[derive(Deserialize)]
struct GhPackageVersionMetadata {
    container: Option<GhContainerMetadata>,
}

#[derive(Deserialize)]
struct GhContainerMetadata {
    #[serde(default)]
    tags: Vec<String>,
}

#[derive(Deserialize)]
struct GhPackageVersion {
    id: u64,
    name: String,
    updated_at: String,
    html_url: Option<String>,
    metadata: Option<GhPackageVersionMetadata>,
}

impl From<GhReleaseAsset> for ReleaseAsset {
    fn from(a: GhReleaseAsset) -> Self {
        Self {
            id: a.id,
            name: a.name,
            size: a.size,
            download_count: a.download_count,
            content_type: a.content_type,
            browser_download_url: a.browser_download_url,
        }
    }
}

impl From<GhRelease> for ReleaseInfo {
    fn from(r: GhRelease) -> Self {
        Self {
            id: r.id,
            tag_name: r.tag_name.clone(),
            name: r.name.unwrap_or(r.tag_name),
            body: r.body.unwrap_or_default(),
            draft: r.draft,
            prerelease: r.prerelease,
            target_commitish: r.target_commitish,
            created_at: r.created_at,
            published_at: r.published_at,
            html_url: r.html_url,
            upload_url: r.upload_url,
            assets: r.assets.into_iter().map(Into::into).collect(),
        }
    }
}

impl From<GhRun> for WorkflowRun {
    fn from(r: GhRun) -> Self {
        let name = r.name.unwrap_or_else(|| "Workflow".to_string());
        let display_title = r.display_title.unwrap_or_else(|| name.clone());
        Self {
            id: r.id,
            workflow_id: r.workflow_id,
            name,
            display_title,
            run_number: r.run_number,
            event: r.event,
            status: r.status.unwrap_or_else(|| "queued".to_string()),
            conclusion: r.conclusion,
            head_branch: r.head_branch,
            head_sha: r.head_sha,
            created_at: r.created_at,
            updated_at: r.updated_at,
            html_url: r.html_url,
            actor_login: r.actor.map(|a| a.login),
        }
    }
}

fn infer_content_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("zip") => "application/zip",
        Some("gz") | Some("tgz") => "application/gzip",
        Some("tar") => "application/x-tar",
        Some("json") => "application/json",
        Some("txt") | Some("log") | Some("sha256") => "text/plain",
        Some("msi") => "application/x-msi",
        Some("deb") => "application/vnd.debian.binary-package",
        Some("rpm") => "application/x-rpm",
        Some("exe") => "application/vnd.microsoft.portable-executable",
        _ => "application/octet-stream",
    }
}

fn encode_query_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        let ch = *byte as char;
        if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '~') {
            out.push(ch);
        } else {
            out.push_str(&format!("%{:02X}", byte));
        }
    }
    out
}

fn classify_run_state(run: &WorkflowRun) -> &'static str {
    if run.status != "completed" {
        return "pending";
    }
    match run.conclusion.as_deref() {
        Some("success") | Some("neutral") | Some("skipped") => "success",
        Some("cancelled") => "cancelled",
        _ => "failure",
    }
}

#[async_trait]
impl ForgeProvider for GitHubProvider {
    async fn list_workflows(
        &self,
        owner: &str,
        repo: &str,
    ) -> Result<Vec<WorkflowSummary>, AppError> {
        let path = format!("/repos/{owner}/{repo}/actions/workflows?per_page=100");
        let env: GhWorkflowsEnvelope = self.send_json(self.request(Method::GET, &path)).await?;
        Ok(env
            .workflows
            .into_iter()
            .map(|w| WorkflowSummary {
                id: w.id,
                name: w.name,
                path: w.path,
                state: w.state,
                html_url: w.html_url,
            })
            .collect())
    }

    async fn list_workflow_runs(
        &self,
        owner: &str,
        repo: &str,
        workflow_id: Option<u64>,
        branch: Option<&str>,
    ) -> Result<Vec<WorkflowRun>, AppError> {
        let base_path = match workflow_id {
            Some(id) => format!("/repos/{owner}/{repo}/actions/workflows/{id}/runs?per_page=30"),
            None => format!("/repos/{owner}/{repo}/actions/runs?per_page=30"),
        };
        let path = match branch.filter(|b| !b.trim().is_empty()) {
            Some(b) => format!("{base_path}&branch={}", encode_query_component(b.trim())),
            None => base_path,
        };
        let env: GhRunsEnvelope = self.send_json(self.request(Method::GET, &path)).await?;
        Ok(env.workflow_runs.into_iter().map(Into::into).collect())
    }

    async fn list_run_jobs(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
    ) -> Result<Vec<WorkflowJob>, AppError> {
        let path = format!("/repos/{owner}/{repo}/actions/runs/{run_id}/jobs?per_page=100");
        let env: GhJobsEnvelope = self.send_json(self.request(Method::GET, &path)).await?;
        Ok(env
            .jobs
            .into_iter()
            .map(|j| WorkflowJob {
                id: j.id,
                run_id: j.run_id,
                name: j.name,
                status: j.status,
                conclusion: j.conclusion,
                started_at: j.started_at,
                completed_at: j.completed_at,
                html_url: j.html_url,
                steps: j
                    .steps
                    .into_iter()
                    .map(|s| WorkflowStep {
                        name: s.name,
                        status: s.status,
                        conclusion: s.conclusion,
                        number: s.number,
                        started_at: s.started_at,
                        completed_at: s.completed_at,
                    })
                    .collect(),
            })
            .collect())
    }

    async fn get_job_logs(
        &self,
        owner: &str,
        repo: &str,
        job_id: u64,
    ) -> Result<String, AppError> {
        let path = format!("/repos/{owner}/{repo}/actions/jobs/{job_id}/logs");
        let resp = self
            .request(Method::GET, &path)
            .send()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to fetch job logs: {e}")))?;
        let resp = check_response(resp).await?;
        resp.text()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to read job logs: {e}")))
    }

    async fn dispatch_workflow(
        &self,
        owner: &str,
        repo: &str,
        workflow_id: &str,
        git_ref: &str,
        inputs: HashMap<String, String>,
    ) -> Result<(), AppError> {
        let path = format!("/repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches");
        let payload = if inputs.is_empty() {
            json!({ "ref": git_ref })
        } else {
            json!({ "ref": git_ref, "inputs": inputs })
        };
        self.send_empty(self.request(Method::POST, &path).json(&payload))
            .await
    }

    async fn rerun_workflow(&self, owner: &str, repo: &str, run_id: u64) -> Result<(), AppError> {
        let path = format!("/repos/{owner}/{repo}/actions/runs/{run_id}/rerun");
        self.send_empty(self.request(Method::POST, &path)).await
    }

    async fn rerun_failed_jobs(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
    ) -> Result<(), AppError> {
        let path = format!("/repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs");
        self.send_empty(self.request(Method::POST, &path)).await
    }

    async fn cancel_run(&self, owner: &str, repo: &str, run_id: u64) -> Result<(), AppError> {
        let path = format!("/repos/{owner}/{repo}/actions/runs/{run_id}/cancel");
        self.send_empty(self.request(Method::POST, &path)).await
    }

    async fn list_artifacts(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
    ) -> Result<Vec<WorkflowArtifact>, AppError> {
        let path = format!("/repos/{owner}/{repo}/actions/runs/{run_id}/artifacts?per_page=100");
        let env: GhArtifactsEnvelope = self.send_json(self.request(Method::GET, &path)).await?;
        Ok(env
            .artifacts
            .into_iter()
            .map(|a| WorkflowArtifact {
                id: a.id,
                name: a.name,
                size_in_bytes: a.size_in_bytes,
                archive_download_url: a.archive_download_url,
                expired: a.expired,
                created_at: a.created_at,
            })
            .collect())
    }

    async fn download_artifact(
        &self,
        owner: &str,
        repo: &str,
        artifact_id: u64,
        destination_path: &str,
    ) -> Result<String, AppError> {
        let path = format!("/repos/{owner}/{repo}/actions/artifacts/{artifact_id}/zip");
        let resp = self
            .request(Method::GET, &path)
            .send()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to download artifact: {e}")))?;
        let resp = check_response(resp).await?;
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to read artifact bytes: {e}")))?;
        tokio::fs::write(destination_path, &bytes).await?;
        Ok(destination_path.to_string())
    }

    async fn get_commit_ci_statuses(
        &self,
        owner: &str,
        repo: &str,
    ) -> Result<HashMap<String, CommitCiStatus>, AppError> {
        let path = format!("/repos/{owner}/{repo}/actions/runs?per_page=100");
        let env: GhRunsEnvelope = self.send_json(self.request(Method::GET, &path)).await?;

        let mut by_sha: HashMap<String, Vec<WorkflowRun>> = HashMap::new();
        for run in env.workflow_runs.into_iter().map(WorkflowRun::from) {
            by_sha.entry(run.head_sha.clone()).or_default().push(run);
        }

        let mut out = HashMap::new();
        for (sha, runs) in by_sha {
            let total_runs = runs.len();
            let mut passed_runs = 0;
            let mut failed_runs = 0;
            let mut running_runs = 0;
            let mut cancelled_runs = 0;

            for run in &runs {
                match classify_run_state(run) {
                    "success" => passed_runs += 1,
                    "failure" => failed_runs += 1,
                    "pending" => running_runs += 1,
                    "cancelled" => cancelled_runs += 1,
                    _ => {}
                }
            }

            // Priority: failure > pending > cancelled > success
            let state = if failed_runs > 0 {
                "failure"
            } else if running_runs > 0 {
                "pending"
            } else if cancelled_runs > 0 && passed_runs == 0 {
                "cancelled"
            } else {
                "success"
            };

            let summary = if total_runs == 1 {
                let first = &runs[0];
                format!("{}: {}", first.name, state)
            } else {
                format!("{passed_runs}/{total_runs} workflows passed")
            };

            let html_url = runs.first().map(|r| r.html_url.clone());

            out.insert(
                sha.clone(),
                CommitCiStatus {
                    sha,
                    state: state.to_string(),
                    summary,
                    total_runs,
                    passed_runs,
                    failed_runs,
                    running_runs,
                    html_url,
                },
            );
        }

        Ok(out)
    }

    async fn list_releases(&self, owner: &str, repo: &str) -> Result<Vec<ReleaseInfo>, AppError> {
        let path = format!("/repos/{owner}/{repo}/releases?per_page=50");
        let items: Vec<GhRelease> = self.send_json(self.request(Method::GET, &path)).await?;
        Ok(items.into_iter().map(Into::into).collect())
    }

    async fn create_release(
        &self,
        owner: &str,
        repo: &str,
        input: CreateReleaseInput,
    ) -> Result<ReleaseInfo, AppError> {
        let path = format!("/repos/{owner}/{repo}/releases");
        let mut payload = json!({
            "tag_name": input.tag_name,
            "name": input.name,
            "body": input.body,
            "draft": input.draft,
            "prerelease": input.prerelease,
            "generate_release_notes": input.generate_release_notes,
        });
        if let Some(target) = input.target_commitish.filter(|s| !s.trim().is_empty()) {
            payload["target_commitish"] = json!(target);
        }
        let rel: GhRelease = self
            .send_json(self.request(Method::POST, &path).json(&payload))
            .await?;
        Ok(rel.into())
    }

    async fn update_release(
        &self,
        owner: &str,
        repo: &str,
        release_id: u64,
        input: CreateReleaseInput,
    ) -> Result<ReleaseInfo, AppError> {
        let path = format!("/repos/{owner}/{repo}/releases/{release_id}");
        let mut payload = json!({
            "tag_name": input.tag_name,
            "name": input.name,
            "body": input.body,
            "draft": input.draft,
            "prerelease": input.prerelease,
        });
        if let Some(target) = input.target_commitish.filter(|s| !s.trim().is_empty()) {
            payload["target_commitish"] = json!(target);
        }
        let rel: GhRelease = self
            .send_json(self.request(Method::PATCH, &path).json(&payload))
            .await?;
        Ok(rel.into())
    }

    async fn delete_release(
        &self,
        owner: &str,
        repo: &str,
        release_id: u64,
    ) -> Result<(), AppError> {
        let path = format!("/repos/{owner}/{repo}/releases/{release_id}");
        self.send_empty(self.request(Method::DELETE, &path)).await
    }

    async fn upload_release_asset(
        &self,
        upload_url: &str,
        file_path: &str,
    ) -> Result<ReleaseAsset, AppError> {
        let path_obj = Path::new(file_path);
        let file_name = path_obj
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| AppError::InvalidPath(format!("Invalid asset file path: {file_path}")))?;

        let base_upload = upload_url
            .split('{')
            .next()
            .unwrap_or(upload_url)
            .trim_end_matches('?');
        let target_url = format!("{base_upload}?name={}", encode_query_component(file_name));

        let bytes = tokio::fs::read(path_obj).await?;
        let content_type = infer_content_type(path_obj);

        let asset: GhReleaseAsset = self
            .send_json(
                self.request(Method::POST, &target_url)
                    .header("Content-Type", content_type)
                    .body(bytes),
            )
            .await?;
        Ok(asset.into())
    }

    async fn generate_release_notes(
        &self,
        owner: &str,
        repo: &str,
        tag_name: &str,
        target_commitish: Option<&str>,
        previous_tag_name: Option<&str>,
    ) -> Result<String, AppError> {
        let path = format!("/repos/{owner}/{repo}/releases/generate-notes");
        let mut payload = json!({ "tag_name": tag_name });
        if let Some(target) = target_commitish.filter(|s| !s.trim().is_empty()) {
            payload["target_commitish"] = json!(target);
        }
        if let Some(prev) = previous_tag_name.filter(|s| !s.trim().is_empty()) {
            payload["previous_tag_name"] = json!(prev);
        }
        let notes: GhGeneratedNotes = self
            .send_json(self.request(Method::POST, &path).json(&payload))
            .await?;
        Ok(notes.body)
    }

    async fn list_packages(&self, owner: &str, repo: &str) -> Result<Vec<PackageInfo>, AppError> {
        let mut packages = Vec::new();
        let repo_lower = repo.to_lowercase();

        for pkg_type in ["container", "npm"] {
            let user_path = format!("/users/{owner}/packages?package_type={pkg_type}&per_page=30");
            let org_path = format!("/orgs/{owner}/packages?package_type={pkg_type}&per_page=30");

            let resp = self
                .request(Method::GET, &user_path)
                .send()
                .await
                .map_err(|e| AppError::Forge(format!("Failed to list packages: {e}")))?;

            let resp = if resp.status() == StatusCode::NOT_FOUND {
                self.request(Method::GET, &org_path)
                    .send()
                    .await
                    .map_err(|e| AppError::Forge(format!("Failed to list org packages: {e}")))?
            } else {
                resp
            };

            // Return gracefully if token lacks read:packages scope or user has no packages.
            if matches!(
                resp.status(),
                StatusCode::FORBIDDEN | StatusCode::NOT_FOUND | StatusCode::UNAUTHORIZED
            ) {
                continue;
            }

            let resp = check_response(resp).await?;
            let list: Vec<GhPackage> = resp.json().await.unwrap_or_default();

            for pkg in list {
                let pkg_name_lower = pkg.name.to_lowercase();
                if !pkg_name_lower.contains(&repo_lower) && pkg.name != repo {
                    // Still include packages matching owner when repo doesn't match directly?
                    // Prefer matching repo packages so unrelated packages don't clutter the view.
                    continue;
                }

                let versions_path = format!(
                    "/users/{owner}/packages/{}/{}/versions?per_page=10",
                    pkg.package_type,
                    encode_query_component(&pkg.name)
                );
                let versions = match self.request(Method::GET, &versions_path).send().await {
                    Ok(v_resp) if v_resp.status().is_success() => v_resp
                        .json::<Vec<GhPackageVersion>>()
                        .await
                        .unwrap_or_default()
                        .into_iter()
                        .map(|v| PackageVersionInfo {
                            id: v.id,
                            name: v.name,
                            tags: v
                                .metadata
                                .and_then(|m| m.container)
                                .map(|c| c.tags)
                                .unwrap_or_default(),
                            updated_at: v.updated_at,
                            html_url: v.html_url,
                        })
                        .collect(),
                    _ => Vec::new(),
                };

                packages.push(PackageInfo {
                    id: pkg.id,
                    name: pkg.name,
                    package_type: pkg.package_type,
                    visibility: pkg.visibility,
                    html_url: pkg.html_url,
                    updated_at: pkg.updated_at,
                    versions,
                });
            }
        }

        Ok(packages)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wiremock::matchers::{header, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    #[tokio::test]
    async fn lists_workflows_and_runs_with_expected_headers() {
        let server = MockServer::start().await;

        Mock::given(method("GET"))
            .and(path("/repos/acme/railhead/actions/workflows"))
            .and(header("authorization", "Bearer test-token"))
            .and(header("x-github-api-version", "2022-11-28"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "workflows": [{
                    "id": 101,
                    "name": "CI",
                    "path": ".github/workflows/ci.yml",
                    "state": "active",
                    "html_url": "https://github.com/acme/railhead/actions/workflows/ci.yml"
                }]
            })))
            .mount(&server)
            .await;

        Mock::given(method("GET"))
            .and(path("/repos/acme/railhead/actions/runs"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "workflow_runs": [{
                    "id": 500,
                    "workflow_id": 101,
                    "name": "CI",
                    "display_title": "feat: add phase 4",
                    "run_number": 42,
                    "event": "push",
                    "status": "completed",
                    "conclusion": "success",
                    "head_branch": "main",
                    "head_sha": "abc1234",
                    "created_at": "2026-01-01T00:00:00Z",
                    "updated_at": "2026-01-01T00:02:00Z",
                    "html_url": "https://github.com/acme/railhead/actions/runs/500",
                    "actor": { "login": "octocat" }
                }]
            })))
            .mount(&server)
            .await;

        let gh = GitHubProvider::with_base_url(&server.uri(), Some("test-token".to_string()))
            .expect("provider");

        let workflows = gh.list_workflows("acme", "railhead").await.unwrap();
        assert_eq!(workflows.len(), 1);
        assert_eq!(workflows[0].name, "CI");

        let runs = gh
            .list_workflow_runs("acme", "railhead", None, None)
            .await
            .unwrap();
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0].run_number, 42);
        assert_eq!(runs[0].actor_login.as_deref(), Some("octocat"));
    }

    #[tokio::test]
    async fn fetches_job_logs_and_creates_release() {
        let server = MockServer::start().await;

        Mock::given(method("GET"))
            .and(path("/repos/acme/railhead/actions/jobs/77/logs"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_string("2026-01-01T00:00:01Z \x1b[32mPASS\x1b[0m all tests"),
            )
            .mount(&server)
            .await;

        Mock::given(method("POST"))
            .and(path("/repos/acme/railhead/releases"))
            .respond_with(ResponseTemplate::new(201).set_body_json(json!({
                "id": 9001,
                "tag_name": "v0.5.0",
                "name": "v0.5.0",
                "body": "## What's Changed",
                "draft": true,
                "prerelease": false,
                "target_commitish": "main",
                "created_at": "2026-01-01T00:00:00Z",
                "published_at": null,
                "html_url": "https://github.com/acme/railhead/releases/tag/v0.5.0",
                "upload_url": "https://uploads.github.com/repos/acme/railhead/releases/9001/assets{?name,label}",
                "assets": []
            })))
            .mount(&server)
            .await;

        let gh = GitHubProvider::with_base_url(&server.uri(), Some("tok".to_string())).unwrap();
        let logs = gh.get_job_logs("acme", "railhead", 77).await.unwrap();
        assert!(logs.contains("PASS"));

        let created = gh
            .create_release(
                "acme",
                "railhead",
                CreateReleaseInput {
                    tag_name: "v0.5.0".to_string(),
                    target_commitish: Some("main".to_string()),
                    name: "v0.5.0".to_string(),
                    body: "## What's Changed".to_string(),
                    draft: true,
                    prerelease: false,
                    generate_release_notes: false,
                },
            )
            .await
            .unwrap();
        assert_eq!(created.id, 9001);
        assert!(created.draft);
    }

    #[tokio::test]
    async fn maps_401_and_403_rate_limit_errors() {
        let server = MockServer::start().await;

        Mock::given(method("GET"))
            .and(path("/repos/acme/railhead/actions/workflows"))
            .respond_with(
                ResponseTemplate::new(401)
                    .set_body_json(json!({ "message": "Bad credentials" })),
            )
            .mount(&server)
            .await;

        let gh = GitHubProvider::with_base_url(&server.uri(), Some("bad".to_string())).unwrap();
        let err = gh.list_workflows("acme", "railhead").await.unwrap_err();
        assert_eq!(err.code(), "AUTH_ERROR");

        let server2 = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/repos/acme/railhead/actions/workflows"))
            .respond_with(
                ResponseTemplate::new(403)
                    .insert_header("x-ratelimit-remaining", "0")
                    .insert_header("x-ratelimit-reset", "1770000000")
                    .set_body_json(json!({ "message": "API rate limit exceeded" })),
            )
            .mount(&server2)
            .await;

        let gh2 = GitHubProvider::with_base_url(&server2.uri(), None).unwrap();
        let err2 = gh2.list_workflows("acme", "railhead").await.unwrap_err();
        assert_eq!(err2.code(), "FORGE_ERROR");
        assert!(err2.to_string().contains("1770000000"));
    }
}
