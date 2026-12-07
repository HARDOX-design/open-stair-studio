use std::sync::mpsc::{channel, Sender};
use std::time::Duration;

use tauri::webview::PlatformWebview;
use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_16};
use webview2_com::PrintToPdfStreamCompletedHandler;
use windows::core::Interface;
use windows::Win32::System::Com::IStream;

fn read_pdf(stream: Option<IStream>) -> Result<Vec<u8>, String> {
    let stream = stream.ok_or("WebView2 heeft geen PDF-stroom geleverd.")?;
    let mut bytes = Vec::new();
    let mut buffer = [0u8; 32 * 1024];
    loop {
        let mut read = 0;
        // IStream::Read may return S_FALSE with a final non-empty partial read.
        unsafe {
            stream
                .Read(
                    buffer.as_mut_ptr().cast(),
                    buffer.len() as u32,
                    Some(&mut read),
                )
                .ok()
        }
        .map_err(|e| e.to_string())?;
        bytes.extend_from_slice(&buffer[..read as usize]);
        if read < buffer.len() as u32 {
            break;
        }
    }
    if !bytes.starts_with(b"%PDF-") {
        return Err("WebView2 leverde een ongeldig PDF-bestand.".into());
    }
    Ok(bytes)
}

#[derive(Clone, Copy)]
struct Paper {
    width: f64,
    height: f64,
    landscape: bool,
}

impl Paper {
    fn parse(name: &str) -> Result<Self, String> {
        let lower = name.to_ascii_lowercase();
        let mut words = lower.split_whitespace();
        let (width, height) = match words.next() {
            Some("a3") => (297.0, 420.0),
            Some("a4") => (210.0, 297.0),
            _ => return Err(format!("Onbekend PDF-papierformaat: {name}")),
        };
        let landscape = match words.next() {
            None | Some("portrait") => false,
            Some("landscape") => true,
            _ => return Err(format!("Onbekende PDF-afdrukstand: {name}")),
        };
        Ok(Self {
            width,
            height,
            landscape,
        })
    }
}

fn begin(
    view: PlatformWebview,
    paper: Paper,
    completed: Sender<Result<Vec<u8>, String>>,
) -> windows::core::Result<()> {
    // All COM objects are created and consumed on the webview's UI thread.
    unsafe {
        let webview: ICoreWebView2_16 = view.controller().CoreWebView2()?.cast()?;
        let environment: ICoreWebView2Environment6 = view.environment().cast()?;
        let settings = environment.CreatePrintSettings()?;
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
        };
        settings.SetPageWidth(paper.width / 25.4)?;
        settings.SetPageHeight(paper.height / 25.4)?;
        settings.SetOrientation(if paper.landscape {
            COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE
        } else {
            COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT
        })?;
        settings.SetShouldPrintBackgrounds(true)?;
        settings.SetShouldPrintHeaderAndFooter(false)?;
        let handler = PrintToPdfStreamCompletedHandler::create(Box::new(move |status, stream| {
            let result = status
                .map_err(|e| e.to_string())
                .and_then(|_| read_pdf(stream));
            let _ = completed.send(result);
            Ok(())
        }));
        webview.PrintToPdfStream(&settings, &handler)
    }
}

pub async fn render(window: tauri::WebviewWindow, name: &str) -> Result<Vec<u8>, String> {
    let paper = Paper::parse(name)?;
    let (send, receive) = channel();
    window
        .with_webview(move |webview| {
            if let Err(e) = begin(webview, paper, send.clone()) {
                let _ = send.send(Err(e.to_string()));
            }
        })
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receive.recv_timeout(Duration::from_secs(120)))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("Geen antwoord op de PDF-aanvraag: {e}"))?
}
#[cfg(test)]
mod tests {
    use std::{fs, sync::mpsc::channel, time::Duration};
    use tauri::webview::PageLoadEvent;
    use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

    #[test]
    #[ignore = "requires an installed Windows WebView2 runtime"]
    fn hidden_webview_prints_two_vector_sheets() {
        let temp = tempfile::tempdir().unwrap();
        let html = temp.path().join("sheet.html");
        fs::write(&html,r#"<meta charset="utf-8"><style>@page{margin:12mm}section+section{break-before:page}@media print{.controls{display:none}}</style><div class="controls">SCREEN CONTROLS</div><section>Wangblad links<svg width="90" height="60"><path d="M5 5 L70 50 L10 40Z" fill="teal"/></svg></section><section>Wangblad rechts</section>"#).unwrap();
        let url = tauri::Url::from_file_path(html).unwrap();
        let (send, recv) = channel();
        let (stop_watchdog, watchdog) = channel::<()>();
        let mut context = tauri::generate_context!();
        context.config_mut().app.windows.clear();
        let app = tauri::Builder::default()
            .any_thread()
            .setup(move |app| {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    if watchdog.recv_timeout(Duration::from_secs(60)).is_err() {
                        handle.exit(1);
                    }
                });
                WebviewWindowBuilder::new(app, "pdf-test", WebviewUrl::External(url))
                    .visible(false)
                    .focused(false)
                    .focusable(false)
                    .on_page_load(move |window, load| {
                        if load.event() != PageLoadEvent::Finished {
                            return;
                        }
                        let app = window.app_handle().clone();
                        let send = send.clone();
                        tauri::async_runtime::spawn(async move {
                            for paper in ["A4 portrait", "A4 landscape", "A3 landscape"] {
                                let _ = send.send(super::render(window.clone(), paper).await);
                            }
                            app.exit(0);
                        });
                    })
                    .build()?;
                Ok(())
            })
            .build(context)
            .unwrap();
        assert_eq!(app.run_return(|_, _| {}), 0);
        stop_watchdog.send(()).unwrap();
        for (index, (width, height)) in [(595., 842.), (842., 595.), (1191., 842.)]
            .into_iter()
            .enumerate()
        {
            let pdf = recv.recv_timeout(Duration::from_secs(3)).unwrap().unwrap();
            assert!(pdf.starts_with(b"%PDF-"));
            assert!(pdf.windows(5).any(|s| s == b"%%EOF"));
            let data = String::from_utf8_lossy(&pdf);
            let mut pages = 0;
            for box_data in data.split("/MediaBox [").skip(1) {
                let dims: Vec<f64> = box_data
                    .split(']')
                    .next()
                    .unwrap()
                    .split_whitespace()
                    .map(|n| n.parse().unwrap())
                    .collect();
                assert!(
                    (dims[2] - width).abs() < 2. && (dims[3] - height).abs() < 2.,
                    "{dims:?}"
                );
                pages += 1;
            }
            assert_eq!(pages, 2);
            if index == 0 {
                if let Some(path) = std::env::var_os("OSS_TEST_PDF_OUTPUT") {
                    fs::write(path, pdf).unwrap();
                }
            }
        }
    }
}
