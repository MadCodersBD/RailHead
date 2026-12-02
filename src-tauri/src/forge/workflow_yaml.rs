use crate::error::AppError;
use crate::forge::{LocalWorkflowFile, WorkflowDispatchInput, WorkflowJobNode, WorkflowTemplate};
use git2::Repository;
use serde_yaml::{Mapping, Value};
use std::fs;
use std::path::Path;

pub fn list_local_workflows(repo_path: &str) -> Result<Vec<LocalWorkflowFile>, AppError> {
    let workflows_dir = Path::new(repo_path).join(".github").join("workflows");
    if !workflows_dir.is_dir() {
        return Ok(Vec::new());
    }

    let mut files = Vec::new();
    for entry in fs::read_dir(&workflows_dir)? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase());
        if !matches!(ext.as_deref(), Some("yml") | Some("yaml")) {
            continue;
        }
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("workflow.yml")
            .to_string();
        let raw_yaml = fs::read_to_string(&path)?;
        let parsed = parse_workflow_yaml(&file_name, &path.to_string_lossy(), &raw_yaml)?;
        files.push(parsed);
    }

    files.sort_by(|a, b| a.file_name.cmp(&b.file_name));
    Ok(files)
}

pub fn parse_workflow_yaml(
    file_name: &str,
    full_path: &str,
    raw_yaml: &str,
) -> Result<LocalWorkflowFile, AppError> {
    let doc: Value = serde_yaml::from_str(raw_yaml)
        .map_err(|e| AppError::Yaml(format!("Failed to parse {file_name}: {e}")))?;

    let root = doc.as_mapping();
    let name = root
        .and_then(|m| get_map_str(m, "name"))
        .unwrap_or_else(|| file_name.to_string());

    let (triggers, has_workflow_dispatch, dispatch_inputs) = extract_triggers(root);
    let jobs = extract_jobs(root);

    Ok(LocalWorkflowFile {
        file_name: file_name.to_string(),
        path: full_path.to_string(),
        name,
        triggers,
        has_workflow_dispatch,
        dispatch_inputs,
        jobs,
        raw_yaml: raw_yaml.to_string(),
    })
}

fn get_map_value<'a>(map: &'a Mapping, key: &str) -> Option<&'a Value> {
    for (k, v) in map {
        if let Some(s) = k.as_str() {
            if s == key {
                return Some(v);
            }
        } else if key == "on" && k.as_bool() == Some(true) {
            // YAML 1.1 treats unquoted `on` as boolean true.
            return Some(v);
        }
    }
    None
}

fn get_map_str(map: &Mapping, key: &str) -> Option<String> {
    get_map_value(map, key).and_then(value_to_string)
}

fn value_to_string(v: &Value) -> Option<String> {
    match v {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    }
}

fn extract_triggers(
    root: Option<&Mapping>,
) -> (Vec<String>, bool, Vec<WorkflowDispatchInput>) {
    let Some(root_map) = root else {
        return (Vec::new(), false, Vec::new());
    };
    let Some(on_val) = get_map_value(root_map, "on") else {
        return (Vec::new(), false, Vec::new());
    };

    let mut triggers = Vec::new();
    let mut has_dispatch = false;
    let mut inputs = Vec::new();

    match on_val {
        Value::String(s) => {
            if s == "workflow_dispatch" {
                has_dispatch = true;
            }
            triggers.push(s.clone());
        }
        Value::Sequence(seq) => {
            for item in seq {
                if let Some(s) = item.as_str() {
                    if s == "workflow_dispatch" {
                        has_dispatch = true;
                    }
                    triggers.push(s.to_string());
                }
            }
        }
        Value::Mapping(map) => {
            for (k, v) in map {
                if let Some(trigger_name) = k.as_str() {
                    triggers.push(trigger_name.to_string());
                    if trigger_name == "workflow_dispatch" {
                        has_dispatch = true;
                        inputs = extract_dispatch_inputs(v);
                    }
                }
            }
        }
        _ => {}
    }

    (triggers, has_dispatch, inputs)
}

fn extract_dispatch_inputs(dispatch_val: &Value) -> Vec<WorkflowDispatchInput> {
    let Some(dispatch_map) = dispatch_val.as_mapping() else {
        return Vec::new();
    };
    let Some(inputs_map) = get_map_value(dispatch_map, "inputs").and_then(Value::as_mapping) else {
        return Vec::new();
    };

    let mut inputs = Vec::new();
    for (k, v) in inputs_map {
        let Some(input_name) = k.as_str() else {
            continue;
        };
        let Some(def_map) = v.as_mapping() else {
            inputs.push(WorkflowDispatchInput {
                name: input_name.to_string(),
                description: None,
                required: false,
                default_value: None,
                input_type: "string".to_string(),
                options: Vec::new(),
            });
            continue;
        };

        let description = get_map_str(def_map, "description");
        let required = get_map_value(def_map, "required")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let default_value = get_map_value(def_map, "default").and_then(value_to_string);
        let input_type = get_map_str(def_map, "type").unwrap_or_else(|| "string".to_string());
        let options = get_map_value(def_map, "options")
            .and_then(Value::as_sequence)
            .map(|seq| {
                seq.iter()
                    .filter_map(value_to_string)
                    .collect::<Vec<String>>()
            })
            .unwrap_or_default();

        inputs.push(WorkflowDispatchInput {
            name: input_name.to_string(),
            description,
            required,
            default_value,
            input_type,
            options,
        });
    }

    inputs
}

fn extract_jobs(root: Option<&Mapping>) -> Vec<WorkflowJobNode> {
    let Some(root_map) = root else {
        return Vec::new();
    };
    let Some(jobs_map) = get_map_value(root_map, "jobs").and_then(Value::as_mapping) else {
        return Vec::new();
    };

    let mut jobs = Vec::new();
    for (k, v) in jobs_map {
        let Some(job_id) = k.as_str() else {
            continue;
        };
        let Some(job_map) = v.as_mapping() else {
            continue;
        };
        let name = get_map_str(job_map, "name").unwrap_or_else(|| job_id.to_string());
        let runs_on = get_map_str(job_map, "runs-on");
        let needs = match get_map_value(job_map, "needs") {
            Some(Value::String(s)) => vec![s.clone()],
            Some(Value::Sequence(seq)) => seq.iter().filter_map(value_to_string).collect(),
            _ => Vec::new(),
        };
        let step_count = get_map_value(job_map, "steps")
            .and_then(Value::as_sequence)
            .map(Vec::len)
            .unwrap_or(0);

        jobs.push(WorkflowJobNode {
            id: job_id.to_string(),
            name,
            runs_on,
            needs,
            step_count,
        });
    }

    jobs
}

pub fn save_local_workflow(
    repo_path: &str,
    file_name: &str,
    content: &str,
) -> Result<LocalWorkflowFile, AppError> {
    let trimmed = file_name.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
    {
        return Err(AppError::InvalidPath(format!(
            "Invalid workflow filename: {trimmed}"
        )));
    }
    if !(trimmed.ends_with(".yml") || trimmed.ends_with(".yaml")) {
        return Err(AppError::InvalidPath(
            "Workflow filename must end with .yml or .yaml".to_string(),
        ));
    }

    // Validate YAML syntax before writing to disk.
    let workflows_dir = Path::new(repo_path).join(".github").join("workflows");
    let target_path = workflows_dir.join(trimmed);
    let parsed = parse_workflow_yaml(trimmed, &target_path.to_string_lossy(), content)?;

    fs::create_dir_all(&workflows_dir)?;
    fs::write(&target_path, content)?;
    Ok(parsed)
}

pub fn get_workflow_templates() -> Vec<WorkflowTemplate> {
    vec![
        WorkflowTemplate {
            id: "rust-ci".to_string(),
            label: "Rust CI (Check, Test & Clippy)".to_string(),
            file_name: "rust-ci.yml".to_string(),
            description: "Runs cargo check, clippy, and test on push & pull requests.".to_string(),
            content: r#"name: Rust CI

on:
  push:
    branches: [ main ]
  pull_request:
    branches: [ main ]
  workflow_dispatch:

jobs:
  test:
    name: Build & Test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
        with:
          components: clippy
      - run: cargo clippy --all-targets -- -D warnings
      - run: cargo test
"#
            .to_string(),
        },
        WorkflowTemplate {
            id: "node-ci".to_string(),
            label: "Node.js / TypeScript CI".to_string(),
            file_name: "node-ci.yml".to_string(),
            description: "Installs dependencies, typechecks, tests, and builds.".to_string(),
            content: r#"name: Node CI

on:
  push:
    branches: [ main ]
  pull_request:
    branches: [ main ]
  workflow_dispatch:

jobs:
  build:
    name: Typecheck & Test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
          cache: npm
      - run: npm ci
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
"#
            .to_string(),
        },
        WorkflowTemplate {
            id: "python-ci".to_string(),
            label: "Python CI (pytest & ruff)".to_string(),
            file_name: "python-ci.yml".to_string(),
            description: "Runs ruff lint and pytest on Python 3.12.".to_string(),
            content: r#"name: Python CI

on:
  push:
    branches: [ main ]
  pull_request:
    branches: [ main ]
  workflow_dispatch:

jobs:
  test:
    name: Lint & Pytest
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - run: pip install pytest ruff
      - run: ruff check .
      - run: pytest
"#
            .to_string(),
        },
        WorkflowTemplate {
            id: "docker-ghcr".to_string(),
            label: "Docker Build & Push (GHCR)".to_string(),
            file_name: "docker-ghcr.yml".to_string(),
            description: "Builds and pushes a container image to ghcr.io using GITHUB_TOKEN.".to_string(),
            content: r#"name: Docker GHCR

on:
  push:
    tags: [ "v*" ]
  workflow_dispatch:
    inputs:
      tag:
        description: Image tag override
        required: false
        default: latest
        type: string

permissions:
  contents: read
  packages: write

jobs:
  publish:
    name: Build & Push Image
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - uses: docker/build-push-action@v6
        with:
          context: .
          push: true
          tags: ghcr.io/${{ github.repository }}:${{ inputs.tag || github.ref_name }}
"#
            .to_string(),
        },
        WorkflowTemplate {
            id: "semver-release".to_string(),
            label: "SemVer Release & OIDC Publish".to_string(),
            file_name: "release.yml".to_string(),
            description: "Tag-driven GitHub Release + CI OIDC Trusted Publishing trigger.".to_string(),
            content: r#"name: Release & Publish

on:
  push:
    tags: [ "v*" ]
  workflow_dispatch:
    inputs:
      target_registry:
        description: Package registry to publish
        required: true
        default: npm
        type: choice
        options:
          - npm
          - crates.io
          - pypi
          - ghcr
      dry_run:
        description: Run build without publishing
        required: false
        default: false
        type: boolean

permissions:
  contents: write
  id-token: write

jobs:
  build:
    name: Build Release Artifacts
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: echo "Building artifacts for ${{ github.ref_name }}"

  publish:
    name: Publish Package
    needs: [ build ]
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: echo "Publishing to ${{ inputs.target_registry || 'default' }} (dry_run=${{ inputs.dry_run }})"
"#
            .to_string(),
        },
    ]
}

pub fn generate_local_changelog(
    repo_path: &str,
    from_tag: Option<&str>,
    to_ref: Option<&str>,
) -> Result<String, AppError> {
    let repo = Repository::open(repo_path)?;
    let mut revwalk = repo.revwalk()?;
    revwalk.set_sorting(git2::Sort::TOPOLOGICAL | git2::Sort::TIME)?;

    if let Some(target) = to_ref.filter(|s| !s.trim().is_empty()) {
        let obj = repo.revparse_single(target)?;
        revwalk.push(obj.id())?;
    } else {
        revwalk.push_head()?;
    }

    if let Some(tag) = from_tag.filter(|s| !s.trim().is_empty()) {
        if let Ok(obj) = repo.revparse_single(tag) {
            revwalk.hide(obj.id())?;
        }
    }

    let mut features = Vec::new();
    let mut fixes = Vec::new();
    let mut others = Vec::new();

    for oid_res in revwalk.take(150) {
        let oid = oid_res?;
        let commit = repo.find_commit(oid)?;
        let summary = commit.summary().unwrap_or("").trim().to_string();
        if summary.is_empty() {
            continue;
        }
        let short = &oid.to_string()[..7];
        let line = format!("- {summary} (`{short}`)");
        let lower = summary.to_ascii_lowercase();
        if lower.starts_with("feat") {
            features.push(line);
        } else if lower.starts_with("fix") {
            fixes.push(line);
        } else {
            others.push(line);
        }
    }

    let mut sections = vec!["## What's Changed".to_string()];
    if !features.is_empty() {
        sections.push("\n### Features".to_string());
        sections.extend(features);
    }
    if !fixes.is_empty() {
        sections.push("\n### Bug Fixes".to_string());
        sections.extend(fixes);
    }
    if !others.is_empty() {
        sections.push("\n### Other Changes".to_string());
        sections.extend(others);
    }

    if sections.len() == 1 {
        sections.push("\n- Maintenance updates and improvements.".to_string());
    }

    Ok(sections.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;
    use tempfile::TempDir;

    #[test]
    fn parses_all_on_trigger_forms_dispatch_inputs_and_job_needs() {
        let yml = r#"
name: Build & Release
on:
  push:
    branches: [main]
  workflow_dispatch:
    inputs:
      environment:
        description: Target deploy environment
        required: true
        default: staging
        type: choice
        options: [staging, production]
      dry_run:
        description: Skip publish
        type: boolean
        default: false
jobs:
  lint:
    name: Lint
    runs-on: ubuntu-latest
    steps:
      - run: echo lint
  release:
    name: Release
    needs: [lint]
    runs-on: ubuntu-latest
    steps:
      - run: echo release
      - run: echo done
"#;
        let parsed = parse_workflow_yaml("release.yml", "/repo/.github/workflows/release.yml", yml)
            .expect("yaml parse");
        assert_eq!(parsed.name, "Build & Release");
        assert!(parsed.has_workflow_dispatch);
        assert!(parsed.triggers.contains(&"push".to_string()));
        assert_eq!(parsed.dispatch_inputs.len(), 2);
        assert_eq!(parsed.dispatch_inputs[0].input_type, "choice");
        assert_eq!(
            parsed.dispatch_inputs[0].options,
            vec!["staging".to_string(), "production".to_string()]
        );
        assert_eq!(parsed.dispatch_inputs[1].input_type, "boolean");
        assert_eq!(parsed.dispatch_inputs[1].default_value.as_deref(), Some("false"));
        assert_eq!(parsed.jobs.len(), 2);
        assert_eq!(parsed.jobs[1].needs, vec!["lint".to_string()]);
        assert_eq!(parsed.jobs[1].step_count, 2);

        let string_on = "name: Simple\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n";
        let p2 = parse_workflow_yaml("simple.yml", "simple.yml", string_on).unwrap();
        assert_eq!(p2.triggers, vec!["push".to_string()]);

        let seq_on = "name: Seq\non: [push, workflow_dispatch]\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps: []\n";
        let p3 = parse_workflow_yaml("seq.yml", "seq.yml", seq_on).unwrap();
        assert!(p3.has_workflow_dispatch);
        assert_eq!(p3.triggers, vec!["push".to_string(), "workflow_dispatch".to_string()]);
    }

    #[test]
    fn rejects_path_traversal_on_save_local_workflow() {
        let dir = TempDir::new().unwrap();
        let err = save_local_workflow(
            dir.path().to_str().unwrap(),
            "../evil.yml",
            "name: Bad\non: push\njobs: {}\n",
        )
        .unwrap_err();
        assert_eq!(err.code(), "INVALID_PATH");

        let err2 = save_local_workflow(
            dir.path().to_str().unwrap(),
            "script.sh",
            "name: Bad\non: push\njobs: {}\n",
        )
        .unwrap_err();
        assert_eq!(err2.code(), "INVALID_PATH");
    }

    #[test]
    fn generates_local_changelog_grouped_by_type() {
        let dir = TempDir::new().unwrap();
        let path = dir.path();

        Command::new("git").arg("init").current_dir(path).output().unwrap();
        Command::new("git").args(["config", "user.name", "Test"]).current_dir(path).output().unwrap();
        Command::new("git").args(["config", "user.email", "test@example.com"]).current_dir(path).output().unwrap();

        fs::write(path.join("a.txt"), "1").unwrap();
        Command::new("git").args(["add", "."]).current_dir(path).output().unwrap();
        Command::new("git").args(["commit", "-m", "chore: initial"]).current_dir(path).output().unwrap();
        Command::new("git").args(["tag", "v0.1.0"]).current_dir(path).output().unwrap();

        fs::write(path.join("a.txt"), "2").unwrap();
        Command::new("git").args(["add", "."]).current_dir(path).output().unwrap();
        Command::new("git").args(["commit", "-m", "feat: add actions"]).current_dir(path).output().unwrap();

        fs::write(path.join("a.txt"), "3").unwrap();
        Command::new("git").args(["add", "."]).current_dir(path).output().unwrap();
        Command::new("git").args(["commit", "-m", "fix: handle rate limits"]).current_dir(path).output().unwrap();

        let notes = generate_local_changelog(path.to_str().unwrap(), Some("v0.1.0"), None).unwrap();
        assert!(notes.contains("### Features"));
        assert!(notes.contains("feat: add actions"));
        assert!(notes.contains("### Bug Fixes"));
        assert!(notes.contains("fix: handle rate limits"));
        assert!(!notes.contains("chore: initial"));
    }
}
