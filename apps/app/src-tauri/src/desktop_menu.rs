#[cfg(target_os = "macos")]
use tauri::menu::WINDOW_SUBMENU_ID;
#[cfg(target_os = "linux")]
use tauri::Manager;
use tauri::{
    menu::{
        AboutMetadata, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID,
    },
    AppHandle, Emitter, Webview,
};

const APP_MENU: &str = "desktop-app-menu";
const SETTINGS: &str = "settings";
const CHECK_UPDATE: &str = "check-update";
const RELEASE_NOTES: &str = "release-notes";

fn build(app: &AppHandle, locale: &str) -> tauri::Result<Menu<tauri::Wry>> {
    let text = |en, hans, hant| match locale {
        "zh-Hans" => hans,
        "zh-Hant" => hant,
        _ => en,
    };
    let name = text("GameEmulator", "游戏模拟器", "游戏模拟器");
    let about = PredefinedMenuItem::about(
        app,
        Some(text(
            "About GameEmulator",
            "关于游戏模拟器",
            "關於游戏模拟器",
        )),
        Some(AboutMetadata {
            name: Some(name.into()),
            version: Some(app.package_info().version.to_string()),
            icon: app.default_window_icon().cloned(),
            ..Default::default()
        }),
    )?;
    let settings = MenuItem::with_id(
        app,
        SETTINGS,
        text("Settings…", "设置…", "設定…"),
        false,
        Some("CmdOrCtrl+,"),
    )?;
    let check_update = MenuItem::with_id(
        app,
        CHECK_UPDATE,
        text("Check for Updates…", "检查更新…", "檢查更新…"),
        false,
        None::<&str>,
    )?;
    let release_notes = MenuItem::with_id(
        app,
        RELEASE_NOTES,
        text("Release Notes", "版本说明", "版本說明"),
        false,
        None::<&str>,
    )?;

    #[cfg(target_os = "macos")]
    let app_menu = Submenu::with_id_and_items(
        app,
        APP_MENU,
        name,
        true,
        &[
            &about,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(
                app,
                Some(text(
                    "Hide GameEmulator",
                    "隐藏游戏模拟器",
                    "隱藏游戏模拟器",
                )),
            )?,
            &PredefinedMenuItem::hide_others(
                app,
                Some(text("Hide Others", "隐藏其他应用", "隱藏其他 App")),
            )?,
            &PredefinedMenuItem::show_all(app, Some(text("Show All", "显示全部", "顯示全部")))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(
                app,
                Some(text(
                    "Quit GameEmulator",
                    "退出游戏模拟器",
                    "結束游戏模拟器",
                )),
            )?,
        ],
    )?;
    #[cfg(target_os = "linux")]
    let app_menu = Submenu::with_id_and_items(
        app,
        APP_MENU,
        text("File", "文件", "檔案"),
        true,
        &[
            &settings,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "quit",
                text("Quit", "退出", "結束"),
                true,
                Some("Ctrl+Q"),
            )?,
        ],
    )?;

    #[cfg(target_os = "macos")]
    let edit = Submenu::with_items(
        app,
        text("Edit", "编辑", "編輯"),
        true,
        &[
            &PredefinedMenuItem::undo(app, Some(text("Undo", "撤销", "復原")))?,
            &PredefinedMenuItem::redo(app, Some(text("Redo", "重做", "重做")))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some(text("Cut", "剪切", "剪下")))?,
            &PredefinedMenuItem::copy(app, Some(text("Copy", "复制", "複製")))?,
            &PredefinedMenuItem::paste(app, Some(text("Paste", "粘贴", "貼上")))?,
            &PredefinedMenuItem::select_all(app, Some(text("Select All", "全选", "全選")))?,
        ],
    )?;
    #[cfg(target_os = "macos")]
    let fullscreen = PredefinedMenuItem::fullscreen(
        app,
        Some(text("Toggle Full Screen", "切换全屏", "切換全螢幕")),
    )?;
    #[cfg(target_os = "linux")]
    let fullscreen = MenuItem::with_id(
        app,
        "fullscreen",
        text("Toggle Full Screen", "切换全屏", "切換全螢幕"),
        true,
        Some("F11"),
    )?;
    let view = Submenu::with_items(app, text("View", "视图", "顯示"), true, &[&fullscreen])?;
    #[cfg(target_os = "macos")]
    let window = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        text("Window", "窗口", "視窗"),
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some(text("Minimize", "最小化", "縮到最小")))?,
            &PredefinedMenuItem::maximize(app, Some(text("Zoom", "缩放", "縮放")))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(
                app,
                Some(text("Close Window", "关闭窗口", "關閉視窗")),
            )?,
        ],
    )?;
    let help = Submenu::with_id_and_items(
        app,
        HELP_SUBMENU_ID,
        text("Help", "帮助", "輔助說明"),
        true,
        &[
            &check_update,
            &release_notes,
            #[cfg(target_os = "linux")]
            &PredefinedMenuItem::separator(app)?,
            #[cfg(target_os = "linux")]
            &about,
        ],
    )?;
    Menu::with_items(
        app,
        &[
            &app_menu,
            #[cfg(target_os = "macos")]
            &edit,
            &view,
            #[cfg(target_os = "macos")]
            &window,
            &help,
        ],
    )
}

#[tauri::command]
pub fn install_desktop_menu(app: AppHandle, caller: Webview, locale: String) -> Result<(), String> {
    if caller.label() != "main" {
        return Err("只有主界面可以安装系统菜单".into());
    }
    let menu = build(&app, &locale).map_err(|error| error.to_string())?;
    app.set_menu(menu).map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn set_lobby_menu_enabled(
    app: AppHandle,
    caller: Webview,
    enabled: bool,
) -> Result<(), String> {
    if caller.label() != "main" {
        return Err("只有主界面可以更新系统菜单".into());
    }
    let menu = app.menu().ok_or("系统菜单未安装")?;
    for (submenu, items) in [
        (APP_MENU, &[SETTINGS][..]),
        (HELP_SUBMENU_ID, &[CHECK_UPDATE, RELEASE_NOTES][..]),
    ] {
        let submenu = menu.get(submenu).ok_or("子菜单不存在")?;
        let submenu = submenu.as_submenu().ok_or("无效的子菜单")?;
        for &id in items {
            let item = submenu.get(id).ok_or("菜单项不存在")?;
            item.as_menuitem()
                .ok_or("无效的菜单项")?
                .set_enabled(enabled)
                .map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

pub fn handle_event(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    let result = match id {
        SETTINGS | CHECK_UPDATE | RELEASE_NOTES => app.emit_to("main", "desktop-menu-action", id),
        #[cfg(target_os = "linux")]
        "fullscreen" | "quit" => {
            let Some(window) = app.get_window("main") else {
                return;
            };
            if id == "quit" {
                window.close()
            } else {
                window
                    .is_fullscreen()
                    .and_then(|value| window.set_fullscreen(!value))
            }
        }
        _ => return,
    };
    if let Err(error) = result {
        log::warn!("系统菜单操作 {id} 失败: {error}");
    }
}
