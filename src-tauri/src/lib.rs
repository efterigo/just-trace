pub mod ai;
pub mod commands;
pub mod models;
pub mod storage;

pub fn run() {
    tauri::Builder::default()
        .manage(storage::StorageLock::default())
        .invoke_handler(tauri::generate_handler![
            commands::get_local_today,
            commands::bootstrap,
            commands::get_calendar_year,
            commands::save_config,
            commands::add_trace,
            commands::update_trace,
            commands::delete_trace,
            commands::set_manual_level,
            commands::save_image_attachment,
            commands::read_image_data_url,
            commands::run_daily_audit,
            commands::send_chat_message,
            commands::generate_annual_recap,
            commands::test_ai_connection,
            commands::save_recap_png,
            commands::open_data_dir,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Just Trace");
}
