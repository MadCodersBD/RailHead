use crate::error::AppError;
use crate::forge::{
    CommitCiStatus, CreateReleaseInput, ForgeProvider, PackageInfo, PackageVersionInfo,
    ReleaseAsset, ReleaseInfo, WorkflowArtifact, WorkflowJob, WorkflowRun, WorkflowSummary,
};
use async_trait::async_trait;
use reqwest::{Client, Method, Response, StatusCode};
use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;
use std::path::Path;

const USER_AGENT: &str = concat!("Railhead/", env!("CARGO_PKG_VERSION"));

pub struct ForgejoProvider {
    client: Client,
    api_base: String,
    host_base: String,
    token: Option<String>,
}

impl ForgejoProvider {
    pub fn new(host: &str, token: Option<String>) -> Result<Self, AppError> {
        let trimmed = host.trim().trim_end_matches('/');
        let host_base = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            trimmed.to_string()
        } else {
            format!("https://{trimmed}")
        };
        let api_base = format!("{host_base}/api/v1");
        Self::with_base_url(&api_base, token)
    }

    pub fn with_base_url(api_base: &str, token: Option<String>) -> Result<Self, AppError> {
        let mut builder = Client::builder().user_agent(USER_AGENT);
        if api_base.starts_with("http://127.0.0.1") || api_base.starts_with("http://localhost") {
            builder = builder.no_proxy();
        }
        let client = builder
            .build()
            .map_err(|e| AppError::Forge(format!("Failed to build HTTP client: {e}")))?;
        let trimmed = api_base.trim_end_matches('/').to_string();
        let host_base = trimmed
            .strip_suffix("/api/v1")
            .unwrap_or(&trimmed)
            .to_string();
        Ok(Self {
            client,
            api_base: trimmed,
            host_base,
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
            .header("Accept", "application/json");
        if let Some(tok) = &self.token {
            builder = builder.header("Authorization", format!("token {tok}"));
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
            .map_err(|e| AppError::Forge(format!("Forgejo/Gitea request failed: {e}")))?;
        let resp = check_response(resp).await?;
        resp.json::<T>()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to parse Forgejo/Gitea JSON: {e}")))
    }

    async fn send_empty(&self, builder: reqwest::RequestBuilder) -> Result<(), AppError> {
        let resp = builder
            .send()
            .await
            .map_err(|e| AppError::Forge(format!("Forgejo/Gitea request failed: {e}")))?;
        let _ = check_response(resp).await?;
        Ok(())
    }
}

async fn check_response(resp: Response) -> Result<Response, AppError> {
    let status = resp.status();
    if status.is_success() {
        return Ok(resp);
    }

    let body_text = resp.text().await.unwrap_or_default();

    #[derive(Deserialize)]
    struct FjErrorBody {
        message: Option<String>,
    }

    let parsed_msg = serde_json::from_str::<FjErrorBody>(&body_text)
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
            "Forgejo/Gitea authentication failed (401): {parsed_msg}"
        )));
    }

    Err(AppError::Forge(format!(
        "Forgejo/Gitea API HTTP {}: {}",
        status.as_u16(),
        parsed_msg
    )))
}

fn encode_component(input: &str) -> String {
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

#[derive(Deserialize)]
struct FjTasksEnvelope {
    #[serde(default)]
    workflow_runs: Vec<FjTask>,
}

#[derive(Deserialize)]
struct FjTask {
    id: u64,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    display_title: Option<String>,
    #[serde(default)]
    run_number: Option<u64>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    head_branch: Option<String>,
    #[serde(default)]
    head_sha: Option<String>,
    #[serde(default)]
    created_at: Option<String>,
    #[serde(default)]
    updated_at: Option<String>,
    #[serde(default)]
    url: Option<String>,
}

#[derive(Deserialize)]
struct FjReleaseAsset {
    id: u64,
    name: String,
    size: u64,
    download_count: u64,
    browser_download_url: String,
}

#[derive(Deserialize)]
struct FjRelease {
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
    #[serde(default)]
    upload_url: Option<String>,
    #[serde(default)]
    assets: Vec<FjReleaseAsset>,
}

#[derive(Deserialize)]
struct FjPackage {
    id: u64,
    name: String,
    version: String,
    #[serde(rename = "type")]
    package_type: String,
    created_at: String,
    html_url: Option<String>,
    repository: Option<FjPackageRepo>,
}

#[derive(Deserialize)]
struct FjPackageRepo {
    name: String,
}

fn fj_release_to_info(r: FjRelease, api_base: &str, owner: &str, repo: &str) -> ReleaseInfo {
    let upload_url = r
        .upload_url
        .filter(|u| !u.is_empty())
        .unwrap_or_else(|| format!("{api_base}/repos/{owner}/{repo}/releases/{}/assets", r.id));

    ReleaseInfo {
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
        upload_url,
        assets: r
            .assets
            .into_iter()
            .map(|a| ReleaseAsset {
                id: a.id,
                name: a.name,
                size: a.size,
                download_count: a.download_count,
                content_type: "application/octet-stream".to_string(),
                browser_download_url: a.browser_download_url,
            })
            .collect(),
    }
}

fn map_fj_task_status(raw: &str) -> (&'static str, Option<String>) {
    match raw.to_ascii_lowercase().as_str() {
        "success" => ("completed", Some("success".to_string())),
        "failure" | "failed" => ("completed", Some("failure".to_string())),
        "cancelled" | "canceled" => ("completed", Some("cancelled".to_string())),
        "skipped" => ("completed", Some("skipped".to_string())),
        "running" | "in_progress" => ("in_progress", None),
        _ => ("queued", None),
    }
}

#[async_trait]
impl ForgeProvider for ForgejoProvider {
    async fn list_workflows(
        &self,
        owner: &str,
        repo: &str,
    ) -> Result<Vec<WorkflowSummary>, AppError> {
        Ok(vec![WorkflowSummary {
            id: 1,
            name: "Forgejo / Gitea Actions".to_string(),
            path: ".forgejo/workflows".to_string(),
            state: "active".to_string(),
            html_url: format!("{}/{owner}/{repo}/actions", self.host_base),
        }])
    }

    async fn list_workflow_runs(
        &self,
        owner: &str,
        repo: &str,
        _workflow_id: Option<u64>,
        _branch: Option<&str>,
    ) -> Result<Vec<WorkflowRun>, AppError> {
        let path = format!("/repos/{owner}/{repo}/actions/tasks?limit=30");
        let resp = self
            .request(Method::GET, &path)
            .send()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to list Forgejo actions tasks: {e}")))?;

        // Older Gitea/Forgejo instances without Actions enabled return 404.
        if resp.status() == StatusCode::NOT_FOUND {
            return Ok(Vec::new());
        }

        let resp = check_response(resp).await?;
        let env: FjTasksEnvelope = resp.json().await.unwrap_or(FjTasksEnvelope {
            workflow_runs: Vec::new(),
        });

        Ok(env
            .workflow_runs
            .into_iter()
            .map(|t| {
                let raw_status = t.status.unwrap_or_else(|| "queued".to_string());
                let (status, conclusion) = map_fj_task_status(&raw_status);
                let name = t.name.unwrap_or_else(|| "Action".to_string());
                WorkflowRun {
                    id: t.id,
                    workflow_id: 1,
                    name: name.clone(),
                    display_title: t.display_title.unwrap_or(name),
                    run_number: t.run_number.unwrap_or(t.id),
                    event: "push".to_string(),
                    status: status.to_string(),
                    conclusion,
                    head_branch: t.head_branch,
                    head_sha: t.head_sha.unwrap_or_default(),
                    created_at: t.created_at.clone().unwrap_or_default(),
                    updated_at: t.updated_at.or(t.created_at).unwrap_or_default(),
                    html_url: t
                        .url
                        .unwrap_or_else(|| format!("{}/{owner}/{repo}/actions/runs/{}", self.host_base, t.id)),
                    actor_login: None,
                }
            })
            .collect())
    }

    async fn list_run_jobs(
        &self,
        _owner: &str,
        _repo: &str,
        _run_id: u64,
    ) -> Result<Vec<WorkflowJob>, AppError> {
        Ok(Vec::new())
    }

    async fn get_job_logs(
        &self,
        _owner: &str,
        _repo: &str,
        _job_id: u64,
    ) -> Result<String, AppError> {
        Ok(String::new())
    }

    async fn dispatch_workflow(
        &self,
        owner: &str,
        repo: &str,
        workflow_id: &str,
        git_ref: &str,
        inputs: HashMap<String, String>,
    ) -> Result<(), AppError> {
        let path = format!(
            "/repos/{owner}/{repo}/actions/workflows/{}/dispatches",
            encode_component(workflow_id)
        );
        let payload = json!({ "ref": git_ref, "inputs": inputs });
        self.send_empty(self.request(Method::POST, &path).json(&payload))
            .await
    }

    async fn rerun_workflow(&self, _owner: &str, _repo: &str, _run_id: u64) -> Result<(), AppError> {
        Err(AppError::Forge(
            "Re-running workflow runs via API is not supported on this Forgejo/Gitea server."
                .to_string(),
        ))
    }

    async fn rerun_failed_jobs(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
    ) -> Result<(), AppError> {
        self.rerun_workflow(owner, repo, run_id).await
    }

    async fn cancel_run(&self, _owner: &str, _repo: &str, _run_id: u64) -> Result<(), AppError> {
        Err(AppError::Forge(
            "Cancelling workflow runs via API is not supported on this Forgejo/Gitea server."
                .to_string(),
        ))
    }

    async fn list_artifacts(
        &self,
        _owner: &str,
        _repo: &str,
        _run_id: u64,
    ) -> Result<Vec<WorkflowArtifact>, AppError> {
        Ok(Vec::new())
    }

    async fn download_artifact(
        &self,
        _owner: &str,
        _repo: &str,
        _artifact_id: u64,
        _destination_path: &str,
    ) -> Result<String, AppError> {
        Err(AppError::Forge(
            "Artifact download via API is not supported on Forgejo/Gitea.".to_string(),
        ))
    }

    async fn get_commit_ci_statuses(
        &self,
        owner: &str,
        repo: &str,
    ) -> Result<HashMap<String, CommitCiStatus>, AppError> {
        let runs = self.list_workflow_runs(owner, repo, None, None).await?;
        let mut by_sha: HashMap<String, Vec<WorkflowRun>> = HashMap::new();
        for run in runs {
            if !run.head_sha.is_empty() {
                by_sha.entry(run.head_sha.clone()).or_default().push(run);
            }
        }

        let mut out = HashMap::new();
        for (sha, sha_runs) in by_sha {
            let total_runs = sha_runs.len();
            let mut passed_runs = 0;
            let mut failed_runs = 0;
            let mut running_runs = 0;

            for run in &sha_runs {
                if run.status != "completed" {
                    running_runs += 1;
                } else if run.conclusion.as_deref() == Some("success") {
                    passed_runs += 1;
                } else {
                    failed_runs += 1;
                }
            }

            let state = if failed_runs > 0 {
                "failure"
            } else if running_runs > 0 {
                "pending"
            } else {
                "success"
            };

            out.insert(
                sha.clone(),
                CommitCiStatus {
                    sha,
                    state: state.to_string(),
                    summary: format!("Forgejo Actions: {state}"),
                    total_runs,
                    passed_runs,
                    failed_runs,
                    running_runs,
                    html_url: sha_runs.first().map(|r| r.html_url.clone()),
                },
            );
        }
        Ok(out)
    }

    async fn list_releases(&self, owner: &str, repo: &str) -> Result<Vec<ReleaseInfo>, AppError> {
        let path = format!("/repos/{owner}/{repo}/releases?limit=50");
        let items: Vec<FjRelease> = self.send_json(self.request(Method::GET, &path)).await?;
        Ok(items
            .into_iter()
            .map(|r| fj_release_to_info(r, &self.api_base, owner, repo))
            .collect())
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
        });
        if let Some(target) = input.target_commitish.filter(|s| !s.trim().is_empty()) {
            payload["target_commitish"] = json!(target);
        }
        let rel: FjRelease = self
            .send_json(self.request(Method::POST, &path).json(&payload))
            .await?;
        Ok(fj_release_to_info(rel, &self.api_base, owner, repo))
    }

    async fn update_release(
        &self,
        owner: &str,
        repo: &str,
        release_id: u64,
        input: CreateReleaseInput,
    ) -> Result<ReleaseInfo, AppError> {
        let path = format!("/repos/{owner}/{repo}/releases/{release_id}");
        let payload = json!({
            "tag_name": input.tag_name,
            "name": input.name,
            "body": input.body,
            "draft": input.draft,
            "prerelease": input.prerelease,
        });
        let rel: FjRelease = self
            .send_json(self.request(Method::PATCH, &path).json(&payload))
            .await?;
        Ok(fj_release_to_info(rel, &self.api_base, owner, repo))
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

        let base_upload = upload_url.split('?').next().unwrap_or(upload_url);
        let target_url = format!("{base_upload}?name={}", encode_component(file_name));
        let bytes = tokio::fs::read(path_obj).await?;

        let asset: FjReleaseAsset = self
            .send_json(
                self.request(Method::POST, &target_url)
                    .header("Content-Type", "application/octet-stream")
                    .body(bytes),
            )
            .await?;
        Ok(ReleaseAsset {
            id: asset.id,
            name: asset.name,
            size: asset.size,
            download_count: asset.download_count,
            content_type: "application/octet-stream".to_string(),
            browser_download_url: asset.browser_download_url,
        })
    }

    async fn generate_release_notes(
        &self,
        _owner: &str,
        _repo: &str,
        tag_name: &str,
        _target_commitish: Option<&str>,
        _previous_tag_name: Option<&str>,
    ) -> Result<String, AppError> {
        Err(AppError::Forge(format!(
            "Using local changelog generation for Forgejo tag {tag_name}"
        )))
    }

    async fn list_packages(&self, owner: &str, repo: &str) -> Result<Vec<PackageInfo>, AppError> {
        let path = format!("/packages/{}?limit=50", encode_component(owner));
        let resp = self
            .request(Method::GET, &path)
            .send()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to list Forgejo packages: {e}")))?;

        if matches!(
            resp.status(),
            StatusCode::FORBIDDEN | StatusCode::NOT_FOUND | StatusCode::UNAUTHORIZED
        ) {
            return Ok(Vec::new());
        }

        let resp = check_response(resp).await?;
        let items: Vec<FjPackage> = resp.json().await.unwrap_or_default();
        let repo_lower = repo.to_lowercase();

        let mut grouped: HashMap<(String, String), Vec<PackageVersionInfo>> = HashMap::new();
        let mut meta: HashMap<(String, String), (u64, String, String)> = HashMap::new();

        for pkg in items {
            let matches_repo = pkg
                .repository
                .as_ref()
                .map(|r| r.name.eq_ignore_ascii_case(repo))
                .unwrap_or_else(|| pkg.name.to_lowercase().contains(&repo_lower));
            if !matches_repo {
                continue;
            }
            let key = (pkg.name.clone(), pkg.package_type.clone());
            let url = pkg
                .html_url
                .unwrap_or_else(|| format!("{}/{owner}/{repo}/packages", self.host_base));
            meta.entry(key.clone())
                .or_insert((pkg.id, url.clone(), pkg.created_at.clone()));
            grouped.entry(key).or_default().push(PackageVersionInfo {
                id: pkg.id,
                name: pkg.version.clone(),
                tags: vec![pkg.version],
                updated_at: pkg.created_at,
                html_url: Some(url),
            });
        }

        Ok(grouped
            .into_iter()
            .map(|((name, package_type), versions)| {
                let (id, html_url, updated_at) = meta
                    .get(&(name.clone(), package_type.clone()))
                    .cloned()
                    .unwrap_or((0, String::new(), String::new()));
                PackageInfo {
                    id,
                    name,
                    package_type,
                    visibility: "repository".to_string(),
                    html_url,
                    updated_at,
                    versions,
                }
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wiremock::matchers::{header, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    #[tokio::test]
    async fn lists_releases_creates_release_and_filters_packages() {
        let server = MockServer::start().await;

        Mock::given(method("GET"))
            .and(path("/repos/acme/railhead/releases"))
            .and(header("Authorization", "token fj-tok"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!([{
                "id": 7,
                "tag_name": "v0.4.0",
                "name": "v0.4.0",
                "body": "Initial Forgejo release",
                "draft": false,
                "prerelease": false,
                "target_commitish": "main",
                "created_at": "2026-01-01T00:00:00Z",
                "published_at": "2026-01-01T00:00:00Z",
                "html_url": "https://codeberg.org/acme/railhead/releases/tag/v0.4.0",
                "assets": []
            }])))
            .mount(&server)
            .await;

        Mock::given(method("POST"))
            .and(path("/repos/acme/railhead/releases"))
            .respond_with(ResponseTemplate::new(201).set_body_json(json!({
                "id": 8,
                "tag_name": "v0.5.0",
                "name": "v0.5.0",
                "body": "Phase 5",
                "draft": true,
                "prerelease": false,
                "target_commitish": "main",
                "created_at": "2026-01-02T00:00:00Z",
                "published_at": null,
                "html_url": "https://codeberg.org/acme/railhead/releases/tag/v0.5.0",
                "assets": []
            })))
            .mount(&server)
            .await;

        Mock::given(method("GET"))
            .and(path("/packages/acme"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!([
                {
                    "id": 10,
                    "name": "railhead-bin",
                    "version": "0.4.0",
                    "type": "generic",
                    "created_at": "2026-01-01T00:00:00Z",
                    "repository": { "name": "railhead" }
                },
                {
                    "id": 11,
                    "name": "unrelated-pkg",
                    "version": "1.0.0",
                    "type": "npm",
                    "created_at": "2026-01-01T00:00:00Z",
                    "repository": { "name": "other" }
                }
            ])))
            .mount(&server)
            .await;

        let fj = ForgejoProvider::with_base_url(&server.uri(), Some("fj-tok".to_string()))
            .expect("provider");

        let rels = fj.list_releases("acme", "railhead").await.unwrap();
        assert_eq!(rels.len(), 1);
        assert_eq!(rels[0].tag_name, "v0.4.0");

        let created = fj
            .create_release(
                "acme",
                "railhead",
                CreateReleaseInput {
                    tag_name: "v0.5.0".to_string(),
                    target_commitish: Some("main".to_string()),
                    name: "v0.5.0".to_string(),
                    body: "Phase 5".to_string(),
                    draft: true,
                    prerelease: false,
                    generate_release_notes: false,
                },
            )
            .await
            .unwrap();
        assert_eq!(created.id, 8);
        assert!(created.draft);

        let pkgs = fj.list_packages("acme", "railhead").await.unwrap();
        assert_eq!(pkgs.len(), 1);
        assert_eq!(pkgs[0].name, "railhead-bin");
    }
}
