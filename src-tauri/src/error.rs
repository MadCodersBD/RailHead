use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("Git error: {0}")]
    Git2(#[from] git2::Error),

    #[error("Git CLI error: {0}")]
    GitCli(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Not a Git repository: {0}")]
    NotARepository(String),

    #[error("Invalid path: {0}")]
    InvalidPath(String),

    #[error("Watcher error: {0}")]
    Watcher(String),

    #[error("Internal error: {0}")]
    Internal(String),
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SerializedError {
    code: String,
    message: String,
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Git2(_) => "GIT2_ERROR",
            Self::GitCli(_) => "GIT_CLI_ERROR",
            Self::Io(_) => "IO_ERROR",
            Self::NotARepository(_) => "NOT_A_REPOSITORY",
            Self::InvalidPath(_) => "INVALID_PATH",
            Self::Watcher(_) => "WATCHER_ERROR",
            Self::Internal(_) => "INTERNAL_ERROR",
        }
    }
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        SerializedError {
            code: self.code().to_string(),
            message: self.to_string(),
        }
        .serialize(serializer)
    }
}
