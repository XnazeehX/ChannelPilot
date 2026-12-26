mod commands;
mod error;
mod model;
mod oauth;
mod queue;
mod secure;
mod store;
mod youtube;

use std::sync::Arc;

use tauri::{AppHandle, Emitter, Manager};

use crate::model::{build_state_view, StateView};
use crate::store::AppState;

/// Builds a fresh view of persisted state and broadcasts it to the UI. Commands return the same
/// view directly, while the background queue worker uses events to push progress updates.
pub fn publish_state(app: &AppHandle) -> Result<StateView, String> {
    let state = app.state::<Arc<AppState>>().inner().clone();
    let view = {
        let store = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        build_state_view(&store, &state.data_dir)
    };
    let _ = app.emit("state-changed", &view);
    Ok(view)
}

pub fn emit_state(app: &AppHandle) {
    let _ = publish_state(app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = directories::BaseDirs::new()
                .map(|dirs| dirs.data_dir().join("ChannelPilot"))
                .ok_or_else(|| {
                    std::io::Error::new(
                        std::io::ErrorKind::NotFound,
                        "Could not locate the Windows app data folder.",
                    )
                })?;
            let state = AppState::load(data_dir).map_err(|e| {
                std::io::Error::new(std::io::ErrorKind::Other, format!("Could not load app data: {e}"))
            })?;
            app.manage(state);
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                queue::worker_loop(handle).await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_state,
            commands::save_oauth_settings,
            commands::save_general_settings,
            commands::pick_oauth_client_file,
            commands::pick_video_files,
            commands::pick_single_file,
            commands::connect_google_account,
            commands::sync_account_channels,
            commands::disconnect_account,
            commands::disconnect_channel,
            commands::add_to_queue,
            commands::update_job,
            commands::remove_job,
            commands::move_job,
            commands::cancel_job,
            commands::retry_job,
            commands::clear_history,
            commands::get_channel_videos,
            commands::list_playlists,
            commands::update_video,
            commands::delete_video,
            commands::open_external,
            commands::open_data_folder
        ])
        .run(tauri::generate_context!())
        .expect("error while running ChannelPilot");
}
