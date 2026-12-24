pub mod commands;
pub mod error;
pub mod forge;
pub mod git;
pub mod update;
pub mod watcher;

use crate::forge::auth::ForgeAuthStore;
use crate::git::cli::CommandLogStore;
use crate::watcher::RepoWatcherManager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(CommandLogStore::default())
        .manage(RepoWatcherManager::default())
        .manage(ForgeAuthStore::default())
        .invoke_handler(tauri::generate_handler![
            commands::system_cmds::get_app_info,
            update::check_for_update,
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
            commands::git_cmds::rebase_branch,
            commands::git_cmds::checkout_remote_branch,
            commands::git_cmds::push_branch,
            commands::git_cmds::set_upstream,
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
            commands::git_cmds::get_working_image_diff,
            commands::git_cmds::get_commit_image_diff,
            commands::git_cmds::get_file_blame,
            commands::merge_cmds::get_conflict_state,
            commands::merge_cmds::get_conflict_file,
            commands::merge_cmds::resolve_conflict_file,
            commands::merge_cmds::use_conflict_side,
            commands::merge_cmds::continue_operation,
            commands::merge_cmds::abort_operation,
            commands::forge_cmds::detect_forge_repo,
            commands::forge_cmds::forge_get_auth_status,
            commands::forge_cmds::forge_get_all_auth_statuses,
            commands::forge_cmds::forge_save_pat,
            commands::forge_cmds::forge_save_provider_pat,
            commands::forge_cmds::forge_start_device_flow,
            commands::forge_cmds::forge_poll_device_flow,
            commands::forge_cmds::forge_logout,
            commands::forge_cmds::forge_logout_provider,
            commands::forge_cmds::forge_list_workflows,
            commands::forge_cmds::forge_list_runs,
            commands::forge_cmds::forge_list_run_jobs,
            commands::forge_cmds::forge_get_job_logs,
            commands::forge_cmds::forge_dispatch_workflow,
            commands::forge_cmds::forge_rerun_workflow,
            commands::forge_cmds::forge_rerun_failed_jobs,
            commands::forge_cmds::forge_cancel_run,
            commands::forge_cmds::forge_list_artifacts,
            commands::forge_cmds::forge_download_artifact,
            commands::forge_cmds::forge_get_commit_ci_statuses,
            commands::forge_cmds::forge_list_local_workflows,
            commands::forge_cmds::forge_save_local_workflow,
            commands::forge_cmds::forge_get_workflow_templates,
            commands::forge_cmds::forge_list_releases,
            commands::forge_cmds::forge_create_release,
            commands::forge_cmds::forge_update_release,
            commands::forge_cmds::forge_delete_release,
            commands::forge_cmds::forge_upload_release_asset,
            commands::forge_cmds::forge_generate_release_notes,
            commands::forge_cmds::forge_list_packages,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Railhead");
}
