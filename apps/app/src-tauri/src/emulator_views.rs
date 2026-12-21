use tauri::{AppHandle, Webview};

#[cfg(desktop)]
use tauri::{webview::PageLoadEvent, Emitter, LogicalPosition, Manager, WebviewBuilder, WebviewUrl};

const EMULATOR_LABELS: [&str; 6] = [
    "emulator-nes",
    "emulator-arcade",
    "emulator-gba",
    "emulator-sfc",
    "emulator-psp",
    "emulator-ps1",
];

// Serializes creation/closure. Never create native webviews in a synchronous
// command: WebView2 creation must be allowed to dispatch to the main thread.
#[derive(Default)]
pub struct EmulatorViews(#[cfg(desktop)] tauri::async_runtime::Mutex<OpenEmulator>);

#[cfg(desktop)]
#[derive(Default)]
struct OpenEmulator {
    #[cfg(target_os = "macos")]
    psp: Option<crate::psp_server::PspServer>,
}

#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum EmulatorEntry {
    Play { key: String, name: String, #[serde(rename = "saveKey")] save_key: Option<String> },
    Settings,
}

#[cfg(desktop)]
fn child_url(id: &str, entry: EmulatorEntry) -> Result<WebviewUrl, String> {
    let mut url = tauri::Url::parse("http://localhost/").map_err(|e| e.to_string())?;
    let mut query = url.query_pairs_mut();
    query.append_pair("child", "1");
    match entry {
        EmulatorEntry::Play { key, name, save_key } => {
            if key.len() != 64 || !key.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                return Err("无效的游戏标识".into());
            }
            query.append_pair("game", &key);
            query.append_pair("name", &name.chars().take(180).collect::<String>());
            if let Some(save) = save_key {
                if save.is_empty() || save.len() > 8192 {
                    return Err("无效的存档标识".into());
                }
                query.append_pair("save", &save);
            }
        }
        EmulatorEntry::Settings => { query.append_pair("view", "settings"); }
    }
    drop(query);
    Ok(WebviewUrl::App(format!("{id}.html?{}", url.query().unwrap_or_default()).into()))
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    #[test]
    fn desktop_child_receives_the_selected_arcade_save() {
        let key = "a".repeat(64);
        let save = format!("fbalpha2012:{key}:parent.zip=abcd,bios.zip=ef01:s-123");
        let entry = serde_json::from_value(serde_json::json!({
            "kind": "play",
            "key": key,
            "name": "恐龙新世纪 (930201 etc)",
            "saveKey": save,
        }))
        .unwrap();
        let WebviewUrl::App(path) = child_url("arcade", entry).unwrap() else {
            panic!("expected a local player page");
        };
        let url = tauri::Url::parse("http://localhost:1801/")
            .unwrap()
            .join(path.to_str().unwrap())
            .unwrap();
        let query: std::collections::HashMap<_, _> = url.query_pairs().collect();
        assert_eq!(url.path(), "/arcade.html");
        assert_eq!(query["child"], "1");
        assert_eq!(query["game"], key);
        assert_eq!(query["save"], save);
    }
}

#[tauri::command]
pub async fn open_emulator_with_entry(app: AppHandle, caller: Webview, id: String, entry: EmulatorEntry) -> Result<(), String> {
    if caller.label() != "main" || !["nes", "arcade", "gba", "sfc", "psp", "ps1"].contains(&id.as_str()) {
        return Err("不支持的模拟器入口".into());
    }
    #[cfg(desktop)]
    {
        let url = child_url(&id, entry)?;
        let state = app.state::<EmulatorViews>();
        #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
        let mut _open = state.0.lock().await;
        if EMULATOR_LABELS
            .iter()
            .any(|label| app.get_webview(label).is_some())
        {
            return Err("模拟器已打开".into());
        }
        let window = caller.window();
        window.show().map_err(|e| e.to_string())?;
        let size = window.inner_size().map_err(|e| e.to_string())?;
        #[cfg(target_os = "macos")]
        let psp = if id == "psp" && !tauri::is_dev() {
            let WebviewUrl::App(path) = &url else { unreachable!() };
            let query = path.to_str().and_then(|path| path.split_once('?')).map_or("", |(_, query)| query);
            Some(crate::psp_server::PspServer::start(app.clone(), query).await?)
        } else {
            None
        };
        #[cfg(target_os = "macos")]
        let url = psp.as_ref().map_or(url, |server| WebviewUrl::External(server.page.clone()));
        let builder = WebviewBuilder::new(format!("emulator-{id}"), url);
        #[cfg(target_os = "macos")]
        let builder = if let Some(server) = &psp {
            let page = server.page.clone();
            builder.on_navigation(move |url| {
                url.as_str() == "about:srcdoc" || (url.origin() == page.origin() && url.path() == page.path())
            })
        } else {
            builder
        };
        let view = window
            .add_child(
                builder
                .on_web_resource_request(|request, response| {
                    let path = request.uri().path();
                    if path.ends_with("/psp.html") || path.contains("/PPSSPPSDL") {
                        let headers = response.headers_mut();
                        headers.insert("Cross-Origin-Opener-Policy", tauri::http::HeaderValue::from_static("same-origin"));
                        headers.insert("Cross-Origin-Embedder-Policy", tauri::http::HeaderValue::from_static("require-corp"));
                    }
                })
                .on_page_load(|view, payload| {
                    if payload.event() != PageLoadEvent::Finished {
                        return;
                    }
                    // Switch only after the child document has finished loading.
                    if let Some(main) = view.app_handle().get_webview("main") {
                        if let Err(err) = main.hide()
                            .and_then(|_| view.set_focus())
                            .and_then(|_| view.emit_to("main", "emulator-ready", ()))
                        {
                            log::error!("无法显示模拟器视图: {err}");
                        }
                    }
                })
                .auto_resize()
                .focused(false)
                .background_color(tauri::webview::Color(26, 26, 26, 255)),
                LogicalPosition::new(0.0, 0.0),
                size,
            )
            .map_err(|e| e.to_string())?;
        #[cfg(target_os = "macos")]
        { _open.psp = psp; }
        view.set_focus().map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(mobile)]
    {
        let _ = (app, entry);
        Err("移动端使用独立页面入口".into())
    }
}

#[tauri::command]
pub async fn close_emulator(app: AppHandle, caller: Webview) -> Result<(), String> {
    if caller.label() != "main" && !EMULATOR_LABELS.contains(&caller.label()) {
        return Err("无效的模拟器视图".into());
    }
    #[cfg(desktop)]
    {
        let state = app.state::<EmulatorViews>();
        #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
        let mut _open = state.0.lock().await;
        let main = app.get_webview("main").ok_or("主视图不存在")?;
        let views: Vec<_> = EMULATOR_LABELS
            .iter()
            .filter_map(|label| app.get_webview(label))
            .collect();
        main.window().set_fullscreen(false).map_err(|e| e.to_string())?;
        #[cfg(target_os = "macos")]
        if !views.is_empty() {
            hide_before_close(&app, views.clone()).await?;
        }
        #[cfg(not(target_os = "macos"))]
        main.show().map_err(|e| e.to_string())?;
        for view in views {
            view.close().map_err(|e| e.to_string())?;
        }
        #[cfg(target_os = "macos")]
        { _open.psp = None; }
        #[cfg(target_os = "macos")]
        main.show().map_err(|e| e.to_string())?;
        main.set_focus().map_err(|e| e.to_string())?;
        app.emit_to("main", "emulator-closed", ())
            .map_err(|e| e.to_string())?;
    }
    #[cfg(mobile)]
    let _ = app;
    Ok(())
}

#[cfg(target_os = "macos")]
async fn hide_before_close(app: &AppHandle, views: Vec<Webview>) -> Result<(), String> {
    let (hidden, mut completion) = tauri::async_runtime::channel(1);
    app.run_on_main_thread(move || {
        let result = views.iter().try_for_each(Webview::hide);
        let _ = hidden.try_send(result);
    })
    .map_err(|error| error.to_string())?;
    completion
        .recv()
        .await
        .ok_or("未能隐藏模拟器视图")?
        .map_err(|error| error.to_string())?;

    // WKWebView can still have display-link callbacks queued after it is hidden.
    // Give WebKit time to drain them before destroying its scrolling tree.
    tauri::async_runtime::spawn_blocking(|| {
        std::thread::sleep(std::time::Duration::from_millis(100));
    })
    .await
    .map_err(|error| error.to_string())
}
