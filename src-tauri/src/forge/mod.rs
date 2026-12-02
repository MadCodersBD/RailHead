pub mod auth;
pub mod forgejo;
pub mod github;
pub mod gitlab;
pub mod workflow_yaml;

use crate::error::AppError;
use async_trait::async_trait;
use git2::Repository;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ForgeKind {
    GitHub,
    GitLab,
    Forgejo,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoForgeInfo {
    pub kind: ForgeKind,
    pub host: String,
    pub owner: String,
    pub repo: String,
    pub remote_name: String,
    pub remote_url: String,
    pub web_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgeAuthStatus {
    pub connected: bool,
    pub provider: ForgeKind,
    pub username: Option<String>,
    pub avatar_url: Option<String>,
    pub scopes: Vec<String>,
    #[serde(default)]
    pub host: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceFlowStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceFlowPollResult {
    /// "authorized" | "pending" | "slow_down" | "expired" | "denied"
    pub status: String,
    pub interval: Option<u64>,
    pub auth: Option<ForgeAuthStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowSummary {
    pub id: u64,
    pub name: String,
    pub path: String,
    pub state: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowRun {
    pub id: u64,
    pub workflow_id: u64,
    pub name: String,
    pub display_title: String,
    pub run_number: u64,
    pub event: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub head_branch: Option<String>,
    pub head_sha: String,
    pub created_at: String,
    pub updated_at: String,
    pub html_url: String,
    pub actor_login: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowStep {
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub number: u64,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowJob {
    pub id: u64,
    pub run_id: u64,
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
    pub html_url: String,
    pub steps: Vec<WorkflowStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowArtifact {
    pub id: u64,
    pub name: String,
    pub size_in_bytes: u64,
    pub archive_download_url: String,
    pub expired: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitCiStatus {
    pub sha: String,
    /// "success" | "failure" | "pending" | "cancelled"
    pub state: String,
    pub summary: String,
    pub total_runs: usize,
    pub passed_runs: usize,
    pub failed_runs: usize,
    pub running_runs: usize,
    pub html_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseAsset {
    pub id: u64,
    pub name: String,
    pub size: u64,
    pub download_count: u64,
    pub content_type: String,
    pub browser_download_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseInfo {
    pub id: u64,
    pub tag_name: String,
    pub name: String,
    pub body: String,
    pub draft: bool,
    pub prerelease: bool,
    pub target_commitish: String,
    pub created_at: String,
    pub published_at: Option<String>,
    pub html_url: String,
    pub upload_url: String,
    pub assets: Vec<ReleaseAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateReleaseInput {
    pub tag_name: String,
    pub target_commitish: Option<String>,
    pub name: String,
    pub body: String,
    pub draft: bool,
    pub prerelease: bool,
    pub generate_release_notes: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageVersionInfo {
    pub id: u64,
    pub name: String,
    pub tags: Vec<String>,
    pub updated_at: String,
    pub html_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageInfo {
    pub id: u64,
    pub name: String,
    pub package_type: String,
    pub visibility: String,
    pub html_url: String,
    pub updated_at: String,
    pub versions: Vec<PackageVersionInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowDispatchInput {
    pub name: String,
    pub description: Option<String>,
    pub required: bool,
    pub default_value: Option<String>,
    /// "string" | "choice" | "boolean" | "environment" | "number"
    pub input_type: String,
    pub options: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowJobNode {
    pub id: String,
    pub name: String,
    pub runs_on: Option<String>,
    pub needs: Vec<String>,
    pub step_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalWorkflowFile {
    pub file_name: String,
    pub path: String,
    pub name: String,
    pub triggers: Vec<String>,
    pub has_workflow_dispatch: bool,
    pub dispatch_inputs: Vec<WorkflowDispatchInput>,
    pub jobs: Vec<WorkflowJobNode>,
    pub raw_yaml: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowTemplate {
    pub id: String,
    pub label: String,
    pub file_name: String,
    pub description: String,
    pub content: String,
}

/// Provider-agnostic CI/CD and release forge trait.
/// GitHub is implemented in Phase 4; GitLab CI & Forgejo adapters plug in behind this trait in Phase 5+.
#[async_trait]
pub trait ForgeProvider: Send + Sync {
    async fn list_workflows(&self, owner: &str, repo: &str)
        -> Result<Vec<WorkflowSummary>, AppError>;

    async fn list_workflow_runs(
        &self,
        owner: &str,
        repo: &str,
        workflow_id: Option<u64>,
        branch: Option<&str>,
    ) -> Result<Vec<WorkflowRun>, AppError>;

    async fn list_run_jobs(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
    ) -> Result<Vec<WorkflowJob>, AppError>;

    async fn get_job_logs(
        &self,
        owner: &str,
        repo: &str,
        job_id: u64,
    ) -> Result<String, AppError>;

    async fn dispatch_workflow(
        &self,
        owner: &str,
        repo: &str,
        workflow_id: &str,
        git_ref: &str,
        inputs: HashMap<String, String>,
    ) -> Result<(), AppError>;

    async fn rerun_workflow(&self, owner: &str, repo: &str, run_id: u64) -> Result<(), AppError>;

    async fn rerun_failed_jobs(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
    ) -> Result<(), AppError>;

    async fn cancel_run(&self, owner: &str, repo: &str, run_id: u64) -> Result<(), AppError>;

    async fn list_artifacts(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
    ) -> Result<Vec<WorkflowArtifact>, AppError>;

    async fn download_artifact(
        &self,
        owner: &str,
        repo: &str,
        artifact_id: u64,
        destination_path: &str,
    ) -> Result<String, AppError>;

    async fn get_commit_ci_statuses(
        &self,
        owner: &str,
        repo: &str,
    ) -> Result<HashMap<String, CommitCiStatus>, AppError>;

    async fn list_releases(&self, owner: &str, repo: &str) -> Result<Vec<ReleaseInfo>, AppError>;

    async fn create_release(
        &self,
        owner: &str,
        repo: &str,
        input: CreateReleaseInput,
    ) -> Result<ReleaseInfo, AppError>;

    async fn update_release(
        &self,
        owner: &str,
        repo: &str,
        release_id: u64,
        input: CreateReleaseInput,
    ) -> Result<ReleaseInfo, AppError>;

    async fn delete_release(
        &self,
        owner: &str,
        repo: &str,
        release_id: u64,
    ) -> Result<(), AppError>;

    async fn upload_release_asset(
        &self,
        upload_url: &str,
        file_path: &str,
    ) -> Result<ReleaseAsset, AppError>;

    async fn generate_release_notes(
        &self,
        owner: &str,
        repo: &str,
        tag_name: &str,
        target_commitish: Option<&str>,
        previous_tag_name: Option<&str>,
    ) -> Result<String, AppError>;

    async fn list_packages(&self, owner: &str, repo: &str) -> Result<Vec<PackageInfo>, AppError>;
}

/// Parse an HTTPS, SSH (`git@host:owner/repo.git`), or `ssh://` remote URL into `RepoForgeInfo`.
pub fn parse_remote_url(remote_name: &str, url: &str) -> Option<RepoForgeInfo> {
    let trimmed = url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return None;
    }

    let (host, path_part) = if let Some(rest) = trimmed.strip_prefix("https://") {
        let (h, p) = rest.split_once('/')?;
        let host = h.split('@').next_back().unwrap_or(h);
        (host.to_string(), p.to_string())
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        let (h, p) = rest.split_once('/')?;
        let host = h.split('@').next_back().unwrap_or(h);
        (host.to_string(), p.to_string())
    } else if let Some(rest) = trimmed.strip_prefix("ssh://") {
        let (h, p) = rest.split_once('/')?;
        let host_no_user = h.split('@').next_back().unwrap_or(h);
        let host_no_port = host_no_user.split(':').next().unwrap_or(host_no_user);
        (host_no_port.to_string(), p.to_string())
    } else if let Some((left, right)) = trimmed.split_once(':') {
        // SCP-style git@github.com:owner/repo.git
        if left.contains('/') {
            return None;
        }
        let host = left.split('@').next_back().unwrap_or(left);
        (host.to_string(), right.to_string())
    } else {
        return None;
    };

    let clean_path = path_part.trim_start_matches('/').trim_end_matches(".git");
    let segments: Vec<&str> = clean_path.split('/').filter(|s| !s.is_empty()).collect();
    if segments.len() < 2 {
        return None;
    }

    let repo = segments.last()?.to_string();
    let owner = segments[..segments.len() - 1].join("/");
    let host_lower = host.to_lowercase();

    let kind = if host_lower == "github.com" || host_lower.ends_with(".github.com") {
        ForgeKind::GitHub
    } else if host_lower == "gitlab.com" || host_lower.contains("gitlab") {
        ForgeKind::GitLab
    } else if host_lower.contains("forgejo")
        || host_lower.contains("gitea")
        || host_lower == "codeberg.org"
    {
        ForgeKind::Forgejo
    } else {
        ForgeKind::Unknown
    };

    let web_url = format!("https://{}/{}/{}", host, owner, repo);

    Some(RepoForgeInfo {
        kind,
        host,
        owner,
        repo,
        remote_name: remote_name.to_string(),
        remote_url: url.to_string(),
        web_url,
    })
}

/// Detect the primary forge remote for a local repository (`origin` first, then first parseable remote).
pub fn detect_repo_forge(repo_path: &str) -> Result<Option<RepoForgeInfo>, AppError> {
    let repo = Repository::open(repo_path)?;
    let remotes = repo.remotes()?;

    let mut candidates: Vec<String> = Vec::new();
    for name in remotes.iter().flatten() {
        if name == "origin" {
            candidates.insert(0, name.to_string());
        } else {
            candidates.push(name.to_string());
        }
    }

    for remote_name in candidates {
        if let Ok(remote) = repo.find_remote(&remote_name) {
            if let Some(url) = remote.url() {
                if let Some(info) = parse_remote_url(&remote_name, url) {
                    return Ok(Some(info));
                }
            }
        }
    }

    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_github_https_and_ssh_urls() {
        let https = parse_remote_url("origin", "https://github.com/acme/railhead.git").unwrap();
        assert_eq!(https.kind, ForgeKind::GitHub);
        assert_eq!(https.owner, "acme");
        assert_eq!(https.repo, "railhead");
        assert_eq!(https.web_url, "https://github.com/acme/railhead");

        let scp = parse_remote_url("origin", "git@github.com:acme/railhead.git").unwrap();
        assert_eq!(scp.kind, ForgeKind::GitHub);
        assert_eq!(scp.owner, "acme");
        assert_eq!(scp.repo, "railhead");

        let ssh = parse_remote_url("upstream", "ssh://git@github.com:22/acme/railhead").unwrap();
        assert_eq!(ssh.kind, ForgeKind::GitHub);
        assert_eq!(ssh.remote_name, "upstream");
        assert_eq!(ssh.owner, "acme");
        assert_eq!(ssh.repo, "railhead");
    }

    #[test]
    fn parses_gitlab_and_forgejo_urls() {
        let gl = parse_remote_url("origin", "https://gitlab.com/group/sub/project.git").unwrap();
        assert_eq!(gl.kind, ForgeKind::GitLab);
        assert_eq!(gl.owner, "group/sub");
        assert_eq!(gl.repo, "project");

        let cb = parse_remote_url("origin", "git@codeberg.org:user/tool.git").unwrap();
        assert_eq!(cb.kind, ForgeKind::Forgejo);
        assert_eq!(cb.owner, "user");
        assert_eq!(cb.repo, "tool");
    }
}
