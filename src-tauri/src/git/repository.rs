use crate::error::AppError;
use git2::{BranchType, ErrorCode, Repository, RepositoryInitOptions, RepositoryState, Status, StatusOptions};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchInfo {
    pub name: String,
    pub is_head: bool,
    pub is_remote: bool,
    pub upstream: Option<String>,
    pub ahead: usize,
    pub behind: usize,
    pub target_oid: Option<String>,
    /// Committer time of the tip commit, in seconds since the Unix epoch.
    pub last_commit_time: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TagInfo {
    pub name: String,
    pub target_oid: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StashInfo {
    pub index: usize,
    pub message: String,
    pub oid: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteInfo {
    pub name: String,
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeInfo {
    pub name: String,
    pub path: String,
    pub is_main: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoSummary {
    pub path: String,
    pub name: String,
    pub head_branch: Option<String>,
    pub head_oid: Option<String>,
    pub is_detached: bool,
    pub is_bare: bool,
    pub ahead: usize,
    pub behind: usize,
    pub changed_count: usize,
    pub staged_count: usize,
    pub unstaged_count: usize,
    pub untracked_count: usize,
    pub conflicted_count: usize,
    pub in_progress_state: Option<String>,
    pub local_branches: Vec<BranchInfo>,
    pub remote_branches: Vec<BranchInfo>,
    pub tags: Vec<TagInfo>,
    pub stashes: Vec<StashInfo>,
    pub remotes: Vec<RemoteInfo>,
    pub worktrees: Vec<WorktreeInfo>,
}

pub fn normalize_display_path(path: &Path) -> String {
    let raw = path.to_string_lossy().to_string();
    #[cfg(windows)]
    {
        raw.strip_prefix(r"\\?\")
            .unwrap_or(&raw)
            .replace('\\', "/")
    }
    #[cfg(not(windows))]
    {
        raw
    }
}

pub fn discover_repo_root(path: &str) -> Result<PathBuf, AppError> {
    let input = Path::new(path);
    if !input.exists() {
        return Err(AppError::InvalidPath(format!(
            "Path does not exist: {path}"
        )));
    }

    let repo = Repository::discover(input)
        .map_err(|_| AppError::NotARepository(path.to_string()))?;

    let root = repo
        .workdir()
        .unwrap_or_else(|| repo.path())
        .canonicalize()
        .unwrap_or_else(|_| repo.workdir().unwrap_or_else(|| repo.path()).to_path_buf());

    Ok(root)
}

pub fn init_repository(path: &str, initial_branch: Option<&str>) -> Result<RepoSummary, AppError> {
    let target = Path::new(path);
    if !target.exists() {
        std::fs::create_dir_all(target)?;
    }

    let branch = initial_branch
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("main");

    let mut opts = RepositoryInitOptions::new();
    opts.initial_head(branch);
    Repository::init_opts(target, &opts)?;

    get_repo_summary(path)
}

pub fn get_repo_summary(path: &str) -> Result<RepoSummary, AppError> {
    let root = discover_repo_root(path)?;
    let mut repo = Repository::open(&root)?;
    let display_path = normalize_display_path(&root);
    let name = root
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| display_path.clone());

    let is_bare = repo.is_bare();
    let is_detached = repo.head_detached().unwrap_or(false);
    let (head_branch, head_oid) = resolve_head(&repo, is_detached)?;

    let (staged_count, unstaged_count, untracked_count, conflicted_count, changed_count) =
        if is_bare {
            (0, 0, 0, 0, 0)
        } else {
            collect_status_counts(&repo)?
        };

    let in_progress_state = match repo.state() {
        RepositoryState::Clean => None,
        RepositoryState::Merge => Some("Merge".to_string()),
        RepositoryState::Revert | RepositoryState::RevertSequence => Some("Revert".to_string()),
        RepositoryState::CherryPick | RepositoryState::CherryPickSequence => {
            Some("CherryPick".to_string())
        }
        RepositoryState::Bisect => Some("Bisect".to_string()),
        RepositoryState::Rebase
        | RepositoryState::RebaseInteractive
        | RepositoryState::RebaseMerge => Some("Rebase".to_string()),
        RepositoryState::ApplyMailbox | RepositoryState::ApplyMailboxOrRebase => {
            Some("ApplyMailbox".to_string())
        }
    };

    let (local_branches, remote_branches, ahead, behind) = collect_branches(&repo)?;
    let tags = collect_tags(&repo)?;
    let remotes = collect_remotes(&repo)?;
    let worktrees = collect_worktrees(&repo, &display_path, &name);
    let stashes = collect_stashes(&mut repo)?;

    Ok(RepoSummary {
        path: display_path,
        name,
        head_branch,
        head_oid,
        is_detached,
        is_bare,
        ahead,
        behind,
        changed_count,
        staged_count,
        unstaged_count,
        untracked_count,
        conflicted_count,
        in_progress_state,
        local_branches,
        remote_branches,
        tags,
        stashes,
        remotes,
        worktrees,
    })
}

fn resolve_head(repo: &Repository, is_detached: bool) -> Result<(Option<String>, Option<String>), AppError> {
    match repo.head() {
        Ok(head) => {
            let oid = head.target().map(|id| id.to_string());
            let branch = if is_detached {
                None
            } else {
                head.shorthand().map(ToString::to_string)
            };
            Ok((branch, oid))
        }
        Err(err) if err.code() == ErrorCode::UnbornBranch => {
            let branch = repo
                .find_reference("HEAD")
                .ok()
                .and_then(|r| r.symbolic_target().map(ToString::to_string))
                .map(|target| target.trim_start_matches("refs/heads/").to_string());
            Ok((branch, None))
        }
        Err(err) => Err(AppError::Git2(err)),
    }
}

fn collect_status_counts(repo: &Repository) -> Result<(usize, usize, usize, usize, usize), AppError> {
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .exclude_submodules(true);

    let statuses = repo.statuses(Some(&mut opts))?;
    let mut staged = 0usize;
    let mut unstaged = 0usize;
    let mut untracked = 0usize;
    let mut conflicted = 0usize;
    let mut changed = 0usize;

    let staged_mask = Status::INDEX_NEW
        | Status::INDEX_MODIFIED
        | Status::INDEX_DELETED
        | Status::INDEX_RENAMED
        | Status::INDEX_TYPECHANGE;
    let unstaged_mask =
        Status::WT_MODIFIED | Status::WT_DELETED | Status::WT_RENAMED | Status::WT_TYPECHANGE;

    for entry in statuses.iter() {
        let s = entry.status();
        if s.is_ignored() || s == Status::CURRENT {
            continue;
        }
        changed += 1;
        if s.intersects(Status::CONFLICTED) {
            conflicted += 1;
        }
        if s.intersects(staged_mask) {
            staged += 1;
        }
        if s.intersects(unstaged_mask) {
            unstaged += 1;
        }
        if s.intersects(Status::WT_NEW) {
            untracked += 1;
        }
    }

    Ok((staged, unstaged, untracked, conflicted, changed))
}

fn collect_branches(
    repo: &Repository,
) -> Result<(Vec<BranchInfo>, Vec<BranchInfo>, usize, usize), AppError> {
    let mut local = Vec::new();
    let mut remote = Vec::new();
    let mut head_ahead = 0usize;
    let mut head_behind = 0usize;

    let branches = repo.branches(None)?;
    for item in branches {
        let (branch, btype) = item?;
        let name = branch.name()?.unwrap_or("<invalid-utf8>").to_string();
        let is_head = branch.is_head();
        let target_oid = branch.get().target().map(|id| id.to_string());
        let last_commit_time = branch.get().peel_to_commit().ok().map(|c| c.time().seconds());

        match btype {
            BranchType::Local => {
                let mut upstream_name = None;
                let mut ahead = 0usize;
                let mut behind = 0usize;

                if let Ok(upstream) = branch.upstream() {
                    upstream_name = upstream.name().ok().flatten().map(ToString::to_string);
                    if let (Some(local_oid), Some(up_oid)) =
                        (branch.get().target(), upstream.get().target())
                    {
                        if let Ok((a, b)) = repo.graph_ahead_behind(local_oid, up_oid) {
                            ahead = a;
                            behind = b;
                        }
                    }
                }

                if is_head {
                    head_ahead = ahead;
                    head_behind = behind;
                }

                local.push(BranchInfo {
                    name,
                    is_head,
                    is_remote: false,
                    upstream: upstream_name,
                    ahead,
                    behind,
                    target_oid,
                    last_commit_time,
                });
            }
            BranchType::Remote => {
                if name.ends_with("/HEAD") {
                    continue;
                }
                remote.push(BranchInfo {
                    name,
                    is_head: false,
                    is_remote: true,
                    upstream: None,
                    ahead: 0,
                    behind: 0,
                    target_oid,
                    last_commit_time,
                });
            }
        }
    }

    local.sort_by(|a, b| b.is_head.cmp(&a.is_head).then_with(|| a.name.cmp(&b.name)));
    remote.sort_by(|a, b| a.name.cmp(&b.name));

    Ok((local, remote, head_ahead, head_behind))
}

fn collect_tags(repo: &Repository) -> Result<Vec<TagInfo>, AppError> {
    let names = repo.tag_names(None)?;
    let mut tags = Vec::new();

    for name in names.iter().flatten() {
        let refname = format!("refs/tags/{name}");
        if let Ok(reference) = repo.find_reference(&refname) {
            let target_oid = reference
                .peel(git2::ObjectType::Commit)
                .ok()
                .map(|obj| obj.id().to_string())
                .or_else(|| reference.target().map(|id| id.to_string()));
            let message = reference
                .peel_to_tag()
                .ok()
                .and_then(|t| t.message().map(|m| m.trim().to_string()))
                .filter(|m| !m.is_empty());

            tags.push(TagInfo {
                name: name.to_string(),
                target_oid,
                message,
            });
        }
    }

    tags.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(tags)
}

fn collect_remotes(repo: &Repository) -> Result<Vec<RemoteInfo>, AppError> {
    let names = repo.remotes()?;
    let mut remotes = Vec::new();

    for name in names.iter().flatten() {
        let url = repo
            .find_remote(name)
            .ok()
            .and_then(|r| r.url().map(ToString::to_string));
        remotes.push(RemoteInfo {
            name: name.to_string(),
            url,
        });
    }

    remotes.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(remotes)
}

fn collect_worktrees(repo: &Repository, main_path: &str, main_name: &str) -> Vec<WorktreeInfo> {
    let mut worktrees = vec![WorktreeInfo {
        name: main_name.to_string(),
        path: main_path.to_string(),
        is_main: true,
    }];

    if let Ok(names) = repo.worktrees() {
        for name in names.iter().flatten() {
            if let Ok(wt) = repo.find_worktree(name) {
                worktrees.push(WorktreeInfo {
                    name: name.to_string(),
                    path: normalize_display_path(wt.path()),
                    is_main: false,
                });
            }
        }
    }

    worktrees
}

fn collect_stashes(repo: &mut Repository) -> Result<Vec<StashInfo>, AppError> {
    let mut stashes = Vec::new();
    repo.stash_foreach(|index, message, oid| {
        stashes.push(StashInfo {
            index,
            message: message.to_string(),
            oid: oid.to_string(),
        });
        true
    })?;
    Ok(stashes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use git2::Signature;
    use tempfile::TempDir;

    #[test]
    fn init_repository_creates_main_branch_and_summary() {
        let dir = TempDir::new().expect("temp dir");
        let path_str = dir.path().to_string_lossy().to_string();

        let summary = init_repository(&path_str, Some("main")).expect("init repo");
        assert_eq!(summary.head_branch.as_deref(), Some("main"));
        assert!(summary.head_oid.is_none());
        assert_eq!(summary.changed_count, 0);
        assert!(!summary.is_bare);
    }

    #[test]
    fn summary_tracks_status_commits_branches_and_tags() {
        let dir = TempDir::new().expect("temp dir");
        let path_str = dir.path().to_string_lossy().to_string();
        init_repository(&path_str, Some("main")).expect("init repo");

        // Create an untracked file
        let file_path = dir.path().join("hello.txt");
        std::fs::write(&file_path, "hello railhead\n").expect("write file");

        let s1 = get_repo_summary(&path_str).expect("summary 1");
        assert_eq!(s1.untracked_count, 1);
        assert_eq!(s1.changed_count, 1);

        // Stage and commit via git2
        let repo = Repository::open(dir.path()).expect("open");
        let mut index = repo.index().expect("index");
        index.add_path(Path::new("hello.txt")).expect("add");
        index.write().expect("write index");
        let tree_id = index.write_tree().expect("write tree");
        let tree = repo.find_tree(tree_id).expect("find tree");
        let sig = Signature::now("Railhead Test", "test@railhead.dev").expect("sig");
        let commit_oid = repo
            .commit(Some("HEAD"), &sig, &sig, "feat: initial commit", &tree, &[])
            .expect("commit");
        let commit_obj = repo.find_object(commit_oid, None).expect("find obj");

        // Create branch & tag
        let commit = repo.find_commit(commit_oid).expect("find commit");
        repo.branch("feat/graph", &commit, false).expect("branch");
        repo.tag("v0.1.0", &commit_obj, &sig, "Initial release", false)
            .expect("tag");

        let s2 = get_repo_summary(&path_str).expect("summary 2");
        assert_eq!(s2.head_branch.as_deref(), Some("main"));
        assert_eq!(s2.head_oid.as_deref(), Some(commit_oid.to_string().as_str()));
        assert_eq!(s2.changed_count, 0);
        assert_eq!(s2.local_branches.len(), 2);
        assert_eq!(s2.tags.len(), 1);
        assert_eq!(s2.tags[0].name, "v0.1.0");
        assert_eq!(s2.tags[0].message.as_deref(), Some("Initial release"));
    }

    #[test]
    fn non_repo_path_returns_not_a_repository() {
        let dir = TempDir::new().expect("temp dir");
        let err = get_repo_summary(&dir.path().to_string_lossy()).unwrap_err();
        assert_eq!(err.code(), "NOT_A_REPOSITORY");
    }
}
