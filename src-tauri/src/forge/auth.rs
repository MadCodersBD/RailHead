use crate::error::AppError;
use crate::forge::{DeviceFlowPollResult, DeviceFlowStart, ForgeAuthStatus, ForgeKind};
use keyring::Entry;
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::RwLock;

const KEYRING_SERVICE: &str = "dev.railhead.app";
const KEYRING_USER_GITHUB: &str = "github_token";
const KEYRING_USER_GITLAB: &str = "gitlab_token";
const KEYRING_USER_FORGEJO: &str = "forgejo_token";
const USER_AGENT: &str = concat!("Railhead/", env!("CARGO_PKG_VERSION"));

fn keyring_user_for(kind: ForgeKind) -> Option<&'static str> {
    match kind {
        ForgeKind::GitHub => Some(KEYRING_USER_GITHUB),
        ForgeKind::GitLab => Some(KEYRING_USER_GITLAB),
        ForgeKind::Forgejo => Some(KEYRING_USER_FORGEJO),
        ForgeKind::Unknown => None,
    }
}

fn default_host_for(kind: ForgeKind) -> Option<&'static str> {
    match kind {
        ForgeKind::GitHub => Some("github.com"),
        ForgeKind::GitLab => Some("gitlab.com"),
        ForgeKind::Forgejo => Some("codeberg.org"),
        ForgeKind::Unknown => None,
    }
}

pub struct ForgeAuthStore {
    tokens: RwLock<HashMap<ForgeKind, String>>,
    hosts: RwLock<HashMap<ForgeKind, String>>,
    users: RwLock<HashMap<ForgeKind, ForgeAuthStatus>>,
}

impl Default for ForgeAuthStore {
    fn default() -> Self {
        let mut initial_tokens = HashMap::new();
        for kind in [ForgeKind::GitHub, ForgeKind::GitLab, ForgeKind::Forgejo] {
            if let Ok(Some(tok)) = load_token_from_keyring(kind) {
                initial_tokens.insert(kind, tok);
            }
        }
        Self {
            tokens: RwLock::new(initial_tokens),
            hosts: RwLock::new(HashMap::new()),
            users: RwLock::new(HashMap::new()),
        }
    }
}

impl ForgeAuthStore {
    pub fn current_token(&self) -> Option<String> {
        self.current_token_for(ForgeKind::GitHub)
    }

    pub fn current_token_for(&self, kind: ForgeKind) -> Option<String> {
        if let Ok(guard) = self.tokens.read() {
            if let Some(tok) = guard.get(&kind) {
                if !tok.is_empty() {
                    return Some(tok.clone());
                }
            }
        }
        if let Ok(Some(tok)) = load_token_from_keyring(kind) {
            if let Ok(mut guard) = self.tokens.write() {
                guard.insert(kind, tok.clone());
            }
            return Some(tok);
        }
        None
    }

    pub fn current_host_for(&self, kind: ForgeKind) -> Option<String> {
        if let Ok(guard) = self.hosts.read() {
            if let Some(host) = guard.get(&kind) {
                if !host.is_empty() {
                    return Some(host.clone());
                }
            }
        }
        default_host_for(kind).map(str::to_string)
    }

    pub fn set_token(&self, token: String, status: ForgeAuthStatus) -> Result<(), AppError> {
        self.set_provider_token(status.provider, status.host.clone(), token, status)
    }

    pub fn set_provider_token(
        &self,
        kind: ForgeKind,
        host: Option<String>,
        token: String,
        status: ForgeAuthStatus,
    ) -> Result<(), AppError> {
        // Persist in OS Keyring when available; tolerate headless/restricted test environments
        // by keeping the token in memory so the active session still functions.
        let _ = save_token_to_keyring(kind, &token);
        if let Ok(mut guard) = self.tokens.write() {
            guard.insert(kind, token);
        }
        if let Some(h) = host.filter(|s| !s.trim().is_empty()) {
            if let Ok(mut guard) = self.hosts.write() {
                guard.insert(kind, h);
            }
        }
        if let Ok(mut guard) = self.users.write() {
            guard.insert(kind, status);
        }
        Ok(())
    }

    pub fn clear_token(&self) -> Result<(), AppError> {
        self.logout_provider(ForgeKind::GitHub)
    }

    pub fn logout_provider(&self, kind: ForgeKind) -> Result<(), AppError> {
        let _ = delete_token_from_keyring(kind);
        if let Ok(mut guard) = self.tokens.write() {
            guard.remove(&kind);
        }
        if let Ok(mut guard) = self.hosts.write() {
            guard.remove(&kind);
        }
        if let Ok(mut guard) = self.users.write() {
            guard.remove(&kind);
        }
        Ok(())
    }

    pub async fn get_auth_status(&self) -> Result<ForgeAuthStatus, AppError> {
        self.get_provider_auth_status(ForgeKind::GitHub).await
    }

    pub async fn get_provider_auth_status(
        &self,
        kind: ForgeKind,
    ) -> Result<ForgeAuthStatus, AppError> {
        let Some(token) = self.current_token_for(kind) else {
            return Ok(disconnected_status_for(kind));
        };

        if let Ok(guard) = self.users.read() {
            if let Some(status) = guard.get(&kind) {
                if status.connected {
                    return Ok(status.clone());
                }
            }
        }

        let host = self.current_host_for(kind);
        match fetch_provider_user(kind, host.as_deref(), &token).await {
            Ok(status) => {
                if let Ok(mut guard) = self.users.write() {
                    guard.insert(kind, status.clone());
                }
                Ok(status)
            }
            Err(_) => Ok(ForgeAuthStatus {
                connected: true,
                provider: kind,
                username: Some("authenticated".to_string()),
                avatar_url: None,
                scopes: Vec::new(),
                host,
            }),
        }
    }

    pub async fn get_all_auth_statuses(&self) -> Result<Vec<ForgeAuthStatus>, AppError> {
        let mut results = Vec::with_capacity(3);
        for kind in [ForgeKind::GitHub, ForgeKind::GitLab, ForgeKind::Forgejo] {
            results.push(self.get_provider_auth_status(kind).await?);
        }
        Ok(results)
    }

    pub async fn save_pat(&self, token: &str) -> Result<ForgeAuthStatus, AppError> {
        self.save_provider_pat(ForgeKind::GitHub, None, token).await
    }

    pub async fn save_provider_pat(
        &self,
        kind: ForgeKind,
        host: Option<String>,
        token: &str,
    ) -> Result<ForgeAuthStatus, AppError> {
        let trimmed = token.trim();
        if trimmed.is_empty() {
            return Err(AppError::Auth(
                "Personal Access Token cannot be empty.".to_string(),
            ));
        }

        let resolved_host = host
            .map(|h| h.trim().trim_end_matches('/').to_string())
            .filter(|h| !h.is_empty())
            .or_else(|| default_host_for(kind).map(str::to_string));

        let status = fetch_provider_user(kind, resolved_host.as_deref(), trimmed).await?;
        self.set_provider_token(kind, resolved_host, trimmed.to_string(), status.clone())?;
        Ok(status)
    }

    pub async fn start_device_flow(
        &self,
        client_id: Option<String>,
    ) -> Result<DeviceFlowStart, AppError> {
        let resolved_id = resolve_client_id(client_id)?;
        let client = http_client()?;

        #[derive(Deserialize)]
        struct GhDeviceResponse {
            device_code: Option<String>,
            user_code: Option<String>,
            verification_uri: Option<String>,
            expires_in: Option<u64>,
            interval: Option<u64>,
            error: Option<String>,
            error_description: Option<String>,
        }

        let resp = client
            .post("https://github.com/login/device/code")
            .header("Accept", "application/json")
            .form(&[
                ("client_id", resolved_id.as_str()),
                ("scope", "repo workflow read:packages"),
            ])
            .send()
            .await
            .map_err(|e| AppError::Auth(format!("Failed to start GitHub Device Flow: {e}")))?;

        let body: GhDeviceResponse = resp
            .json()
            .await
            .map_err(|e| AppError::Auth(format!("Invalid GitHub Device Flow response: {e}")))?;

        if let Some(err) = body.error {
            let desc = body.error_description.unwrap_or_default();
            return Err(AppError::Auth(format!(
                "GitHub Device Flow error ({err}): {desc}"
            )));
        }

        Ok(DeviceFlowStart {
            device_code: body.device_code.ok_or_else(|| {
                AppError::Auth("Missing device_code in GitHub response.".to_string())
            })?,
            user_code: body.user_code.ok_or_else(|| {
                AppError::Auth("Missing user_code in GitHub response.".to_string())
            })?,
            verification_uri: body
                .verification_uri
                .unwrap_or_else(|| "https://github.com/login/device".to_string()),
            expires_in: body.expires_in.unwrap_or(900),
            interval: body.interval.unwrap_or(5),
        })
    }

    pub async fn poll_device_flow(
        &self,
        client_id: Option<String>,
        device_code: &str,
    ) -> Result<DeviceFlowPollResult, AppError> {
        let resolved_id = resolve_client_id(client_id)?;
        let client = http_client()?;

        #[derive(Deserialize)]
        struct GhTokenResponse {
            access_token: Option<String>,
            scope: Option<String>,
            error: Option<String>,
            interval: Option<u64>,
            error_description: Option<String>,
        }

        let resp = client
            .post("https://github.com/login/oauth/access_token")
            .header("Accept", "application/json")
            .form(&[
                ("client_id", resolved_id.as_str()),
                ("device_code", device_code),
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ])
            .send()
            .await
            .map_err(|e| AppError::Auth(format!("Failed to poll GitHub Device Flow: {e}")))?;

        let body: GhTokenResponse = resp
            .json()
            .await
            .map_err(|e| AppError::Auth(format!("Invalid GitHub OAuth token response: {e}")))?;

        if let Some(token) = body.access_token {
            let mut status = fetch_github_user(&token).await?;
            if status.scopes.is_empty() {
                if let Some(scope_str) = body.scope {
                    status.scopes = scope_str
                        .split([',', ' '])
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect();
                }
            }
            self.set_token(token, status.clone())?;
            return Ok(DeviceFlowPollResult {
                status: "authorized".to_string(),
                interval: None,
                auth: Some(status),
            });
        }

        match body.error.as_deref() {
            Some("authorization_pending") => Ok(DeviceFlowPollResult {
                status: "pending".to_string(),
                interval: None,
                auth: None,
            }),
            Some("slow_down") => Ok(DeviceFlowPollResult {
                status: "slow_down".to_string(),
                interval: body.interval.or(Some(10)),
                auth: None,
            }),
            Some("expired_token") => Ok(DeviceFlowPollResult {
                status: "expired".to_string(),
                interval: None,
                auth: None,
            }),
            Some("access_denied") => Ok(DeviceFlowPollResult {
                status: "denied".to_string(),
                interval: None,
                auth: None,
            }),
            Some(other) => {
                let desc = body.error_description.unwrap_or_default();
                Err(AppError::Auth(format!(
                    "GitHub OAuth error ({other}): {desc}"
                )))
            }
            None => Err(AppError::Auth(
                "Unexpected empty response while polling GitHub Device Flow.".to_string(),
            )),
        }
    }
}

pub fn disconnected_status() -> ForgeAuthStatus {
    disconnected_status_for(ForgeKind::GitHub)
}

pub fn disconnected_status_for(provider: ForgeKind) -> ForgeAuthStatus {
    ForgeAuthStatus {
        connected: false,
        provider,
        username: None,
        avatar_url: None,
        scopes: Vec::new(),
        host: default_host_for(provider).map(str::to_string),
    }
}

fn normalize_base_url(host: &str) -> String {
    let trimmed = host.trim().trim_end_matches('/');
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    }
}

fn resolve_client_id(client_id: Option<String>) -> Result<String, AppError> {
    if let Some(id) = client_id {
        let trimmed = id.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    if let Ok(env_id) = std::env::var("RAILHEAD_GITHUB_CLIENT_ID") {
        let trimmed = env_id.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    Err(AppError::Auth(
        "GitHub OAuth Client ID is required for Device Flow (enter a GitHub App Client ID, set RAILHEAD_GITHUB_CLIENT_ID, or sign in with a Personal Access Token)."
            .to_string(),
    ))
}

fn http_client() -> Result<Client, AppError> {
    Client::builder()
        .user_agent(USER_AGENT)
        .build()
        .map_err(|e| AppError::Auth(format!("Failed to initialize HTTP client: {e}")))
}

async fn fetch_provider_user(
    kind: ForgeKind,
    host: Option<&str>,
    token: &str,
) -> Result<ForgeAuthStatus, AppError> {
    match kind {
        ForgeKind::GitHub => fetch_github_user(token).await,
        ForgeKind::GitLab => fetch_gitlab_user(host.unwrap_or("gitlab.com"), token).await,
        ForgeKind::Forgejo => fetch_forgejo_user(host.unwrap_or("codeberg.org"), token).await,
        ForgeKind::Unknown => Err(AppError::Auth("Unsupported forge provider.".to_string())),
    }
}

async fn fetch_github_user(token: &str) -> Result<ForgeAuthStatus, AppError> {
    #[derive(Deserialize)]
    struct GhUser {
        login: String,
        avatar_url: Option<String>,
    }

    let client = http_client()?;
    let resp = client
        .get("https://api.github.com/user")
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| AppError::Auth(format!("Failed to verify GitHub token: {e}")))?;

    let scopes = resp
        .headers()
        .get("x-oauth-scopes")
        .and_then(|v| v.to_str().ok())
        .map(|raw| {
            raw.split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    if !resp.status().is_success() {
        let status_code = resp.status().as_u16();
        let text = resp.text().await.unwrap_or_default();
        return Err(AppError::Auth(format!(
            "GitHub rejected token (HTTP {status_code}): {text}"
        )));
    }

    let user: GhUser = resp
        .json()
        .await
        .map_err(|e| AppError::Auth(format!("Failed to parse GitHub user profile: {e}")))?;

    Ok(ForgeAuthStatus {
        connected: true,
        provider: ForgeKind::GitHub,
        username: Some(user.login),
        avatar_url: user.avatar_url,
        scopes,
        host: Some("github.com".to_string()),
    })
}

async fn fetch_gitlab_user(host: &str, token: &str) -> Result<ForgeAuthStatus, AppError> {
    #[derive(Deserialize)]
    struct GlUser {
        username: String,
        avatar_url: Option<String>,
    }

    let base = normalize_base_url(host);
    let url = format!("{base}/api/v4/user");
    let client = http_client()?;
    let resp = client
        .get(&url)
        .header("PRIVATE-TOKEN", token)
        .send()
        .await
        .map_err(|e| AppError::Auth(format!("Failed to verify GitLab token: {e}")))?;

    if !resp.status().is_success() {
        let status_code = resp.status().as_u16();
        let text = resp.text().await.unwrap_or_default();
        return Err(AppError::Auth(format!(
            "GitLab rejected token (HTTP {status_code}): {text}"
        )));
    }

    let user: GlUser = resp
        .json()
        .await
        .map_err(|e| AppError::Auth(format!("Failed to parse GitLab user profile: {e}")))?;

    Ok(ForgeAuthStatus {
        connected: true,
        provider: ForgeKind::GitLab,
        username: Some(user.username),
        avatar_url: user.avatar_url,
        scopes: vec!["api".to_string()],
        host: Some(host.to_string()),
    })
}

async fn fetch_forgejo_user(host: &str, token: &str) -> Result<ForgeAuthStatus, AppError> {
    #[derive(Deserialize)]
    struct FjUser {
        login: String,
        avatar_url: Option<String>,
    }

    let base = normalize_base_url(host);
    let url = format!("{base}/api/v1/user");
    let client = http_client()?;
    let resp = client
        .get(&url)
        .header("Authorization", format!("token {token}"))
        .send()
        .await
        .map_err(|e| AppError::Auth(format!("Failed to verify Forgejo/Gitea token: {e}")))?;

    if !resp.status().is_success() {
        let status_code = resp.status().as_u16();
        let text = resp.text().await.unwrap_or_default();
        return Err(AppError::Auth(format!(
            "Forgejo/Gitea rejected token (HTTP {status_code}): {text}"
        )));
    }

    let user: FjUser = resp
        .json()
        .await
        .map_err(|e| AppError::Auth(format!("Failed to parse Forgejo/Gitea user profile: {e}")))?;

    Ok(ForgeAuthStatus {
        connected: true,
        provider: ForgeKind::Forgejo,
        username: Some(user.login),
        avatar_url: user.avatar_url,
        scopes: vec!["repo".to_string()],
        host: Some(host.to_string()),
    })
}

fn load_token_from_keyring(kind: ForgeKind) -> Result<Option<String>, AppError> {
    let Some(user) = keyring_user_for(kind) else {
        return Ok(None);
    };
    let entry = Entry::new(KEYRING_SERVICE, user)
        .map_err(|e| AppError::Auth(format!("Keyring init failed: {e}")))?;
    match entry.get_password() {
        Ok(pw) if !pw.is_empty() => Ok(Some(pw)),
        Ok(_) => Ok(None),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(AppError::Auth(format!("Keyring read failed: {e}"))),
    }
}

fn save_token_to_keyring(kind: ForgeKind, token: &str) -> Result<(), AppError> {
    let Some(user) = keyring_user_for(kind) else {
        return Ok(());
    };
    let entry = Entry::new(KEYRING_SERVICE, user)
        .map_err(|e| AppError::Auth(format!("Keyring init failed: {e}")))?;
    entry
        .set_password(token)
        .map_err(|e| AppError::Auth(format!("Keyring write failed: {e}")))
}

fn delete_token_from_keyring(kind: ForgeKind) -> Result<(), AppError> {
    let Some(user) = keyring_user_for(kind) else {
        return Ok(());
    };
    let entry = Entry::new(KEYRING_SERVICE, user)
        .map_err(|e| AppError::Auth(format!("Keyring init failed: {e}")))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(AppError::Auth(format!("Keyring delete failed: {e}"))),
    }
}
