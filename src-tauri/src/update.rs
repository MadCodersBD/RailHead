//! Looks for a newer published GitHub release. It only reports one: nothing is
//! downloaded or installed, so updating stays the user's choice.

use crate::error::AppError;
use semver::Version;
use serde::{Deserialize, Serialize};

const REPOSITORY: &str = "MadCodersBD/RailHead";

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AvailableUpdate {
    pub version: String,
    pub url: String,
}

#[derive(Deserialize)]
struct LatestRelease {
    tag_name: String,
}

/// `None` unless `tag` is a release version above `current`.
fn newer_release(tag: &str, current: &str) -> Option<AvailableUpdate> {
    let version = Version::parse(tag.strip_prefix('v').unwrap_or(tag)).ok()?;
    if !version.pre.is_empty() || version <= Version::parse(current).ok()? {
        return None;
    }
    Some(AvailableUpdate {
        version: version.to_string(),
        // Built here rather than taken from the response, so only our own
        // release page can ever be opened.
        url: format!("https://github.com/{REPOSITORY}/releases/tag/{tag}"),
    })
}

#[tauri::command]
pub async fn check_for_update() -> Result<Option<AvailableUpdate>, AppError> {
    let failed = |e: reqwest::Error| AppError::Forge(format!("Update check failed: {e}"));
    let response = reqwest::Client::builder()
        .user_agent(concat!("Railhead/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(failed)?
        // Drafts and pre-releases are never "latest".
        .get(format!("https://api.github.com/repos/{REPOSITORY}/releases/latest"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(failed)?;

    // GitHub answers 404 when nothing has been released yet.
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let latest: LatestRelease = response
        .error_for_status()
        .map_err(failed)?
        .json()
        .await
        .map_err(failed)?;
    Ok(newer_release(&latest.tag_name, env!("CARGO_PKG_VERSION")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_higher_release_version_is_offered() {
        let update = newer_release("v0.10.0", "0.9.1").expect("newer");
        assert_eq!(update.version, "0.10.0");
        assert!(update.url.ends_with("/releases/tag/v0.10.0"));

        for tag in ["v0.9.1", "v0.9.0", "v1.0.0-rc.1", "main", ""] {
            assert_eq!(newer_release(tag, "0.9.1"), None, "{tag}");
        }
    }
}
