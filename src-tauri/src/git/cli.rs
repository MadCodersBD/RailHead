use crate::error::AppError;
use crate::git::repository::normalize_display_path;
use chrono::Utc;
use serde::Serialize;
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use uuid::Uuid;

const MAX_LOG_ENTRIES: usize = 200;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandLogEntry {
    pub id: String,
    pub repo_path: Option<String>,
    pub command: String,
    pub args: Vec<String>,
    pub stdout_lines: Vec<String>,
    pub stderr_lines: Vec<String>,
    pub exit_code: Option<i32>,
    pub duration_ms: u64,
    pub started_at: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandOutputEvent {
    pub id: String,
    pub stream: String,
    pub line: String,
}

#[derive(Clone, Default)]
pub struct CommandLogStore {
    inner: Arc<Mutex<VecDeque<CommandLogEntry>>>,
}

impl CommandLogStore {
    pub fn insert_started(&self, entry: CommandLogEntry) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.push_back(entry);
            while guard.len() > MAX_LOG_ENTRIES {
                guard.pop_front();
            }
        }
    }

    pub fn append_line(&self, id: &str, is_stderr: bool, line: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(entry) = guard.iter_mut().rev().find(|e| e.id == id) {
                if is_stderr {
                    entry.stderr_lines.push(line.to_string());
                } else {
                    entry.stdout_lines.push(line.to_string());
                }
            }
        }
    }

    pub fn finish(&self, id: &str, exit_code: Option<i32>, duration_ms: u64, success: bool) -> Option<CommandLogEntry> {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(entry) = guard.iter_mut().rev().find(|e| e.id == id) {
                entry.exit_code = exit_code;
                entry.duration_ms = duration_ms;
                entry.status = if success {
                    "success".to_string()
                } else {
                    "error".to_string()
                };
                return Some(entry.clone());
            }
        }
        None
    }

    pub fn list(&self) -> Vec<CommandLogEntry> {
        self.inner
            .lock()
            .map(|g| g.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn clear(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.clear();
        }
    }
}

pub fn detect_git_binary() -> PathBuf {
    #[cfg(windows)]
    {
        let fallback = PathBuf::from(r"C:\Program Files\Git\cmd\git.exe");
        if which_git("git.exe") {
            return PathBuf::from("git.exe");
        }
        if fallback.exists() {
            return fallback;
        }
        PathBuf::from("git")
    }
    #[cfg(not(windows))]
    {
        PathBuf::from("git")
    }
}

#[cfg(windows)]
fn which_git(binary: &str) -> bool {
    std::env::var_os("PATH")
        .map(|paths| std::env::split_paths(&paths).any(|dir| dir.join(binary).is_file()))
        .unwrap_or(false)
}

pub fn get_git_version() -> Result<String, AppError> {
    let git_bin = detect_git_binary();
    let mut cmd = std::process::Command::new(&git_bin);
    cmd.arg("--version");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }

    let output = cmd.output().map_err(|e| {
        AppError::GitCli(format!(
            "Failed to invoke git ({}): {e}",
            git_bin.display()
        ))
    })?;

    if !output.status.success() {
        return Err(AppError::GitCli("git --version returned non-zero".to_string()));
    }

    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

pub async fn run_git_streaming(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: Option<&Path>,
    args: &[&str],
) -> Result<CommandLogEntry, AppError> {
    run_git_with_stdin(app, log_store, repo_path, args, None, &[]).await
}

pub async fn run_git_with_stdin(
    app: Option<&AppHandle>,
    log_store: &CommandLogStore,
    repo_path: Option<&Path>,
    args: &[&str],
    stdin_bytes: Option<&[u8]>,
    extra_env: &[(&str, &str)],
) -> Result<CommandLogEntry, AppError> {
    let git_bin = detect_git_binary();
    let id = Uuid::new_v4().to_string();
    let display_cmd = format!("git {}", args.join(" "));
    let started_at = Utc::now().to_rfc3339();
    let timer = Instant::now();

    let initial_entry = CommandLogEntry {
        id: id.clone(),
        repo_path: repo_path.map(normalize_display_path),
        command: display_cmd.clone(),
        args: args.iter().map(|s| (*s).to_string()).collect(),
        stdout_lines: Vec::new(),
        stderr_lines: Vec::new(),
        exit_code: None,
        duration_ms: 0,
        started_at,
        status: "running".to_string(),
    };

    log_store.insert_started(initial_entry.clone());
    if let Some(handle) = app {
        let _ = handle.emit("git:command-started", &initial_entry);
    }

    let mut cmd = Command::new(&git_bin);
    cmd.args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(if stdin_bytes.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .env("GIT_TERMINAL_PROMPT", "0");

    for (key, value) in extra_env {
        cmd.env(key, value);
    }

    if let Some(dir) = repo_path {
        cmd.current_dir(dir);
    }

    #[cfg(windows)]
    {
        cmd.creation_flags(0x0800_0000);
    }

    let mut child = cmd.spawn().map_err(|e| {
        let msg = format!("Failed to spawn `{display_cmd}`: {e}");
        log_store.append_line(&id, true, &msg);
        if let Some(finished) = log_store.finish(&id, None, timer.elapsed().as_millis() as u64, false) {
            if let Some(handle) = app {
                let _ = handle.emit("git:command-finished", &finished);
            }
        }
        AppError::GitCli(msg)
    })?;

    if let Some(bytes) = stdin_bytes {
        if let Some(mut child_stdin) = child.stdin.take() {
            child_stdin.write_all(bytes).await?;
            child_stdin.shutdown().await?;
        }
    }

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let store_out = log_store.clone();
    let id_out = id.clone();
    let app_out = app.cloned();
    let out_task = tokio::spawn(async move {
        if let Some(stream) = stdout {
            let mut reader = BufReader::new(stream).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                store_out.append_line(&id_out, false, &line);
                if let Some(ref handle) = app_out {
                    let _ = handle.emit(
                        "git:command-output",
                        CommandOutputEvent {
                            id: id_out.clone(),
                            stream: "stdout".to_string(),
                            line,
                        },
                    );
                }
            }
        }
    });

    let store_err = log_store.clone();
    let id_err = id.clone();
    let app_err = app.cloned();
    let err_task = tokio::spawn(async move {
        if let Some(stream) = stderr {
            let mut reader = BufReader::new(stream).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                store_err.append_line(&id_err, true, &line);
                if let Some(ref handle) = app_err {
                    let _ = handle.emit(
                        "git:command-output",
                        CommandOutputEvent {
                            id: id_err.clone(),
                            stream: "stderr".to_string(),
                            line,
                        },
                    );
                }
            }
        }
    });

    let status = child.wait().await?;
    let _ = tokio::join!(out_task, err_task);

    let duration_ms = timer.elapsed().as_millis() as u64;
    let exit_code = status.code();
    let success = status.success();

    let final_entry = log_store
        .finish(&id, exit_code, duration_ms, success)
        .ok_or_else(|| AppError::Internal("Missing command log entry".to_string()))?;

    if let Some(handle) = app {
        let _ = handle.emit("git:command-finished", &final_entry);
    }

    if !success {
        let detail = if final_entry.stderr_lines.is_empty() {
            final_entry.stdout_lines.join("\n")
        } else {
            final_entry.stderr_lines.join("\n")
        };
        return Err(AppError::GitCli(format!(
            "`{display_cmd}` failed (exit {:?}): {detail}",
            exit_code
        )));
    }

    Ok(final_entry)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_git_version() {
        let ver = get_git_version().expect("git version");
        assert!(ver.to_lowercase().contains("git version"));
    }

    #[tokio::test]
    async fn streaming_runner_captures_output_and_errors() {
        let store = CommandLogStore::default();
        let ok_entry = run_git_streaming(None, &store, None, &["--version"])
            .await
            .expect("git --version");
        assert_eq!(ok_entry.status, "success");
        assert!(!ok_entry.stdout_lines.is_empty());

        let err = run_git_streaming(None, &store, None, &["not-a-real-subcommand"])
            .await
            .unwrap_err();
        assert_eq!(err.code(), "GIT_CLI_ERROR");
        assert_eq!(store.list().len(), 2);
    }
}
