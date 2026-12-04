use boredroom_core::{AppId, WorkspaceRoute};
use boredroom_storage::{
    load_drive_from_idb, read_window_hash, subscribe_cross_tab_sync, IndependentAppHeader,
    WorkspaceContext, SAMPLE_PDF_FILE_ID,
};
use leptos::prelude::*;
use std::cell::RefCell;
use std::rc::Rc;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;

use crate::confetti::ConfettiOverlay;
use crate::download::{DesktopDownloadModal, DesktopDownloadOpen};
use crate::launchpad::LaunchpadHome;
use crate::overlays::{
    AppLauncherPopover, CommandPaletteModal, PanicOverlay, PowerToolsDrawer, QuickCaptureModal,
    SettingsModal, ShortcutsModal, ToastPill,
};

const KONAMI_SEQ: &[&str] = &[
    "ArrowUp",
    "ArrowUp",
    "ArrowDown",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "ArrowLeft",
    "ArrowRight",
    "b",
    "a",
];

#[derive(Clone, Copy)]
pub struct ShellRefresh(pub RwSignal<u64>);

#[component]
pub fn BoredroomShell() -> impl IntoView {
    let ctx = WorkspaceContext::init();
    let shell_refresh = ShellRefresh(RwSignal::new(0u64));
    let download_open = DesktopDownloadOpen(RwSignal::new(false));
    provide_context(shell_refresh);
    provide_context(download_open);
    provide_context(ctx);

    // Sync theme, accent, and density attributes onto <html> reactively.
    Effect::new(move |_| {
        let s = ctx.settings.get();
        if let Some(doc) = web_sys::window().and_then(|w| w.document()) {
            if let Some(root) = doc.document_element() {
                let _ = root.set_attribute("data-theme", s.theme.as_attr());
                let _ = root.set_attribute("data-accent", s.accent.as_attr());
                let _ = root.set_attribute("data-density", s.density.as_attr());
            }
        }
    });

    // Keep browser tab document.title synced with active route, active file, and renames.
    Effect::new(move |_| {
        let _route = ctx.active_route.get();
        let _active_file = ctx.active_file_id.get();
        let _drive_rev = ctx.drive.with(|d| d.files.len());
        ctx.update_document_title();
    });

    // Only if the optional sample PDF was added (e.g. via opt-in Demo / Squint Sample),
    // upgrade its minimal placeholder bytes to the full 3-page rich PDF seamlessly.
    Effect::new(move |_| {
        let needs_upgrade = ctx.drive.with(|d| {
            d.get_file(SAMPLE_PDF_FILE_ID)
                .is_some_and(|f| f.size_bytes < 4_000)
        });
        if needs_upgrade {
            let rich_pdf = boredroom_pdf::generate_sample_boredroom_pdf();
            ctx.update_drive(|d| d.ensure_sample_pdf(&rich_pdf));
        }
    });

    // Hydrate from IndexedDB asynchronously on mount if present (respecting blank workspaces!).
    Effect::new(move |_| {
        wasm_bindgen_futures::spawn_local(async move {
            if let Ok(Some(mut idb_drive)) = load_drive_from_idb().await {
                if idb_drive
                    .get_file(SAMPLE_PDF_FILE_ID)
                    .is_some_and(|f| f.size_bytes < 4_000)
                {
                    let rich_pdf = boredroom_pdf::generate_sample_boredroom_pdf();
                    idb_drive.ensure_sample_pdf(&rich_pdf);
                }
                ctx.drive.set(idb_drive);
                ctx.storage_status.set("Saved".into());
                // Re-resolve active file from current hash in case it only existed in IndexedDB.
                ctx.sync_from_hash(&read_window_hash());
            }
        });
    });

    // Hashchange listener with proper on_cleanup removal (back/forward & direct hash edits).
    if let Some(window) = web_sys::window() {
        let hash_cb = Closure::<dyn FnMut(web_sys::HashChangeEvent)>::new(
            move |_ev: web_sys::HashChangeEvent| {
                ctx.sync_from_hash(&read_window_hash());
            },
        );
        let _ = window
            .add_event_listener_with_callback("hashchange", hash_cb.as_ref().unchecked_ref());
        let hash_guard = StoredValue::new_local(Some((window, hash_cb)));
        on_cleanup(move || {
            if let Some((win, cb)) = hash_guard.write_value().take() {
                let _ = win
                    .remove_event_listener_with_callback("hashchange", cb.as_ref().unchecked_ref());
                drop(cb);
            }
        });
    }

    // Cross-tab synchronization via BroadcastChannel("boredroom-sync") + storage event.
    let sync_guard = StoredValue::new_local(Some(subscribe_cross_tab_sync(
        move |remote_drive| {
            ctx.drive.set(remote_drive);
            ctx.update_document_title();
        },
        move |remote_settings| {
            ctx.settings.set(remote_settings);
        },
    )));
    on_cleanup(move || {
        if let Some(unsub) = sync_guard.write_value().take() {
            unsub();
        }
    });

    // Global keyboard shortcuts with proper on_cleanup removal.
    let keys_guard = StoredValue::new_local(Some(install_global_shortcuts(ctx, download_open)));
    on_cleanup(move || {
        if let Some(unsub) = keys_guard.write_value().take() {
            unsub();
        }
    });

    view! {
        <div class="br-shell-root">
            {move || match ctx.active_route.get() {
                WorkspaceRoute::Home => view! { <LaunchpadHome /> }.into_any(),
                WorkspaceRoute::App { app, .. } => view! {
                    <div class="br-independent-app" data-app=app.id()>
                        <Show when=move || ctx.header_owner_count.get() == 0>
                            <IndependentAppHeader app=app is_fallback=true />
                        </Show>
                        <main class="br-workspace">
                            <div class="br-app-viewport">
                                {render_independent_app(app, shell_refresh)}
                            </div>
                            <PowerToolsDrawer />
                        </main>
                    </div>
                }.into_any(),
            }}

            // Floating 3x3 App Switcher & Global Overlays
            <AppLauncherPopover />
            <CommandPaletteModal />
            <ShortcutsModal />
            <SettingsModal />
            <DesktopDownloadModal />
            <QuickCaptureModal />
            <ToastPill />
            <PanicOverlay />
            <ConfettiOverlay />
        </div>
    }
}

fn render_independent_app(app: AppId, shell_refresh: ShellRefresh) -> AnyView {
    match app {
        AppId::Typo => view! { <boredroom_typo::TypoApp /> }.into_any(),
        AppId::Cellmate => view! { <boredroom_cellmate::CellmateApp /> }.into_any(),
        AppId::Slideways => view! { <boredroom_slideways::SlidewaysApp /> }.into_any(),
        AppId::ReplyAll => {
            let _rev = shell_refresh.0.get();
            view! { <boredroom_replyall::ReplyAllApp /> }.into_any()
        }
        AppId::Overbook => view! { <boredroom_overbook::OverbookApp /> }.into_any(),
        AppId::Napkin => view! { <boredroom_napkin::NapkinApp /> }.into_any(),
        AppId::RedTape => view! { <boredroom_redtape::RedTapeApp /> }.into_any(),
        AppId::Hoard => view! { <boredroom_hoard::HoardApp /> }.into_any(),
        AppId::Squint => view! { <boredroom_squint::SquintApp /> }.into_any(),
    }
}

fn is_typing_target(ev: &web_sys::KeyboardEvent) -> bool {
    let Some(target) = ev.target() else {
        return false;
    };
    let Ok(el) = target.dyn_into::<web_sys::Element>() else {
        return false;
    };
    let tag = el.tag_name().to_ascii_uppercase();
    if matches!(tag.as_str(), "INPUT" | "TEXTAREA" | "SELECT") {
        return true;
    }
    el.get_attribute("contenteditable")
        .is_some_and(|v| v != "false")
}

fn install_global_shortcuts(
    ctx: WorkspaceContext,
    download_open: DesktopDownloadOpen,
) -> Box<dyn FnOnce()> {
    let Some(window) = web_sys::window() else {
        return Box::new(|| {});
    };
    let konami_progress = Rc::new(RefCell::new(0usize));

    let handler =
        Closure::<dyn FnMut(web_sys::KeyboardEvent)>::new(move |ev: web_sys::KeyboardEvent| {
            let key = ev.key();
            let meta = ev.meta_key() || ev.ctrl_key();
            let shift = ev.shift_key();
            let alt = ev.alt_key();
            let typing = is_typing_target(&ev);

            // Escape closes active popover, panic overlay, or modal cleanly.
            if key == "Escape" {
                if ctx.launcher_open.get_untracked() {
                    ctx.launcher_open.set(false);
                    return;
                }
                if ctx.panic_mode.get_untracked() {
                    ctx.panic_mode.set(false);
                    return;
                }
                if ctx.command_palette_open.get_untracked() {
                    ctx.command_palette_open.set(false);
                    return;
                }
                if ctx.shortcuts_open.get_untracked() {
                    ctx.shortcuts_open.set(false);
                    return;
                }
                if ctx.settings_open.get_untracked() {
                    ctx.settings_open.set(false);
                    return;
                }
                if download_open.0.get_untracked() {
                    download_open.0.set(false);
                    return;
                }
                if ctx.quick_capture_open.get_untracked() {
                    ctx.quick_capture_open.set(false);
                    return;
                }
            }

            // Ctrl/Cmd + K -> Command Palette
            if meta && !alt && key.eq_ignore_ascii_case("k") {
                ev.prevent_default();
                ctx.launcher_open.set(false);
                ctx.command_palette_open.update(|v| *v = !*v);
                return;
            }

            // Ctrl/Cmd + Shift + L -> Light/Dark mode
            if meta && shift && !alt && key.eq_ignore_ascii_case("l") {
                ev.prevent_default();
                ctx.toggle_theme();
                return;
            }

            // Ctrl/Cmd + Shift + B -> Panic Mode
            if meta && shift && !alt && key.eq_ignore_ascii_case("b") {
                ev.prevent_default();
                ctx.toggle_panic_mode();
                return;
            }

            // Ctrl/Cmd + Shift + M -> Automation Studio
            if meta && shift && !alt && key.eq_ignore_ascii_case("m") {
                ev.prevent_default();
                ctx.power_tools_open.update(|v| *v = !*v);
                return;
            }

            // Ctrl/Cmd + , -> Open Settings
            if meta && !shift && !alt && key == "," {
                ev.prevent_default();
                ctx.settings_open.update(|v| *v = !*v);
                return;
            }

            // Alt + N -> Quick Capture
            if alt && !meta && key.eq_ignore_ascii_case("n") {
                ev.prevent_default();
                ctx.quick_capture_open.set(true);
                return;
            }

            // Alt + 0 -> Home Launchpad
            if alt && !meta && key == "0" {
                ev.prevent_default();
                ctx.go_home();
                return;
            }

            // Alt + 1..9 -> Jump to Independent App
            if alt && !meta && key.len() == 1 {
                if let Some(ch) = key.chars().next() {
                    if let Some(app) = AppId::from_digit(ch) {
                        ev.prevent_default();
                        ctx.switch_app(app);
                        return;
                    }
                }
            }

            // '?' -> Keyboard Shortcuts modal (when not typing in a text field)
            if !typing && !meta && !alt && key == "?" {
                ev.prevent_default();
                ctx.shortcuts_open.update(|v| *v = !*v);
                return;
            }

            // Konami Code easter egg (when not typing)
            if !typing && !meta && !alt {
                let mut idx = konami_progress.borrow_mut();
                let expected = KONAMI_SEQ[*idx];
                if key.eq_ignore_ascii_case(expected) {
                    *idx += 1;
                    if *idx == KONAMI_SEQ.len() {
                        *idx = 0;
                        ctx.trigger_confetti();
                        ctx.toast_info("Konami code unlocked", "");
                    }
                } else {
                    *idx = usize::from(key.eq_ignore_ascii_case(KONAMI_SEQ[0]));
                }
            }
        });

    let _ = window.add_event_listener_with_callback("keydown", handler.as_ref().unchecked_ref());
    let win_cleanup = window.clone();
    Box::new(move || {
        let _ = win_cleanup
            .remove_event_listener_with_callback("keydown", handler.as_ref().unchecked_ref());
        drop(handler);
    })
}
