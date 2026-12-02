use crate::error::AppError;
use crate::git::repository::normalize_display_path;
use notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, Debouncer};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoFsChangedEvent {
    pub repo_path: String,
}

type RepoDebouncer = Debouncer<notify::RecommendedWatcher>;

#[derive(Default)]
pub struct RepoWatcherManager {
    watchers: Mutex<HashMap<PathBuf, RepoDebouncer>>,
}

impl RepoWatcherManager {
    pub fn watch_repo(&self, app: &AppHandle, repo_root: &Path) -> Result<(), AppError> {
        let canonical = repo_root
            .canonicalize()
            .unwrap_or_else(|_| repo_root.to_path_buf());

        let mut guard = self
            .watchers
            .lock()
            .map_err(|_| AppError::Watcher("Watcher lock poisoned".to_string()))?;

        if guard.contains_key(&canonical) {
            return Ok(());
        }

        let app_handle = app.clone();
        let display_path = normalize_display_path(&canonical);

        let mut debouncer = new_debouncer(
            Duration::from_millis(350),
            move |res: DebounceEventResult| {
                if let Ok(events) = res {
                    let relevant = events.iter().any(|ev| is_relevant_path(&ev.path));
                    if relevant {
                        let _ = app_handle.emit(
                            "repo:fs-changed",
                            RepoFsChangedEvent {
                                repo_path: display_path.clone(),
                            },
                        );
                    }
                }
            },
        )
        .map_err(|e| AppError::Watcher(format!("Failed to initialize watcher: {e}")))?;

        debouncer
            .watcher()
            .watch(&canonical, RecursiveMode::Recursive)
            .map_err(|e| AppError::Watcher(format!("Failed to watch repo: {e}")))?;

        guard.insert(canonical, debouncer);
        Ok(())
    }

    pub fn unwatch_repo(&self, repo_root: &Path) {
        let canonical = repo_root
            .canonicalize()
            .unwrap_or_else(|_| repo_root.to_path_buf());
        if let Ok(mut guard) = self.watchers.lock() {
            guard.remove(&canonical);
        }
    }
}

fn is_relevant_path(path: &Path) -> bool {
    let s = path.to_string_lossy().replace('\\', "/");
    if s.contains("/node_modules/")
        || s.contains("/target/")
        || s.contains("/.git/objects/")
        || s.contains("/.git/logs/")
        || s.ends_with(".tmp")
    {
        return false;
    }
    true
}
