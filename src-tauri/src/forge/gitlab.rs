use crate::error::AppError;
use crate::forge::workflow_yaml;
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

const USER_AGENT: &str = concat!("Railhead/", env!("CARGO_PKG_VERSION"));

pub struct GitLabProvider {
    client: Client,
    api_base: String,
    token: Option<String>,
}

impl GitLabProvider {
    pub fn new(host: &str, token: Option<String>) -> Result<Self, AppError> {
        let trimmed = host.trim().trim_end_matches('/');
        let base = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            format!("{trimmed}/api/v4")
        } else {
            format!("https://{trimmed}/api/v4")
        };
        Self::with_base_url(&base, token)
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
            .header("Accept", "application/json");
        if let Some(tok) = &self.token {
            builder = builder.header("PRIVATE-TOKEN", tok);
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
            .map_err(|e| AppError::Forge(format!("GitLab request failed: {e}")))?;
        let resp = check_response(resp).await?;
        resp.json::<T>()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to parse GitLab JSON response: {e}")))
    }

    async fn send_empty(&self, builder: reqwest::RequestBuilder) -> Result<(), AppError> {
        let resp = builder
            .send()
            .await
            .map_err(|e| AppError::Forge(format!("GitLab request failed: {e}")))?;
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
    struct GlErrorBody {
        message: Option<serde_json::Value>,
        error: Option<String>,
    }

    let parsed_msg = serde_json::from_str::<GlErrorBody>(&body_text)
        .ok()
        .and_then(|b| {
            b.error.or_else(|| {
                b.message.map(|m| match m {
                    serde_json::Value::String(s) => s,
                    other => other.to_string(),
                })
            })
        })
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
            "GitLab authentication failed (401): {parsed_msg}"
        )));
    }

    Err(AppError::Forge(format!(
        "GitLab API HTTP {}: {}",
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

fn project_id(owner: &str, repo: &str) -> String {
    let full = if owner.is_empty() {
        repo.to_string()
    } else {
        format!("{owner}/{repo}")
    };
    encode_component(&full)
}

fn map_gitlab_status(gl_status: &str) -> (&'static str, Option<String>) {
    match gl_status {
        "success" => ("completed", Some("success".to_string())),
        "failed" => ("completed", Some("failure".to_string())),
        "canceled" | "cancelled" => ("completed", Some("cancelled".to_string())),
        "skipped" => ("completed", Some("skipped".to_string())),
        "running" => ("in_progress", None),
        "pending" | "created" | "waiting_for_resource" | "preparing" => ("queued", None),
        "manual" | "scheduled" => ("completed", Some("neutral".to_string())),
        other => ("completed", Some(other.to_string())),
    }
}

#[derive(Deserialize)]
struct GlPipeline {
    id: u64,
    #[serde(default)]
    iid: Option<u64>,
    sha: String,
    #[serde(rename = "ref")]
    git_ref: Option<String>,
    status: String,
    #[serde(default)]
    source: Option<String>,
    created_at: String,
    updated_at: String,
    web_url: String,
    user: Option<GlUserRef>,
}

#[derive(Deserialize)]
struct GlUserRef {
    username: String,
}

#[derive(Deserialize)]
struct GlJob {
    id: u64,
    name: String,
    #[serde(default)]
    stage: Option<String>,
    status: String,
    started_at: Option<String>,
    finished_at: Option<String>,
    web_url: String,
    #[serde(default)]
    artifacts: Vec<GlArtifact>,
}

#[derive(Deserialize)]
struct GlArtifact {
    filename: Option<String>,
    size: Option<u64>,
    file_type: Option<String>,
}

#[derive(Deserialize)]
struct GlReleaseLink {
    id: u64,
    name: String,
    url: String,
}

#[derive(Deserialize)]
struct GlReleaseAssets {
    #[serde(default)]
    links: Vec<GlReleaseLink>,
}

#[derive(Deserialize)]
struct GlReleaseLinks {
    #[serde(rename = "self")]
    self_url: Option<String>,
}

#[derive(Deserialize)]
struct GlRelease {
    tag_name: String,
    name: Option<String>,
    description: Option<String>,
    created_at: String,
    released_at: Option<String>,
    #[serde(default)]
    upcoming_release: bool,
    commit: Option<GlReleaseCommit>,
    assets: Option<GlReleaseAssets>,
    #[serde(rename = "_links")]
    links: Option<GlReleaseLinks>,
}

#[derive(Deserialize)]
struct GlReleaseCommit {
    id: String,
}

#[derive(Deserialize)]
struct GlPackage {
    id: u64,
    name: String,
    version: String,
    package_type: String,
    created_at: String,
    #[serde(rename = "_links")]
    links: Option<GlPackageLinks>,
}

#[derive(Deserialize)]
struct GlPackageLinks {
    web_path: Option<String>,
}

fn gl_release_to_info(r: GlRelease, owner: &str, repo: &str) -> ReleaseInfo {
    let tag = r.tag_name.clone();
    let html_url = r
        .links
        .and_then(|l| l.self_url)
        .unwrap_or_else(|| format!("https://gitlab.com/{owner}/{repo}/-/releases/{tag}"));
    let assets = r
        .assets
        .map(|a| {
            a.links
                .into_iter()
                .map(|l| ReleaseAsset {
                    id: l.id,
                    name: l.name,
                    size: 0,
                    download_count: 0,
                    content_type: "application/octet-stream".to_string(),
                    browser_download_url: l.url,
                })
                .collect()
        })
        .unwrap_or_default();

    // GitLab identifies releases by tag_name; hash tag deterministically for numeric UI key.
    let id = tag
        .bytes()
        .fold(0u64, |acc, b| acc.wrapping_mul(131).wrapping_add(u64::from(b)));

    ReleaseInfo {
        id,
        tag_name: tag.clone(),
        name: r.name.unwrap_or(tag),
        body: r.description.unwrap_or_default(),
        draft: false,
        prerelease: r.upcoming_release,
        target_commitish: r.commit.map(|c| c.id).unwrap_or_default(),
        created_at: r.created_at,
        published_at: r.released_at,
        html_url,
        upload_url: String::new(),
        assets,
    }
}

#[async_trait]
impl ForgeProvider for GitLabProvider {
    async fn list_workflows(
        &self,
        owner: &str,
        repo: &str,
    ) -> Result<Vec<WorkflowSummary>, AppError> {
        Ok(vec![WorkflowSummary {
            id: 1,
            name: "GitLab CI Pipeline".to_string(),
            path: ".gitlab-ci.yml".to_string(),
            state: "active".to_string(),
            html_url: format!("https://gitlab.com/{owner}/{repo}/-/pipelines"),
        }])
    }

    async fn list_workflow_runs(
        &self,
        owner: &str,
        repo: &str,
        _workflow_id: Option<u64>,
        branch: Option<&str>,
    ) -> Result<Vec<WorkflowRun>, AppError> {
        let pid = project_id(owner, repo);
        let mut path = format!("/projects/{pid}/pipelines?per_page=30");
        if let Some(b) = branch.filter(|s| !s.trim().is_empty()) {
            path.push_str(&format!("&ref={}", encode_component(b.trim())));
        }
        let pipelines: Vec<GlPipeline> = self.send_json(self.request(Method::GET, &path)).await?;
        Ok(pipelines
            .into_iter()
            .map(|p| {
                let (status, conclusion) = map_gitlab_status(&p.status);
                let run_number = p.iid.unwrap_or(p.id);
                let branch_label = p.git_ref.clone().unwrap_or_else(|| "HEAD".to_string());
                WorkflowRun {
                    id: p.id,
                    workflow_id: 1,
                    name: "GitLab CI Pipeline".to_string(),
                    display_title: format!("Pipeline #{run_number} ({branch_label})"),
                    run_number,
                    event: p.source.unwrap_or_else(|| "push".to_string()),
                    status: status.to_string(),
                    conclusion,
                    head_branch: p.git_ref,
                    head_sha: p.sha,
                    created_at: p.created_at,
                    updated_at: p.updated_at,
                    html_url: p.web_url,
                    actor_login: p.user.map(|u| u.username),
                }
            })
            .collect())
    }

    async fn list_run_jobs(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
    ) -> Result<Vec<WorkflowJob>, AppError> {
        let pid = project_id(owner, repo);
        let path = format!("/projects/{pid}/pipelines/{run_id}/jobs?per_page=100");
        let jobs: Vec<GlJob> = self.send_json(self.request(Method::GET, &path)).await?;
        Ok(jobs
            .into_iter()
            .map(|j| {
                let (status, conclusion) = map_gitlab_status(&j.status);
                let step_name = j
                    .stage
                    .as_deref()
                    .map(|s| format!("{s}: {}", j.name))
                    .unwrap_or_else(|| j.name.clone());
                WorkflowJob {
                    id: j.id,
                    run_id,
                    name: j.name,
                    status: status.to_string(),
                    conclusion: conclusion.clone(),
                    started_at: j.started_at.clone(),
                    completed_at: j.finished_at.clone(),
                    html_url: j.web_url,
                    steps: vec![WorkflowStep {
                        name: step_name,
                        status: status.to_string(),
                        conclusion,
                        number: 1,
                        started_at: j.started_at,
                        completed_at: j.finished_at,
                    }],
                }
            })
            .collect())
    }

    async fn get_job_logs(
        &self,
        owner: &str,
        repo: &str,
        job_id: u64,
    ) -> Result<String, AppError> {
        let pid = project_id(owner, repo);
        let path = format!("/projects/{pid}/jobs/{job_id}/trace");
        let resp = self
            .request(Method::GET, &path)
            .send()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to fetch GitLab job trace: {e}")))?;
        let resp = check_response(resp).await?;
        resp.text()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to read GitLab job trace: {e}")))
    }

    async fn dispatch_workflow(
        &self,
        owner: &str,
        repo: &str,
        _workflow_id: &str,
        git_ref: &str,
        inputs: HashMap<String, String>,
    ) -> Result<(), AppError> {
        let pid = project_id(owner, repo);
        let path = format!("/projects/{pid}/pipeline");
        let variables: Vec<_> = inputs
            .into_iter()
            .map(|(key, value)| json!({ "key": key, "value": value }))
            .collect();
        let payload = if variables.is_empty() {
            json!({ "ref": git_ref })
        } else {
            json!({ "ref": git_ref, "variables": variables })
        };
        self.send_empty(self.request(Method::POST, &path).json(&payload))
            .await
    }

    async fn rerun_workflow(&self, owner: &str, repo: &str, run_id: u64) -> Result<(), AppError> {
        let pid = project_id(owner, repo);
        let path = format!("/projects/{pid}/pipelines/{run_id}/retry");
        self.send_empty(self.request(Method::POST, &path)).await
    }

    async fn rerun_failed_jobs(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
    ) -> Result<(), AppError> {
        self.rerun_workflow(owner, repo, run_id).await
    }

    async fn cancel_run(&self, owner: &str, repo: &str, run_id: u64) -> Result<(), AppError> {
        let pid = project_id(owner, repo);
        let path = format!("/projects/{pid}/pipelines/{run_id}/cancel");
        self.send_empty(self.request(Method::POST, &path)).await
    }

    async fn list_artifacts(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
    ) -> Result<Vec<WorkflowArtifact>, AppError> {
        let pid = project_id(owner, repo);
        let path = format!("/projects/{pid}/pipelines/{run_id}/jobs?per_page=100");
        let jobs: Vec<GlJob> = self.send_json(self.request(Method::GET, &path)).await?;
        let mut out = Vec::new();
        for job in jobs {
            for art in job.artifacts {
                if art.file_type.as_deref() == Some("archive") {
                    out.push(WorkflowArtifact {
                        id: job.id,
                        name: art.filename.unwrap_or_else(|| format!("{}-artifacts.zip", job.name)),
                        size_in_bytes: art.size.unwrap_or(0),
                        archive_download_url: format!(
                            "{}/projects/{pid}/jobs/{}/artifacts",
                            self.api_base, job.id
                        ),
                        expired: false,
                        created_at: job.finished_at.clone().unwrap_or_default(),
                    });
                }
            }
        }
        Ok(out)
    }

    async fn download_artifact(
        &self,
        owner: &str,
        repo: &str,
        artifact_id: u64,
        destination_path: &str,
    ) -> Result<String, AppError> {
        let pid = project_id(owner, repo);
        let path = format!("/projects/{pid}/jobs/{artifact_id}/artifacts");
        let resp = self
            .request(Method::GET, &path)
            .send()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to download GitLab artifact: {e}")))?;
        let resp = check_response(resp).await?;
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to read GitLab artifact bytes: {e}")))?;
        tokio::fs::write(destination_path, &bytes).await?;
        Ok(destination_path.to_string())
    }

    async fn get_commit_ci_statuses(
        &self,
        owner: &str,
        repo: &str,
    ) -> Result<HashMap<String, CommitCiStatus>, AppError> {
        let runs = self.list_workflow_runs(owner, repo, None, None).await?;
        let mut by_sha: HashMap<String, Vec<WorkflowRun>> = HashMap::new();
        for run in runs {
            by_sha.entry(run.head_sha.clone()).or_default().push(run);
        }

        let mut out = HashMap::new();
        for (sha, sha_runs) in by_sha {
            let total_runs = sha_runs.len();
            let mut passed_runs = 0;
            let mut failed_runs = 0;
            let mut running_runs = 0;
            let mut cancelled_runs = 0;

            for run in &sha_runs {
                if run.status != "completed" {
                    running_runs += 1;
                } else {
                    match run.conclusion.as_deref() {
                        Some("success") | Some("skipped") | Some("neutral") => passed_runs += 1,
                        Some("cancelled") => cancelled_runs += 1,
                        _ => failed_runs += 1,
                    }
                }
            }

            let state = if failed_runs > 0 {
                "failure"
            } else if running_runs > 0 {
                "pending"
            } else if cancelled_runs > 0 && passed_runs == 0 {
                "cancelled"
            } else {
                "success"
            };

            out.insert(
                sha.clone(),
                CommitCiStatus {
                    sha,
                    state: state.to_string(),
                    summary: format!("GitLab CI: {state}"),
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
        let pid = project_id(owner, repo);
        let path = format!("/projects/{pid}/releases?per_page=50");
        let items: Vec<GlRelease> = self.send_json(self.request(Method::GET, &path)).await?;
        Ok(items
            .into_iter()
            .map(|r| gl_release_to_info(r, owner, repo))
            .collect())
    }

    async fn create_release(
        &self,
        owner: &str,
        repo: &str,
        input: CreateReleaseInput,
    ) -> Result<ReleaseInfo, AppError> {
        let pid = project_id(owner, repo);
        let path = format!("/projects/{pid}/releases");
        let mut payload = json!({
            "tag_name": input.tag_name,
            "name": input.name,
            "description": input.body,
        });
        if let Some(target) = input.target_commitish.filter(|s| !s.trim().is_empty()) {
            payload["ref"] = json!(target);
        }
        let rel: GlRelease = self
            .send_json(self.request(Method::POST, &path).json(&payload))
            .await?;
        Ok(gl_release_to_info(rel, owner, repo))
    }

    async fn update_release(
        &self,
        owner: &str,
        repo: &str,
        _release_id: u64,
        input: CreateReleaseInput,
    ) -> Result<ReleaseInfo, AppError> {
        let pid = project_id(owner, repo);
        let tag = encode_component(&input.tag_name);
        let path = format!("/projects/{pid}/releases/{tag}");
        let payload = json!({
            "name": input.name,
            "description": input.body,
        });
        let rel: GlRelease = self
            .send_json(self.request(Method::PUT, &path).json(&payload))
            .await?;
        Ok(gl_release_to_info(rel, owner, repo))
    }

    async fn delete_release(
        &self,
        _owner: &str,
        _repo: &str,
        _release_id: u64,
    ) -> Result<(), AppError> {
        Err(AppError::Forge(
            "Deleting GitLab releases by numeric ID is not supported directly; remove the release tag in GitLab or History.".to_string(),
        ))
    }

    async fn upload_release_asset(
        &self,
        _upload_url: &str,
        _file_path: &str,
    ) -> Result<ReleaseAsset, AppError> {
        Err(AppError::Forge(
            "Direct binary asset upload is not supported on GitLab releases via this endpoint; use CI job artifacts or release asset links.".to_string(),
        ))
    }

    async fn generate_release_notes(
        &self,
        _owner: &str,
        _repo: &str,
        tag_name: &str,
        _target_commitish: Option<&str>,
        previous_tag_name: Option<&str>,
    ) -> Result<String, AppError> {
        // Defer to local changelog in forge_cmds fallback when running offline or on GitLab.
        let _ = workflow_yaml::get_workflow_templates();
        Err(AppError::Forge(format!(
            "Using local changelog generation for GitLab tag {tag_name} (prev: {})",
            previous_tag_name.unwrap_or("none")
        )))
    }

    async fn list_packages(&self, owner: &str, repo: &str) -> Result<Vec<PackageInfo>, AppError> {
        let pid = project_id(owner, repo);
        let path = format!("/projects/{pid}/packages?per_page=30");
        let resp = self
            .request(Method::GET, &path)
            .send()
            .await
            .map_err(|e| AppError::Forge(format!("Failed to list GitLab packages: {e}")))?;

        if matches!(
            resp.status(),
            StatusCode::FORBIDDEN | StatusCode::NOT_FOUND | StatusCode::UNAUTHORIZED
        ) {
            return Ok(Vec::new());
        }

        let resp = check_response(resp).await?;
        let items: Vec<GlPackage> = resp.json().await.unwrap_or_default();

        let mut grouped: HashMap<(String, String), Vec<PackageVersionInfo>> = HashMap::new();
        let mut meta: HashMap<(String, String), (u64, String, String)> = HashMap::new();

        for item in items {
            let key = (item.name.clone(), item.package_type.clone());
            let web_url = item
                .links
                .and_then(|l| l.web_path)
                .map(|p| format!("https://gitlab.com{p}"))
                .unwrap_or_else(|| format!("https://gitlab.com/{owner}/{repo}/-/packages"));
            meta.entry(key.clone())
                .or_insert((item.id, web_url.clone(), item.created_at.clone()));
            grouped.entry(key).or_default().push(PackageVersionInfo {
                id: item.id,
                name: item.version.clone(),
                tags: vec![item.version],
                updated_at: item.created_at,
                html_url: Some(web_url),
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
                    visibility: "project".to_string(),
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
    async fn lists_pipelines_fetches_trace_and_creates_release() {
        let server = MockServer::start().await;

        Mock::given(method("GET"))
            .and(path("/projects/acme%2Frailhead/pipelines"))
            .and(header("PRIVATE-TOKEN", "glpat-test"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!([{
                "id": 301,
                "iid": 12,
                "sha": "deadbeef",
                "ref": "main",
                "status": "success",
                "source": "push",
                "created_at": "2026-01-01T00:00:00Z",
                "updated_at": "2026-01-01T00:01:30Z",
                "web_url": "https://gitlab.com/acme/railhead/-/pipelines/301",
                "user": { "username": "dev" }
            }])))
            .mount(&server)
            .await;

        Mock::given(method("GET"))
            .and(path("/projects/acme%2Frailhead/jobs/88/trace"))
            .respond_with(ResponseTemplate::new(200).set_body_string("\x1b[32mJob succeeded\x1b[0m"))
            .mount(&server)
            .await;

        Mock::given(method("POST"))
            .and(path("/projects/acme%2Frailhead/releases"))
            .respond_with(ResponseTemplate::new(201).set_body_json(json!({
                "tag_name": "v0.5.0",
                "name": "v0.5.0",
                "description": "Release notes",
                "created_at": "2026-01-01T00:00:00Z",
                "released_at": "2026-01-01T00:00:00Z",
                "upcoming_release": false,
                "commit": { "id": "deadbeef" }
            })))
            .mount(&server)
            .await;

        let gl = GitLabProvider::with_base_url(&server.uri(), Some("glpat-test".to_string()))
            .expect("provider");

        let runs = gl
            .list_workflow_runs("acme", "railhead", None, None)
            .await
            .unwrap();
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0].run_number, 12);
        assert_eq!(runs[0].conclusion.as_deref(), Some("success"));

        let logs = gl.get_job_logs("acme", "railhead", 88).await.unwrap();
        assert!(logs.contains("Job succeeded"));

        let release = gl
            .create_release(
                "acme",
                "railhead",
                CreateReleaseInput {
                    tag_name: "v0.5.0".to_string(),
                    target_commitish: Some("main".to_string()),
                    name: "v0.5.0".to_string(),
                    body: "Release notes".to_string(),
                    draft: false,
                    prerelease: false,
                    generate_release_notes: false,
                },
            )
            .await
            .unwrap();
        assert_eq!(release.tag_name, "v0.5.0");
    }
}
