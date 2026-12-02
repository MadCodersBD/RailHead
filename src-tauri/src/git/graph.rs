use crate::error::AppError;
use crate::git::repository::discover_repo_root;
use git2::{DiffOptions, Oid, Repository, Sort};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const LANE_COLORS: usize = 6;
const DEFAULT_GRAPH_LIMIT: usize = 500;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitRefBadge {
    pub name: String,
    pub ref_type: String,
    pub is_current: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaneSegment {
    pub col: usize,
    pub color_idx: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub from_col: usize,
    pub to_col: usize,
    pub color_idx: usize,
    pub is_merge: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphCommitRow {
    pub oid: String,
    pub short_oid: String,
    pub parents: Vec<String>,
    pub author_name: String,
    pub author_email: String,
    pub author_time: i64,
    pub summary: String,
    pub message: String,
    pub refs: Vec<CommitRefBadge>,
    pub col: usize,
    pub color_idx: usize,
    pub lane_count: usize,
    pub incoming_lanes: Vec<LaneSegment>,
    pub outgoing_lanes: Vec<LaneSegment>,
    pub converging_edges: Vec<GraphEdge>,
    pub outgoing_edges: Vec<GraphEdge>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphQuery {
    pub branch: Option<String>,
    pub search: Option<String>,
    pub path_filter: Option<String>,
    #[serde(default)]
    pub sort_by_date: bool,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitFileChange {
    pub path: String,
    pub old_path: Option<String>,
    pub status: String,
    pub additions: usize,
    pub deletions: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetail {
    pub oid: String,
    pub short_oid: String,
    pub parents: Vec<String>,
    pub author_name: String,
    pub author_email: String,
    pub author_time: i64,
    pub committer_name: String,
    pub committer_email: String,
    pub committer_time: i64,
    pub summary: String,
    pub message: String,
    pub files: Vec<CommitFileChange>,
}

struct RawCommit {
    oid: Oid,
    parents: Vec<Oid>,
    author_name: String,
    author_email: String,
    author_time: i64,
    summary: String,
    message: String,
}

pub fn get_commit_graph(repo_path: &str, query: GraphQuery) -> Result<Vec<GraphCommitRow>, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;

    let ref_map = collect_ref_map(&repo)?;
    let mut revwalk = repo.revwalk()?;
    let sort = if query.sort_by_date {
        Sort::TIME
    } else {
        Sort::TOPOLOGICAL | Sort::TIME
    };
    revwalk.set_sorting(sort)?;

    let mut pushed_any = false;
    if let Some(ref branch_name) = query.branch {
        let trimmed = branch_name.trim();
        if !trimmed.is_empty() {
            if let Ok(obj) = repo.revparse_single(trimmed) {
                if let Ok(commit) = obj.peel_to_commit() {
                    revwalk.push(commit.id())?;
                    pushed_any = true;
                }
            }
        }
    } else {
        if let Ok(head) = repo.head() {
            if let Some(oid) = head.target() {
                revwalk.push(oid)?;
                pushed_any = true;
            }
        }
        if let Ok(refs) = repo.references() {
            for r in refs.flatten() {
                if let Some(name) = r.name() {
                    if name.starts_with("refs/heads/")
                        || name.starts_with("refs/remotes/")
                        || name.starts_with("refs/tags/")
                    {
                        if name.ends_with("/HEAD") {
                            continue;
                        }
                        if let Ok(commit) = r.peel_to_commit() {
                            let _ = revwalk.push(commit.id());
                            pushed_any = true;
                        }
                    }
                }
            }
        }
    }

    if !pushed_any {
        return Ok(Vec::new());
    }

    let search_q = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);
    let path_q = query
        .path_filter
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.replace('\\', "/"));
    let limit = query.limit.unwrap_or(DEFAULT_GRAPH_LIMIT).max(1);

    let mut commits = Vec::new();
    for oid_res in revwalk {
        let oid = oid_res?;
        let commit = repo.find_commit(oid)?;
        let message = commit.message().unwrap_or("").trim_end().to_string();
        let summary = commit.summary().unwrap_or("").to_string();
        let author = commit.author();
        let author_name = author.name().unwrap_or("Unknown").to_string();
        let author_email = author.email().unwrap_or("").to_string();
        let author_time = author.when().seconds();

        if let Some(ref q) = search_q {
            let oid_str = oid.to_string();
            let matches = summary.to_lowercase().contains(q)
                || message.to_lowercase().contains(q)
                || author_name.to_lowercase().contains(q)
                || author_email.to_lowercase().contains(q)
                || oid_str.starts_with(q);
            if !matches {
                continue;
            }
        }

        if let Some(ref p_filter) = path_q {
            if !commit_touches_path(&repo, &commit, p_filter)? {
                continue;
            }
        }

        commits.push(RawCommit {
            oid,
            parents: commit.parent_ids().collect(),
            author_name,
            author_email,
            author_time,
            summary,
            message,
        });

        if commits.len() >= limit {
            break;
        }
    }

    Ok(assign_graph_lanes(commits, &ref_map))
}

pub fn get_commit_detail(repo_path: &str, oid_str: &str) -> Result<CommitDetail, AppError> {
    let root = discover_repo_root(repo_path)?;
    let repo = Repository::open(&root)?;
    let oid = Oid::from_str(oid_str.trim())?;
    let commit = repo.find_commit(oid)?;

    let commit_tree = commit.tree()?;
    let parent_tree = if commit.parent_count() > 0 {
        Some(commit.parent(0)?.tree()?)
    } else {
        None
    };

    let mut opts = DiffOptions::new();
    opts.include_typechange(true);
    let mut diff = repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&commit_tree), Some(&mut opts))?;
    let _ = diff.find_similar(None);

    let mut files = Vec::new();
    for idx in 0..diff.deltas().len() {
        let delta = match diff.get_delta(idx) {
            Some(d) => d,
            None => continue,
        };
        let path = delta
            .new_file()
            .path()
            .or_else(|| delta.old_file().path())
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        let old_path = delta
            .old_file()
            .path()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .filter(|op| op != &path);

        let status = match delta.status() {
            git2::Delta::Added => "A",
            git2::Delta::Deleted => "D",
            git2::Delta::Modified => "M",
            git2::Delta::Renamed => "R",
            git2::Delta::Copied => "C",
            git2::Delta::Typechange => "T",
            _ => "M",
        }
        .to_string();

        let (mut additions, mut deletions) = (0usize, 0usize);
        if let Ok(Some(patch)) = git2::Patch::from_diff(&diff, idx) {
            let (_, adds, dels) = patch.line_stats()?;
            additions = adds;
            deletions = dels;
        }

        files.push(CommitFileChange {
            path,
            old_path,
            status,
            additions,
            deletions,
        });
    }

    let author = commit.author();
    let committer = commit.committer();
    let full_oid = commit.id().to_string();
    let short_oid = full_oid.chars().take(7).collect();

    Ok(CommitDetail {
        oid: full_oid,
        short_oid,
        parents: commit.parent_ids().map(|id| id.to_string()).collect(),
        author_name: author.name().unwrap_or("Unknown").to_string(),
        author_email: author.email().unwrap_or("").to_string(),
        author_time: author.when().seconds(),
        committer_name: committer.name().unwrap_or("Unknown").to_string(),
        committer_email: committer.email().unwrap_or("").to_string(),
        committer_time: committer.when().seconds(),
        summary: commit.summary().unwrap_or("").to_string(),
        message: commit.message().unwrap_or("").trim_end().to_string(),
        files,
    })
}

fn commit_touches_path(
    repo: &Repository,
    commit: &git2::Commit<'_>,
    path_filter: &str,
) -> Result<bool, AppError> {
    let tree = commit.tree()?;
    let parent_tree = if commit.parent_count() > 0 {
        Some(commit.parent(0)?.tree()?)
    } else {
        None
    };
    let mut opts = DiffOptions::new();
    opts.pathspec(path_filter);
    let diff = repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), Some(&mut opts))?;
    Ok(diff.deltas().len() > 0)
}

fn collect_ref_map(repo: &Repository) -> Result<HashMap<Oid, Vec<CommitRefBadge>>, AppError> {
    let mut map: HashMap<Oid, Vec<CommitRefBadge>> = HashMap::new();

    let head_branch = repo
        .head()
        .ok()
        .filter(|_h| !repo.head_detached().unwrap_or(false))
        .and_then(|h| h.shorthand().map(ToString::to_string));

    if repo.head_detached().unwrap_or(false) {
        if let Ok(head) = repo.head() {
            if let Some(oid) = head.target() {
                map.entry(oid).or_default().push(CommitRefBadge {
                    name: "HEAD".to_string(),
                    ref_type: "head".to_string(),
                    is_current: true,
                });
            }
        }
    }

    if let Ok(branches) = repo.branches(None) {
        for item in branches.flatten() {
            let (branch, btype) = item;
            let name = match branch.name().ok().flatten() {
                Some(n) => n.to_string(),
                None => continue,
            };
            if name.ends_with("/HEAD") {
                continue;
            }
            if let Some(oid) = branch.get().target() {
                let is_current = match btype {
                    git2::BranchType::Local => head_branch.as_deref() == Some(name.as_str()),
                    git2::BranchType::Remote => false,
                };
                map.entry(oid).or_default().push(CommitRefBadge {
                    name,
                    ref_type: match btype {
                        git2::BranchType::Local => "local".to_string(),
                        git2::BranchType::Remote => "remote".to_string(),
                    },
                    is_current,
                });
            }
        }
    }

    if let Ok(tag_names) = repo.tag_names(None) {
        for tag_name in tag_names.iter().flatten() {
            let full = format!("refs/tags/{tag_name}");
            if let Ok(reference) = repo.find_reference(&full) {
                if let Ok(commit) = reference.peel_to_commit() {
                    map.entry(commit.id()).or_default().push(CommitRefBadge {
                        name: tag_name.to_string(),
                        ref_type: "tag".to_string(),
                        is_current: false,
                    });
                }
            }
        }
    }

    for badges in map.values_mut() {
        badges.sort_by(|a, b| b.is_current.cmp(&a.is_current).then_with(|| a.name.cmp(&b.name)));
    }

    Ok(map)
}

fn assign_graph_lanes(
    commits: Vec<RawCommit>,
    ref_map: &HashMap<Oid, Vec<CommitRefBadge>>,
) -> Vec<GraphCommitRow> {
    let mut visible_oids: HashSet<Oid> = HashSet::with_capacity(commits.len());
    for c in &commits {
        visible_oids.insert(c.oid);
    }
    let mut lanes: Vec<Option<(Oid, usize)>> = Vec::with_capacity(16);
    let mut matching_cols: Vec<usize> = Vec::with_capacity(8);
    let mut visible_parents: Vec<Oid> = Vec::with_capacity(4);
    let mut next_color: usize = 0;

    let alloc_color = |color_counter: &mut usize| -> usize {
        let c = *color_counter % LANE_COLORS;
        *color_counter = color_counter.wrapping_add(1);
        c
    };

    let mut rows = Vec::with_capacity(commits.len());

    for raw in commits {
        let incoming_lanes: Vec<LaneSegment> = lanes
            .iter()
            .enumerate()
            .filter_map(|(col, slot)| {
                slot.map(|(_, color_idx)| LaneSegment { col, color_idx })
            })
            .collect();

        matching_cols.clear();
        for (i, slot) in lanes.iter().enumerate() {
            if matches!(slot, Some((expected, _)) if *expected == raw.oid) {
                matching_cols.push(i);
            }
        }

        let mut converging_edges = Vec::new();
        let (col, color_idx) = if let Some(&primary) = matching_cols.first() {
            let primary_color = lanes[primary].map(|(_, c)| c).unwrap_or(0);
            for &extra in matching_cols.iter().skip(1) {
                let extra_color = lanes[extra].map(|(_, c)| c).unwrap_or(primary_color);
                converging_edges.push(GraphEdge {
                    from_col: extra,
                    to_col: primary,
                    color_idx: extra_color,
                    is_merge: false,
                });
                lanes[extra] = None;
            }
            (primary, primary_color)
        } else {
            let slot_idx = if let Some(free) = lanes.iter().position(Option::is_none) {
                free
            } else {
                lanes.push(None);
                lanes.len() - 1
            };
            let c = alloc_color(&mut next_color);
            lanes[slot_idx] = Some((raw.oid, c));
            (slot_idx, c)
        };

        let mut outgoing_edges = Vec::new();
        visible_parents.clear();
        for &pid in &raw.parents {
            if visible_oids.contains(&pid) {
                visible_parents.push(pid);
            }
        }

        if visible_parents.is_empty() {
            lanes[col] = None;
        } else {
            let p0 = visible_parents[0];
            if let Some(existing) = lanes
                .iter()
                .enumerate()
                .position(|(i, slot)| i != col && matches!(slot, Some((id, _)) if *id == p0))
            {
                lanes[col] = None;
                outgoing_edges.push(GraphEdge {
                    from_col: col,
                    to_col: existing,
                    color_idx,
                    is_merge: false,
                });
            } else {
                lanes[col] = Some((p0, color_idx));
                outgoing_edges.push(GraphEdge {
                    from_col: col,
                    to_col: col,
                    color_idx,
                    is_merge: false,
                });
            }

            for &merge_parent in visible_parents.iter().skip(1) {
                if let Some(existing) = lanes
                    .iter()
                    .position(|slot| matches!(slot, Some((id, _)) if *id == merge_parent))
                {
                    let target_color = lanes[existing].map(|(_, c)| c).unwrap_or(color_idx);
                    outgoing_edges.push(GraphEdge {
                        from_col: col,
                        to_col: existing,
                        color_idx: target_color,
                        is_merge: true,
                    });
                } else {
                    let target_col = if let Some(free) = lanes.iter().position(Option::is_none) {
                        free
                    } else {
                        lanes.push(None);
                        lanes.len() - 1
                    };
                    let merge_color = alloc_color(&mut next_color);
                    lanes[target_col] = Some((merge_parent, merge_color));
                    outgoing_edges.push(GraphEdge {
                        from_col: col,
                        to_col: target_col,
                        color_idx: merge_color,
                        is_merge: true,
                    });
                }
            }
        }

        while matches!(lanes.last(), Some(None)) {
            lanes.pop();
        }

        let outgoing_lanes: Vec<LaneSegment> = lanes
            .iter()
            .enumerate()
            .filter_map(|(c_idx, slot)| {
                slot.map(|(_, clr)| LaneSegment {
                    col: c_idx,
                    color_idx: clr,
                })
            })
            .collect();

        let max_col = incoming_lanes
            .iter()
            .map(|l| l.col)
            .chain(outgoing_lanes.iter().map(|l| l.col))
            .chain(std::iter::once(col))
            .max()
            .unwrap_or(0);

        let full_oid = raw.oid.to_string();
        let short_oid = full_oid.chars().take(7).collect();

        rows.push(GraphCommitRow {
            oid: full_oid,
            short_oid,
            parents: raw.parents.into_iter().map(|p| p.to_string()).collect(),
            author_name: raw.author_name,
            author_email: raw.author_email,
            author_time: raw.author_time,
            summary: raw.summary,
            message: raw.message,
            refs: ref_map.get(&raw.oid).cloned().unwrap_or_default(),
            col,
            color_idx,
            lane_count: max_col + 1,
            incoming_lanes,
            outgoing_lanes,
            converging_edges,
            outgoing_edges,
        });
    }

    rows
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::repository::init_repository;
    use git2::Signature;
    use std::path::Path;
    use tempfile::TempDir;

    fn make_commit(
        repo: &Repository,
        file: &str,
        content: &str,
        msg: &str,
        parents: &[&git2::Commit<'_>],
        update_ref: Option<&str>,
    ) -> Oid {
        let workdir = repo.workdir().expect("workdir");
        let mut index = repo.index().expect("index");
        if let Some(parent) = parents.first() {
            let parent_tree = parent.tree().expect("parent tree");
            index.read_tree(&parent_tree).expect("read parent tree");
        }
        std::fs::write(workdir.join(file), content).expect("write");
        index.add_path(Path::new(file)).expect("add");
        index.write().expect("write idx");
        let tree_id = index.write_tree().expect("write tree");
        let tree = repo.find_tree(tree_id).expect("tree");
        let sig = Signature::now("Railhead", "dev@railhead.dev").expect("sig");
        repo.commit(update_ref, &sig, &sig, msg, &tree, parents)
            .expect("commit")
    }

    #[test]
    fn unborn_repo_returns_empty_graph() {
        let dir = TempDir::new().expect("temp");
        let path_str = dir.path().to_string_lossy().to_string();
        init_repository(&path_str, Some("main")).expect("init");

        let rows = get_commit_graph(&path_str, GraphQuery::default()).expect("graph");
        assert!(rows.is_empty());
    }

    #[test]
    fn branch_merge_and_search_produce_valid_lanes_and_details() {
        let dir = TempDir::new().expect("temp");
        let path_str = dir.path().to_string_lossy().to_string();
        init_repository(&path_str, Some("main")).expect("init");
        let repo = Repository::open(dir.path()).expect("open");

        let c1 = make_commit(&repo, "a.txt", "1\n", "feat: root", &[], Some("HEAD"));
        let c1_obj = repo.find_commit(c1).expect("c1");

        // Feature branch commit
        repo.branch("feat/ui", &c1_obj, false).expect("branch");
        let c2 = make_commit(
            &repo,
            "b.txt",
            "2\n",
            "feat: branch work",
            &[&c1_obj],
            Some("refs/heads/feat/ui"),
        );
        let c2_obj = repo.find_commit(c2).expect("c2");

        // Main commit
        let c3 = make_commit(&repo, "a.txt", "1\n3\n", "fix: main update", &[&c1_obj], Some("HEAD"));
        let c3_obj = repo.find_commit(c3).expect("c3");

        // Merge feat/ui into main
        let merge_oid = make_commit(
            &repo,
            "c.txt",
            "merged\n",
            "merge: combine feat/ui",
            &[&c3_obj, &c2_obj],
            Some("HEAD"),
        );

        let rows = get_commit_graph(&path_str, GraphQuery::default()).expect("graph");
        assert_eq!(rows.len(), 4);
        assert_eq!(rows[0].oid, merge_oid.to_string());
        assert_eq!(rows[0].parents.len(), 2);
        assert!(rows[0].outgoing_edges.iter().any(|e| e.is_merge));
        assert!(rows[0].refs.iter().any(|r| r.name == "main" && r.is_current));

        // Search filter
        let filtered = get_commit_graph(
            &path_str,
            GraphQuery {
                search: Some("branch work".to_string()),
                ..Default::default()
            },
        )
        .expect("filtered");
        assert_eq!(filtered.len(), 1);
        assert_eq!(filtered[0].oid, c2.to_string());

        // Commit detail
        let detail = get_commit_detail(&path_str, &c3.to_string()).expect("detail");
        assert_eq!(detail.files.len(), 1);
        assert_eq!(detail.files[0].path, "a.txt");
        assert_eq!(detail.files[0].additions, 1);
    }

    #[test]
    fn perf_assign_graph_lanes_50k_commits() {
        let count = 50_000usize;
        let oids: Vec<Oid> = (0..count)
            .map(|i| {
                let mut raw = [0u8; 20];
                raw[..8].copy_from_slice(&(i as u64 + 1).to_be_bytes());
                Oid::from_bytes(&raw).expect("oid")
            })
            .collect();

        // Build 50k commits in topo order (index 0 = newest, index count-1 = root) with periodic branches & merges.
        let mut commits = Vec::with_capacity(count);
        for i in 0..count {
            let mut parents = Vec::new();
            if i + 1 < count {
                parents.push(oids[i + 1]);
            }
            if i % 25 == 0 && i + 5 < count {
                parents.push(oids[i + 5]);
            }
            commits.push(RawCommit {
                oid: oids[i],
                parents,
                author_name: "Perf".to_string(),
                author_email: "perf@railhead.dev".to_string(),
                author_time: 1_700_000_000 + (count - i) as i64,
                summary: format!("commit {i}"),
                message: format!("commit {i}"),
            });
        }

        let start = std::time::Instant::now();
        let rows = assign_graph_lanes(commits, &HashMap::new());
        let elapsed = start.elapsed();

        assert_eq!(rows.len(), count);
        let max_lane_count = rows.iter().map(|r| r.lane_count).max().unwrap_or(0);
        assert!(max_lane_count > 1 && max_lane_count < 32);
        assert!(
            elapsed.as_secs_f64() < 5.0,
            "50k commit lane layout took {:?}",
            elapsed
        );
    }
}
