use boredroom_core::{CommandAction, CommandCategory, GlobalCommand};
use boredroom_storage::icon_close;
use leptos::ev;
use leptos::prelude::*;

use crate::icons::{icon_linux, icon_windows};

pub const DOWNLOAD_WINDOWS_URL: &str =
    "https://github.com/GitLeon123/boredroom/releases/latest/download/boredroom-windows-x64.zip";
pub const DOWNLOAD_LINUX_URL: &str =
    "https://github.com/GitLeon123/boredroom/releases/latest/download/boredroom-linux-x64.tar.gz";
pub const RELEASES_URL: &str = "https://github.com/GitLeon123/boredroom/releases";

pub const CMD_DOWNLOAD_WINDOWS_ID: &str = "desktop-download-windows";
pub const CMD_DOWNLOAD_LINUX_ID: &str = "desktop-download-linux";
pub const CMD_OPEN_DESKTOP_MODAL_ID: &str = "desktop-download-modal";

/// Context signal controlling the frosted-glass Desktop App download modal.
#[derive(Clone, Copy)]
pub struct DesktopDownloadOpen(pub RwSignal<bool>);

/// Detected desktop operating system used to emphasize the matching download action.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DesktopOs {
    Windows,
    Linux,
    Other,
}

/// Pure OS classifier from `navigator.userAgent` and `navigator.platform`.
pub fn parse_desktop_os(user_agent: &str, platform: &str) -> DesktopOs {
    let ua = user_agent.to_ascii_lowercase();
    let plat = platform.to_ascii_lowercase();

    if plat.contains("win")
        || ua.contains("windows")
        || ua.contains("win64")
        || ua.contains("win32")
    {
        return DesktopOs::Windows;
    }

    if (plat.contains("linux") || ua.contains("linux") || ua.contains("x11"))
        && !ua.contains("android")
        && !ua.contains("cros")
    {
        return DesktopOs::Linux;
    }

    DesktopOs::Other
}

/// Detect the visitor's desktop OS from `window.navigator` on WASM targets.
pub fn detect_desktop_os() -> DesktopOs {
    #[cfg(target_arch = "wasm32")]
    {
        if let Some(window) = web_sys::window() {
            let nav = window.navigator();
            let ua = nav.user_agent().unwrap_or_default();
            let plat = nav.platform().unwrap_or_default();
            return parse_desktop_os(&ua, &plat);
        }
    }
    DesktopOs::Other
}

/// CSS class list for a desktop download button based on whether it matches the detected OS.
pub fn download_button_class(target: DesktopOs, detected: DesktopOs) -> &'static str {
    if target == detected && target != DesktopOs::Other {
        "br-btn br-btn-primary br-download-btn"
    } else {
        "br-btn br-download-btn br-download-secondary"
    }
}

/// Trigger a direct release archive download in a new tab with `rel="noopener"`.
pub fn trigger_external_download(url: &str) {
    #[cfg(target_arch = "wasm32")]
    {
        use wasm_bindgen::JsCast;
        if let Some(doc) = web_sys::window().and_then(|w| w.document()) {
            if let Ok(el) = doc.create_element("a") {
                if let Ok(anchor) = el.dyn_into::<web_sys::HtmlAnchorElement>() {
                    anchor.set_href(url);
                    anchor.set_target("_blank");
                    anchor.set_rel("noopener");
                    let _ = anchor.set_attribute("style", "display:none");
                    if let Some(body) = doc.body() {
                        let _ = body.append_child(&anchor);
                        anchor.click();
                        let _ = body.remove_child(&anchor);
                        return;
                    }
                    anchor.click();
                }
            }
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = url;
    }
}

/// Command palette entries for downloading Boredroom for Windows & Linux.
pub fn desktop_download_commands() -> Vec<GlobalCommand> {
    vec![
        GlobalCommand {
            id: CMD_DOWNLOAD_WINDOWS_ID.into(),
            title: "Download Boredroom for Windows".into(),
            subtitle: "Standalone native Rust binary (x64 · .zip)".into(),
            category: CommandCategory::Workspace,
            shortcut: None,
            keywords: vec![
                "download".into(),
                "desktop".into(),
                "windows".into(),
                "win".into(),
                "exe".into(),
                "zip".into(),
                "offline".into(),
                "install".into(),
                "binary".into(),
            ],
            action: CommandAction::OpenSettings,
        },
        GlobalCommand {
            id: CMD_DOWNLOAD_LINUX_ID.into(),
            title: "Download Boredroom for Linux".into(),
            subtitle: "Standalone native Rust binary (x64 · .tar.gz)".into(),
            category: CommandCategory::Workspace,
            shortcut: None,
            keywords: vec![
                "download".into(),
                "desktop".into(),
                "linux".into(),
                "tar".into(),
                "gz".into(),
                "offline".into(),
                "install".into(),
                "binary".into(),
            ],
            action: CommandAction::OpenSettings,
        },
        GlobalCommand {
            id: CMD_OPEN_DESKTOP_MODAL_ID.into(),
            title: "Desktop App (Windows & Linux)".into(),
            subtitle: "View offline desktop downloads and quick-start instructions".into(),
            category: CommandCategory::Workspace,
            shortcut: None,
            keywords: vec![
                "desktop".into(),
                "download".into(),
                "windows".into(),
                "linux".into(),
                "offline".into(),
                "releases".into(),
                "github".into(),
            ],
            action: CommandAction::OpenSettings,
        },
    ]
}

/// Serene Apple/Notion "Desktop App" section rendered beneath Recent on `#/`.
#[component]
pub fn DesktopDownloadCard() -> impl IntoView {
    let detected = detect_desktop_os();
    let win_cls = download_button_class(DesktopOs::Windows, detected);
    let linux_cls = download_button_class(DesktopOs::Linux, detected);

    view! {
        <section class="br-home-section" aria-label="Desktop App">
            <div class="br-section-head">
                <span class="br-section-label">"Desktop App"</span>
            </div>
            <div class="br-desktop-card">
                <div class="br-desktop-card-copy">
                    <h2 class="br-desktop-card-title">"Use Boredroom on your desktop"</h2>
                    <p class="br-desktop-card-sub">
                        "Single native Rust binary. Runs completely offline on Windows & Linux."
                    </p>
                </div>
                <div class="br-desktop-card-actions">
                    <div class="br-desktop-btn-row">
                        <a
                            class=win_cls
                            href=DOWNLOAD_WINDOWS_URL
                            target="_blank"
                            rel="noopener"
                        >
                            <span class="br-download-icon">{icon_windows()}</span>
                            <span class="br-download-text">
                                <span class="br-download-label">"Download for Windows"</span>
                                <span class="br-download-meta">"x64 · .zip"</span>
                            </span>
                        </a>
                        <a
                            class=linux_cls
                            href=DOWNLOAD_LINUX_URL
                            target="_blank"
                            rel="noopener"
                        >
                            <span class="br-download-icon">{icon_linux()}</span>
                            <span class="br-download-text">
                                <span class="br-download-label">"Download for Linux"</span>
                                <span class="br-download-meta">"x64 · .tar.gz"</span>
                            </span>
                        </a>
                    </div>
                    <a
                        class="br-releases-link"
                        href=RELEASES_URL
                        target="_blank"
                        rel="noopener"
                    >
                        "All releases ↗"
                    </a>
                </div>
            </div>
        </section>
    }
}

/// Apple frosted-glass Desktop App download modal accessible from the 3x3 App Launcher.
#[component]
pub fn DesktopDownloadModal() -> impl IntoView {
    let download_open = expect_context::<DesktopDownloadOpen>();
    let detected = detect_desktop_os();
    let win_cls = download_button_class(DesktopOs::Windows, detected);
    let linux_cls = download_button_class(DesktopOs::Linux, detected);

    view! {
        <Show when=move || download_open.0.get()>
            <div
                class="br-modal-backdrop"
                on:click=move |_| download_open.0.set(false)
            >
                <div
                    class="br-modal br-download-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Download Boredroom for Desktop"
                    on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                >
                    <div class="br-modal-header">
                        <div>
                            <h3 class="br-modal-title">"Use Boredroom on your desktop"</h3>
                            <div class="br-muted" style="font-size:12px;">
                                "Single native Rust binary. Runs completely offline on Windows & Linux."
                            </div>
                        </div>
                        <button
                            class="br-icon-btn"
                            aria-label="Close"
                            on:click=move |_| download_open.0.set(false)
                        >
                            {icon_close()}
                        </button>
                    </div>

                    <div class="br-modal-body">
                        <div class="br-download-modal-grid">
                            <a
                                class=win_cls
                                href=DOWNLOAD_WINDOWS_URL
                                target="_blank"
                                rel="noopener"
                            >
                                <span class="br-download-icon">{icon_windows()}</span>
                                <span class="br-download-text">
                                    <span class="br-download-label">"Download for Windows"</span>
                                    <span class="br-download-meta">"x64 · .zip"</span>
                                </span>
                            </a>
                            <a
                                class=linux_cls
                                href=DOWNLOAD_LINUX_URL
                                target="_blank"
                                rel="noopener"
                            >
                                <span class="br-download-icon">{icon_linux()}</span>
                                <span class="br-download-text">
                                    <span class="br-download-label">"Download for Linux"</span>
                                    <span class="br-download-meta">"x64 · .tar.gz"</span>
                                </span>
                            </a>
                        </div>

                        <div class="br-download-steps">
                            <div class="br-download-step-row">
                                <span class="br-download-step-os">"Windows"</span>
                                <span>
                                    "Unzip the archive and run "
                                    <code class="br-download-code">"boredroom.exe"</code>
                                    "."
                                </span>
                            </div>
                            <div class="br-download-step-row">
                                <span class="br-download-step-os">"Linux"</span>
                                <span>
                                    "Extract the archive and run "
                                    <code class="br-download-code">"./boredroom"</code>
                                    "."
                                </span>
                            </div>
                        </div>

                        <div class="br-download-modal-foot">
                            <span>"No installer or runtime required."</span>
                            <a
                                class="br-releases-link"
                                href=RELEASES_URL
                                target="_blank"
                                rel="noopener"
                            >
                                "All releases ↗"
                            </a>
                        </div>
                    </div>
                </div>
            </div>
        </Show>
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use boredroom_core::filter_commands;

    #[test]
    fn detects_windows_user_agents_and_platforms() {
        assert_eq!(
            parse_desktop_os(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Win32"
            ),
            DesktopOs::Windows
        );
        assert_eq!(parse_desktop_os("", "Win64"), DesktopOs::Windows);
    }

    #[test]
    fn detects_linux_desktop_and_excludes_android_and_chromeos() {
        assert_eq!(
            parse_desktop_os(
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0",
                "Linux x86_64"
            ),
            DesktopOs::Linux
        );
        assert_eq!(
            parse_desktop_os(
                "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36",
                "Linux armv8l"
            ),
            DesktopOs::Other
        );
        assert_eq!(
            parse_desktop_os(
                "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36",
                "Linux x86_64"
            ),
            DesktopOs::Other
        );
    }

    #[test]
    fn detects_macos_as_other() {
        assert_eq!(
            parse_desktop_os(
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
                "MacIntel"
            ),
            DesktopOs::Other
        );
    }

    #[test]
    fn emphasizes_matching_os_button_only() {
        assert!(
            download_button_class(DesktopOs::Windows, DesktopOs::Windows)
                .contains("br-btn-primary")
        );
        assert!(
            !download_button_class(DesktopOs::Linux, DesktopOs::Windows).contains("br-btn-primary")
        );
        assert!(
            download_button_class(DesktopOs::Linux, DesktopOs::Linux).contains("br-btn-primary")
        );
        assert!(
            !download_button_class(DesktopOs::Windows, DesktopOs::Linux).contains("br-btn-primary")
        );
        assert!(
            !download_button_class(DesktopOs::Windows, DesktopOs::Other).contains("br-btn-primary")
        );
        assert!(
            !download_button_class(DesktopOs::Linux, DesktopOs::Other).contains("br-btn-primary")
        );
    }

    #[test]
    fn release_urls_match_expected_github_targets() {
        assert_eq!(
            DOWNLOAD_WINDOWS_URL,
            "https://github.com/GitLeon123/boredroom/releases/latest/download/boredroom-windows-x64.zip"
        );
        assert_eq!(
            DOWNLOAD_LINUX_URL,
            "https://github.com/GitLeon123/boredroom/releases/latest/download/boredroom-linux-x64.tar.gz"
        );
        assert_eq!(
            RELEASES_URL,
            "https://github.com/GitLeon123/boredroom/releases"
        );
    }

    #[test]
    fn command_palette_finds_windows_and_linux_downloads() {
        let cmds = desktop_download_commands();
        let win_hits = filter_commands(&cmds, "windows");
        assert!(win_hits.iter().any(|c| c.id == CMD_DOWNLOAD_WINDOWS_ID));

        let linux_hits = filter_commands(&cmds, "linux");
        assert!(linux_hits.iter().any(|c| c.id == CMD_DOWNLOAD_LINUX_ID));

        let dl_hits = filter_commands(&cmds, "download");
        assert_eq!(dl_hits.len(), 3);
        assert_eq!(dl_hits[0].title, "Download Boredroom for Linux");
        assert_eq!(dl_hits[1].title, "Download Boredroom for Windows");
    }
}
