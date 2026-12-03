mod process_names;

/// Names of running processes; the frontend matches them against known games.
#[tauri::command]
fn list_process_names() -> Vec<String> {
    process_names::running_process_names()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder =
        tauri::Builder::default().invoke_handler(tauri::generate_handler![list_process_names]);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.plugin(tauri_plugin_global_shortcut::Builder::new().build());

    builder
        .run(tauri::generate_context!())
        .expect("error while running SquadVoice Tauri application");
}
