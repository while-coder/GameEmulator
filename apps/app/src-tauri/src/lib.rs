mod emulator_views;
#[cfg(any(target_os = "macos", target_os = "linux"))]
mod desktop_menu;
#[cfg(not(target_os = "android"))]
mod rom_storage;
#[cfg(target_os = "macos")]
mod psp_server;
mod updater;
#[cfg(target_os = "android")]
mod android_updater;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default().plugin(tauri_plugin_process::init());

  let builder = tauri_updater_kit::attach_updater(builder);
  #[cfg(any(target_os = "macos", target_os = "linux"))]
  let builder = builder.on_menu_event(desktop_menu::handle_event);

  builder
    .manage(emulator_views::EmulatorViews::default())
    .invoke_handler(tauri::generate_handler![
      #[cfg(any(target_os = "macos", target_os = "linux"))]
      desktop_menu::install_desktop_menu,
      #[cfg(any(target_os = "macos", target_os = "linux"))]
      desktop_menu::set_lobby_menu_enabled,
      #[cfg(not(target_os = "android"))]
      rom_storage::rom_storage_request,
      emulator_views::open_emulator_with_entry,
      emulator_views::close_emulator,
      updater::native_update_permission_status,
      updater::native_update_request_permission,
      updater::native_update_check,
      updater::native_update_download,
      updater::native_update_install,
    ])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
