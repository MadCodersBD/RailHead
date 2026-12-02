pub mod commands;
pub mod error;
pub mod git;
pub mod watcher;

use crate::git::cli::CommandLogStore;
use crate::watcher::RepoWatcherManager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(CommandLogStore::default())
        .manage(RepoWatcherManager::default())
        .invoke_handler(tauri::generate_handler![
            commands::system_cmds::get_app_info,
            commands::git_cmds::open_repo,
            commands::git_cmds::close_repo,
            commands::git_cmds::get_repo_summary_cmd,
            commands::git_cmds::init_repo,
            commands::git_cmds::clone_repo,
            commands::git_cmds::git_fetch,
            commands::git_cmds::git_pull,
            commands::git_cmds::git_push,
            commands::git_cmds::git_checkout,
            commands::git_cmds::get_command_logs,
            commands::git_cmds::clear_command_logs,
            commands::git_cmds::get_commit_graph,
            commands::git_cmds::get_commit_detail,
            commands::git_cmds::get_working_status,
            commands::git_cmds::get_working_file_diff,
            commands::git_cmds::get_commit_file_diff,
            commands::git_cmds::get_stash_diff,
            commands::git_cmds::commit_changes,
            commands::git_cmds::get_last_commit_message,
            commands::git_cmds::stage_files,
            commands::git_cmds::unstage_files,
            commands::git_cmds::stage_all,
            commands::git_cmds::unstage_all,
            commands::git_cmds::discard_file,
            commands::git_cmds::apply_hunk_or_lines,
            commands::git_cmds::create_branch,
            commands::git_cmds::delete_branch,
            commands::git_cmds::rename_branch,
            commands::git_cmds::merge_branch,
            commands::git_cmds::create_tag,
            commands::git_cmds::delete_tag,
            commands::git_cmds::create_stash,
            commands::git_cmds::apply_stash,
            commands::git_cmds::pop_stash,
            commands::git_cmds::drop_stash,
            commands::git_cmds::cherry_pick,
            commands::git_cmds::revert_commit,
            commands::git_cmds::reset_to_commit,
            commands::git_cmds::get_rebase_commits,
            commands::git_cmds::run_interactive_rebase,
            commands::merge_cmds::get_conflict_state,
            commands::merge_cmds::get_conflict_file,
            commands::merge_cmds::resolve_conflict_file,
            commands::merge_cmds::use_conflict_side,
            commands::merge_cmds::continue_operation,
            commands::merge_cmds::abort_operation,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Railhead");
}
