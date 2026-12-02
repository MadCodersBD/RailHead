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
        ])
        .run(tauri::generate_context!())
        .expect("error while running Railhead");
}
