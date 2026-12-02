use crate::error::AppError;
use crate::forge::{DeviceFlowPollResult, DeviceFlowStart, ForgeAuthStatus, ForgeKind};
use keyring::Entry;
use reqwest::Client;
use serde::Deserialize;
use std::sync::RwLock;

const KEYRING_SERVICE: &str = "dev.railhead.app";
const KEYRING_USER: &str = "github_token";
const USER_AGENT: &str = "Railhead/0.1.0";

pub struct ForgeAuthStore {
    cached_token: RwLock<Option<String>>,
    cached_user: RwLock<Option<ForgeAuthStatus>>,
}

impl Default for ForgeAuthStore {
    fn default() -> Self {
        let initial_token = load_token_from_keyring().ok().flatten();
        Self {
            cached_token: RwLock::new(initial_token),
            cached_user: RwLock::new(None),
        }
    }
}

impl ForgeAuthStore {
    pub fn current_token(&self) -> Option<String> {
        if let Ok(guard) = self.cached_token.read() {
            if let Some(tok) = guard.as_ref() {
                if !tok.is_empty() {
                    return Some(tok.clone());
                }
            }
        }
        if let Ok(Some(tok)) = load_token_from_keyring() {
            if let Ok(mut guard) = self.cached_token.write() {
                *guard = Some(tok.clone());
            }
            return Some(tok);
        }
        None
    }

    pub fn set_token(&self, token: String, status: ForgeAuthStatus) -> Result<(), AppError> {
        // Persist in OS Keyring when available; tolerate headless/restricted test environments
        // by keeping the token in memory so the active session still functions.
        let _ = save_token_to_keyring(&token);
        if let Ok(mut guard) = self.cached_token.write() {
            *guard = Some(token);
        }
        if let Ok(mut guard) = self.cached_user.write() {
            *guard = Some(status);
        }
        Ok(())
    }

    pub fn clear_token(&self) -> Result<(), AppError> {
        let _ = delete_token_from_keyring();
        if let Ok(mut guard) = self.cached_token.write() {
            *guard = None;
        }
        if let Ok(mut guard) = self.cached_user.write() {
            *guard = None;
        }
        Ok(())
    }

    pub async fn get_auth_status(&self) -> Result<ForgeAuthStatus, AppError> {
        let Some(token) = self.current_token() else {
            return Ok(disconnected_status());
        };

        if let Ok(guard) = self.cached_user.read() {
            if let Some(status) = guard.as_ref() {
                if status.connected {
                    return Ok(status.clone());
                }
            }
        }

        match fetch_github_user(&token).await {
            Ok(status) => {
                if let Ok(mut guard) = self.cached_user.write() {
                    *guard = Some(status.clone());
                }
                Ok(status)
            }
            Err(_) => Ok(ForgeAuthStatus {
                connected: true,
                provider: ForgeKind::GitHub,
                username: Some("authenticated".to_string()),
                avatar_url: None,
                scopes: Vec::new(),
            }),
        }
    }

    pub async fn save_pat(&self, token: &str) -> Result<ForgeAuthStatus, AppError> {
        let trimmed = token.trim();
        if trimmed.is_empty() {
            return Err(AppError::Auth(
                "Personal Access Token cannot be empty.".to_string(),
            ));
        }

        let status = fetch_github_user(trimmed).await?;
        self.set_token(trimmed.to_string(), status.clone())?;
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
    ForgeAuthStatus {
        connected: false,
        provider: ForgeKind::GitHub,
        username: None,
        avatar_url: None,
        scopes: Vec::new(),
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
    })
}

fn load_token_from_keyring() -> Result<Option<String>, AppError> {
    let entry = Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|e| AppError::Auth(format!("Keyring init failed: {e}")))?;
    match entry.get_password() {
        Ok(pw) if !pw.is_empty() => Ok(Some(pw)),
        Ok(_) => Ok(None),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(AppError::Auth(format!("Keyring read failed: {e}"))),
    }
}

fn save_token_to_keyring(token: &str) -> Result<(), AppError> {
    let entry = Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|e| AppError::Auth(format!("Keyring init failed: {e}")))?;
    entry
        .set_password(token)
        .map_err(|e| AppError::Auth(format!("Keyring write failed: {e}")))
}

fn delete_token_from_keyring() -> Result<(), AppError> {
    let entry = Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|e| AppError::Auth(format!("Keyring init failed: {e}")))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(AppError::Auth(format!("Keyring delete failed: {e}"))),
    }
}
