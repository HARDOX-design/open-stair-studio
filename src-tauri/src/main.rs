#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn feedback_url(value: &str) -> Result<tauri::Url, &'static str> {
    tauri::Url::parse(value)
        .ok()
        .filter(|url| url.as_str().starts_with("https://github.com/"))
        .ok_or("Alleen HTTPS-links op github.com zijn toegestaan.")
}

#[tauri::command]
async fn open_feedback_issue(url: String) -> Result<(), String> {
    let issue = feedback_url(&url)?;
    tauri::async_runtime::spawn_blocking(move || webbrowser::open(issue.as_str()))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[cfg(windows)]
mod pdf;

#[tauri::command]
async fn export_sheet_pdf(
    window: tauri::WebviewWindow,
    paper: String,
) -> Result<tauri::ipc::Response, String> {
    #[cfg(windows)]
    {
        pdf::render(window, &paper)
            .await
            .map(tauri::ipc::Response::new)
    }
    #[cfg(not(windows))]
    {
        let _ = (window, paper);
        Err("Deze desktopomgeving ondersteunt geen PDF-export.".into())
    }
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            open_feedback_issue,
            export_sheet_pdf
        ])
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .run(tauri::generate_context!())
        .expect("failed to run Open Stair Studio");
}

#[cfg(test)]
mod tests {
    use super::feedback_url;

    #[test]
    fn feedback_browser_only_accepts_the_github_https_origin() {
        assert!(
            feedback_url("https://github.com/OpenAEC-Foundation/open-stair-studio/issues/1")
                .is_ok()
        );
        for value in [
            "http://github.com/issues/1",
            "https://github.com.example.org/",
            "https://github.com@example.org/",
            "https://name:password@github.com/",
            "https://github.com:8080/",
            "file:///C:/test",
            "https://example.org",
        ] {
            assert!(feedback_url(value).is_err(), "{value}");
        }
    }
}
