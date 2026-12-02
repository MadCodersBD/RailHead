use crate::error::AppError;
use crate::git::cli::get_git_version;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub app_name: String,
    pub version: String,
    pub git_version: String,
    pub platform: String,
}

#[tauri::command]
pub async fn get_app_info() -> Result<AppInfo, AppError> {
    let git_version = get_git_version().unwrap_or_else(|_| "git unavailable".to_string());
    Ok(AppInfo {
        app_name: "Railhead".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        git_version,
        platform: std::env::consts::OS.to_string(),
    })
}
