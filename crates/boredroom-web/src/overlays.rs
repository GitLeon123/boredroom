use boredroom_core::{
    default_commands, default_shortcuts, filter_commands, AccentPalette, AppId, CommandAction,
    CommandCategory, CrossAppEvent, GlobalCommand, ToastLevel, WorkspaceRoute, PANIC_REPORT_LINES,
};
use boredroom_macros::builtin_starter_macros;
use boredroom_storage::{
    app_icon_svg, format_bytes, icon_close, icon_external_link, icon_home, icon_plus, icon_search,
    WorkspaceContext,
};
use leptos::ev;
use leptos::html;
use leptos::prelude::*;

use crate::automation::{execute_macro_script, AutomationReport};
use crate::download::{
    desktop_download_commands, trigger_external_download, DesktopDownloadOpen,
    CMD_DOWNLOAD_LINUX_ID, CMD_DOWNLOAD_WINDOWS_ID, CMD_OPEN_DESKTOP_MODAL_ID, DOWNLOAD_LINUX_URL,
    DOWNLOAD_WINDOWS_URL,
};
use crate::icons::{icon_download, icon_terminal, icon_zap};

// ============================================================================
// Floating 3x3 App Switcher Popover (Anchored under Waffle Button)
// ============================================================================

#[component]
pub fn AppLauncherPopover() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();
    let download_open = expect_context::<DesktopDownloadOpen>();

    view! {
        <Show when=move || ctx.launcher_open.get()>
            <div
                class="br-popover-backdrop"
                on:click=move |_| ctx.launcher_open.set(false)
            />
            <div
                class="br-launcher-popover"
                role="dialog"
                aria-label="Applications"
                on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
            >
                <div class="br-launcher-head">
                    <button
                        class="br-launcher-home-btn"
                        on:click=move |_| ctx.go_home()
                    >
                        {icon_home()}
                        <span>"Boredroom Home"</span>
                    </button>
                    <span class="br-kbd">"Alt+0"</span>
                </div>

                <div class="br-launcher-grid">
                    {AppId::ALL.into_iter().map(|app| {
                        let is_active = move || ctx.active_route.with(|r| r.app() == Some(app));
                        let icon_style = format!(
                            "color:{};background:color-mix(in srgb, {} 11%, transparent);",
                            app.accent_color(),
                            app.accent_color()
                        );
                        let href = app.hash_route();
                        view! {
                            <div
                                class=move || if is_active() { "br-launcher-item active" } else { "br-launcher-item" }
                                role="button"
                                tabindex="0"
                                title=format!("{} — {}", app.name(), app.role())
                                on:click=move |_| ctx.switch_app(app)
                            >
                                <span class="br-launcher-icon" style=icon_style>
                                    {app_icon_svg(app, 18)}
                                </span>
                                <span class="br-launcher-name">{app.name()}</span>
                                <a
                                    class="br-launcher-ext"
                                    href=href
                                    target="_blank"
                                    rel="noopener"
                                    title=format!("Open {} in new tab", app.name())
                                    aria-label=format!("Open {} in new tab", app.name())
                                    on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                                >
                                    {icon_external_link()}
                                </a>
                            </div>
                        }
                    }).collect_view()}
                </div>

                <div class="br-launcher-foot">
                    <button
                        class="br-tool-btn"
                        on:click=move |_| {
                            let target = ctx.active_route.with_untracked(|r| r.app()).unwrap_or(AppId::Typo);
                            ctx.launcher_open.set(false);
                            ctx.create_blank_file_for_app(target);
                        }
                    >
                        {icon_plus()}
                        <span>"New blank"</span>
                    </button>
                    <button
                        class="br-tool-btn"
                        title="Download Boredroom for Windows & Linux"
                        on:click=move |_| {
                            ctx.launcher_open.set(false);
                            download_open.0.set(true);
                        }
                    >
                        {icon_download()}
                        <span>"Desktop App"</span>
                    </button>
                    <button
                        class="br-tool-btn"
                        on:click=move |_| {
                            ctx.launcher_open.set(false);
                            ctx.command_palette_open.set(true);
                        }
                    >
                        {icon_search()}
                        <span>"Search"</span>
                    </button>
                </div>
            </div>
        </Show>
    }
}

// ============================================================================
// Spotlight / Notion Command Palette (Cmd/Ctrl + K)
// ============================================================================

#[component]
pub fn CommandPaletteModal() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();
    let download_open = expect_context::<DesktopDownloadOpen>();
    let query = RwSignal::new(String::new());
    let selected_idx = RwSignal::new(0usize);
    let input_ref = NodeRef::<html::Input>::new();

    Effect::new(move |_| {
        if ctx.command_palette_open.get() {
            query.set(String::new());
            selected_idx.set(0);
            if let Some(el) = input_ref.get() {
                let _ = el.focus();
            }
        }
    });

    let all_commands = Memo::new(move |_| {
        let mut cmds = default_commands();
        cmds.extend(desktop_download_commands());

        for m in builtin_starter_macros() {
            cmds.push(GlobalCommand {
                id: format!("macro-{}", m.id),
                title: format!("Run Macro: {}", m.name),
                subtitle: format!("[{}] {}", m.target_app.label(), m.description),
                category: CommandCategory::Tools,
                shortcut: None,
                keywords: vec![
                    "macro".into(),
                    "run".into(),
                    "automation".into(),
                    "script".into(),
                    m.target_app.label().to_lowercase(),
                    m.name.to_lowercase(),
                ],
                action: CommandAction::TogglePowerTools,
            });
        }

        // Live file search across VirtualDrive with clean human titles
        ctx.drive.with(|d| {
            for f in d.recent_user_files(100) {
                let display = f.display_name();
                cmds.push(GlobalCommand {
                    id: format!("file-{}", f.id),
                    title: display,
                    subtitle: format!("{} · {}", f.app.name(), f.folder_path),
                    category: CommandCategory::Workspace,
                    shortcut: None,
                    keywords: vec![
                        "file".into(),
                        "open".into(),
                        f.app.name().to_lowercase(),
                        f.folder_path.to_lowercase(),
                    ],
                    action: CommandAction::OpenFile(f.id.clone()),
                });
            }
        });
        cmds
    });

    let filtered = Memo::new(move |_| {
        let q = query.get();
        let all = all_commands.get();
        filter_commands(&all, &q)
    });

    let execute_command = move |cmd: GlobalCommand| {
        ctx.command_palette_open.set(false);

        match cmd.id.as_str() {
            CMD_DOWNLOAD_WINDOWS_ID => {
                trigger_external_download(DOWNLOAD_WINDOWS_URL);
                ctx.toast_info(
                    "Downloading Boredroom for Windows",
                    "boredroom-windows-x64.zip",
                );
                return;
            }
            CMD_DOWNLOAD_LINUX_ID => {
                trigger_external_download(DOWNLOAD_LINUX_URL);
                ctx.toast_info(
                    "Downloading Boredroom for Linux",
                    "boredroom-linux-x64.tar.gz",
                );
                return;
            }
            CMD_OPEN_DESKTOP_MODAL_ID => {
                download_open.0.set(true);
                return;
            }
            _ => {}
        }

        if let Some(macro_id) = cmd.id.strip_prefix("macro-") {
            if let Some(m) = builtin_starter_macros()
                .into_iter()
                .find(|x| x.id == macro_id)
            {
                let _ = execute_macro_script(ctx, &m.name, &m.script);
                return;
            }
        }

        match cmd.action {
            CommandAction::GoHome => ctx.go_home(),
            CommandAction::SwitchApp(app) => ctx.switch_app(app),
            CommandAction::CreateNewFile(app) => {
                ctx.create_blank_file_for_app(app);
            }
            CommandAction::ToggleTheme => {
                ctx.toggle_theme();
            }
            CommandAction::ToggleDensity => {
                ctx.toggle_density();
            }
            CommandAction::SetAccent(accent) => {
                ctx.update_settings(|s| s.accent = accent);
                ctx.toast_info(format!("Accent set to {}", accent.label()), "");
            }
            CommandAction::ToggleSidebar => ctx.toggle_sidebar(),
            CommandAction::TogglePowerTools => ctx.power_tools_open.update(|v| *v = !*v),
            CommandAction::OpenSettings => ctx.settings_open.set(true),
            CommandAction::OpenShortcuts => ctx.shortcuts_open.set(true),
            CommandAction::OpenQuickCapture => ctx.quick_capture_open.set(true),
            CommandAction::TogglePanicMode => ctx.toggle_panic_mode(),
            CommandAction::TriggerConfetti => ctx.trigger_confetti(),
            CommandAction::ExportWorkspaceBackup => ctx.export_workspace_zip(),
            CommandAction::LoadDemoWorkspace => ctx.load_demo_workspace(),
            CommandAction::ClearToBlank => ctx.clear_workspace_to_blank(),
            CommandAction::OpenFile(id) => ctx.open_file(&id),
        }
    };

    let on_keydown = move |ev: ev::KeyboardEvent| {
        let items = filtered.get();
        let len = items.len();
        match ev.key().as_str() {
            "ArrowDown" => {
                ev.prevent_default();
                if len > 0 {
                    selected_idx.update(|i| *i = (*i + 1) % len);
                }
            }
            "ArrowUp" => {
                ev.prevent_default();
                if len > 0 {
                    selected_idx.update(|i| *i = if *i == 0 { len - 1 } else { *i - 1 });
                }
            }
            "Enter" => {
                ev.prevent_default();
                let idx = selected_idx.get();
                if let Some(cmd) = items.get(idx) {
                    execute_command(cmd.clone());
                }
            }
            "Escape" => {
                ev.prevent_default();
                ctx.command_palette_open.set(false);
            }
            _ => {}
        }
    };

    view! {
        <Show when=move || ctx.command_palette_open.get()>
            <div
                class="br-modal-backdrop"
                on:click=move |_| ctx.command_palette_open.set(false)
            >
                <div
                    class="br-modal br-palette"
                    on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                >
                    <div class="br-palette-input-wrap">
                        <span class="br-muted">{icon_search()}</span>
                        <input
                            node_ref=input_ref
                            class="br-palette-input"
                            type="text"
                            placeholder="Search apps, documents, or commands..."
                            prop:value=move || query.get()
                            on:input=move |ev| {
                                query.set(event_target_value(&ev));
                                selected_idx.set(0);
                            }
                            on:keydown=on_keydown
                        />
                        <span class="br-kbd">"Esc"</span>
                    </div>
                    <div class="br-palette-list">
                        {move || {
                            let items = filtered.get();
                            if items.is_empty() {
                                view! {
                                    <div class="br-empty-state" style="padding: 28px 16px;">
                                        <strong>"No matches"</strong>
                                        <span>"Try typing an app name, file title, or command."</span>
                                    </div>
                                }.into_any()
                            } else {
                                let cur = selected_idx.get();
                                items
                                    .into_iter()
                                    .take(20)
                                    .enumerate()
                                    .map(|(idx, cmd)| {
                                        let cmd_run = cmd.clone();
                                        let is_sel = idx == cur;
                                        let cat_label = cmd.category.label();
                                        let shortcut = cmd.shortcut.clone();
                                        view! {
                                            <button
                                                class=move || if is_sel { "br-palette-item selected" } else { "br-palette-item" }
                                                on:mouseenter=move |_| selected_idx.set(idx)
                                                on:click=move |_| execute_command(cmd_run.clone())
                                            >
                                                <div class="br-palette-item-main">
                                                    <span class="br-palette-item-title">{cmd.title}</span>
                                                    <span class="br-palette-item-sub">{cmd.subtitle}</span>
                                                </div>
                                                <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                                                    <span class="br-pill">{cat_label}</span>
                                                    {shortcut.map(|s| view! { <span class="br-kbd">{s}</span> })}
                                                </div>
                                            </button>
                                        }
                                    })
                                    .collect_view()
                                    .into_any()
                            }
                        }}
                    </div>
                </div>
            </div>
        </Show>
    }
}

// ============================================================================
// Keyboard Shortcuts Sheet (?)
// ============================================================================

#[component]
pub fn ShortcutsModal() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();

    view! {
        <Show when=move || ctx.shortcuts_open.get()>
            <div class="br-modal-backdrop" on:click=move |_| ctx.shortcuts_open.set(false)>
                <div class="br-modal" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                    <div class="br-modal-header">
                        <h3 class="br-modal-title">"Keyboard Shortcuts"</h3>
                        <button class="br-icon-btn" on:click=move |_| ctx.shortcuts_open.set(false)>
                            {icon_close()}
                        </button>
                    </div>
                    <div class="br-modal-body">
                        <div>
                            {default_shortcuts().iter().map(|s| {
                                view! {
                                    <div class="br-shortcut-row">
                                        <div>
                                            <div style="font-weight:500;font-size:13.5px;">{s.description}</div>
                                            <div class="br-muted" style="font-size:11.5px;">{s.group}</div>
                                        </div>
                                        <span class="br-kbd">{s.keys}</span>
                                    </div>
                                }
                            }).collect_view()}
                        </div>
                    </div>
                </div>
            </div>
        </Show>
    }
}

// ============================================================================
// Settings & Preferences Sheet
// ============================================================================

#[component]
pub fn SettingsModal() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();

    view! {
        <Show when=move || ctx.settings_open.get()>
            <div class="br-modal-backdrop" on:click=move |_| ctx.settings_open.set(false)>
                <div class="br-modal" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                    <div class="br-modal-header">
                        <div>
                            <h3 class="br-modal-title">"Settings"</h3>
                            <div class="br-muted" style="font-size:12px;">"Stored locally on this device."</div>
                        </div>
                        <button class="br-icon-btn" on:click=move |_| ctx.settings_open.set(false)>
                            {icon_close()}
                        </button>
                    </div>
                    <div class="br-modal-body">
                        <div class="br-setting-row">
                            <div>
                                <div style="font-weight:500;">"Appearance"</div>
                                <div class="br-muted" style="font-size:12px;">"Light or Dark surface theme"</div>
                            </div>
                            <button class="br-btn br-btn-sm" on:click=move |_| ctx.toggle_theme()>
                                {move || ctx.settings.with(|s| s.theme.label())}
                            </button>
                        </div>

                        <div class="br-setting-row">
                            <div>
                                <div style="font-weight:500;">"Interface Density"</div>
                                <div class="br-muted" style="font-size:12px;">"Calm spacing or compact toolbars"</div>
                            </div>
                            <button class="br-btn br-btn-sm" on:click=move |_| ctx.toggle_density()>
                                {move || ctx.settings.with(|s| s.density.label())}
                            </button>
                        </div>

                        <div class="br-setting-row">
                            <div>
                                <div style="font-weight:500;">"Accent Color"</div>
                                <div class="br-muted" style="font-size:12px;">"Primary actions and focus rings"</div>
                            </div>
                            <div class="br-swatches">
                                {AccentPalette::ALL.into_iter().map(|pal| {
                                    let is_active = move || ctx.settings.with(|s| s.accent == pal);
                                    view! {
                                        <button
                                            title=pal.label()
                                            class=move || if is_active() { "br-swatch active" } else { "br-swatch" }
                                            style=format!("background:{};", pal.swatch_hex())
                                            on:click=move |_| ctx.update_settings(|s| s.accent = pal)
                                        />
                                    }
                                }).collect_view()}
                            </div>
                        </div>

                        <div class="br-setting-row">
                            <div>
                                <div style="font-weight:500;">"Tone"</div>
                                <div class="br-muted" style="font-size:12px;">"Calm minimalist messages or playful copy"</div>
                            </div>
                            <button
                                class="br-btn br-btn-sm"
                                on:click=move |_| ctx.update_settings(|s| s.humor = s.humor.toggle())
                            >
                                {move || ctx.settings.with(|s| s.humor.label())}
                            </button>
                        </div>

                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;padding-top:4px;">
                            <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;">
                                <span class="br-muted">"Author Name"</span>
                                <input
                                    class="br-input"
                                    placeholder="Your name"
                                    prop:value=move || ctx.settings.with(|s| s.user_name.clone())
                                    on:input=move |ev| {
                                        let v = event_target_value(&ev);
                                        ctx.update_settings(|s| s.user_name = v);
                                    }
                                />
                            </label>
                            <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;">
                                <span class="br-muted">"Email"</span>
                                <input
                                    class="br-input"
                                    placeholder="you@example.com"
                                    prop:value=move || ctx.settings.with(|s| s.user_email.clone())
                                    on:input=move |ev| {
                                        let v = event_target_value(&ev);
                                        ctx.update_settings(|s| s.user_email = v);
                                    }
                                />
                            </label>
                        </div>

                        <div class="br-card" style="background:var(--bg-surface-subtle);padding:14px;">
                            <div style="display:flex;flex-direction:column;gap:10px;">
                                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
                                    <div>
                                        <div style="font-weight:600;font-size:13px;">"Local Storage"</div>
                                        <div class="br-muted" style="font-size:12px;">
                                            {move || ctx.drive.with(|d| format!("{} files · {}", d.list_files(false).len(), format_bytes(d.total_bytes())))}
                                        </div>
                                    </div>
                                    <button class="br-btn br-btn-sm" on:click=move |_| ctx.export_workspace_zip()>
                                        "Export ZIP"
                                    </button>
                                </div>
                                <div style="display:flex;gap:8px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--border-subtle);">
                                    <button
                                        class="br-btn br-btn-sm"
                                        on:click=move |_| {
                                            ctx.load_demo_workspace();
                                            ctx.settings_open.set(false);
                                        }
                                    >
                                        "Load Sample Files"
                                    </button>
                                    <button
                                        class="br-btn br-btn-sm br-btn-danger"
                                        on:click=move |_| {
                                            ctx.clear_workspace_to_blank();
                                            ctx.settings_open.set(false);
                                        }
                                    >
                                        "Clear to Blank"
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </Show>
    }
}

// ============================================================================
// Quick Capture Modal (Alt + N) -> Saves Into Napkin
// ============================================================================

#[component]
pub fn QuickCaptureModal() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();
    let title = RwSignal::new(String::new());
    let body = RwSignal::new(String::new());
    let tag = RwSignal::new(String::new());

    let save_note = move |open_napkin_after: bool| {
        let t = title.get().trim().to_string();
        let b = body.get().trim().to_string();
        if t.is_empty() && b.is_empty() {
            return;
        }
        let final_title = if t.is_empty() {
            "Untitled note".to_string()
        } else {
            t
        };
        ctx.dispatch(CrossAppEvent::CreateNoteFromSelection {
            title: final_title,
            body: b,
            tag: tag.get().trim().to_string(),
        });
        title.set(String::new());
        body.set(String::new());
        tag.set(String::new());
        ctx.quick_capture_open.set(false);
        if open_napkin_after {
            ctx.switch_app(AppId::Napkin);
        }
    };

    view! {
        <Show when=move || ctx.quick_capture_open.get()>
            <div class="br-modal-backdrop" on:click=move |_| ctx.quick_capture_open.set(false)>
                <div class="br-modal" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                    <div class="br-modal-header">
                        <div style="display:flex;align-items:center;gap:8px;">
                            <span style="color:var(--accent);">{icon_zap()}</span>
                            <h3 class="br-modal-title">"Quick Note"</h3>
                        </div>
                        <button class="br-icon-btn" on:click=move |_| ctx.quick_capture_open.set(false)>
                            {icon_close()}
                        </button>
                    </div>
                    <div class="br-modal-body">
                        <input
                            class="br-input"
                            placeholder="Title"
                            prop:value=move || title.get()
                            on:input=move |ev| title.set(event_target_value(&ev))
                        />
                        <textarea
                            class="br-textarea"
                            rows="5"
                            placeholder="Write a note..."
                            prop:value=move || body.get()
                            on:input=move |ev| body.set(event_target_value(&ev))
                        />
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                            <input
                                class="br-input"
                                style="max-width:150px;"
                                placeholder="Tag (optional)"
                                prop:value=move || tag.get()
                                on:input=move |ev| tag.set(event_target_value(&ev))
                            />
                            <div style="display:flex;gap:8px;">
                                <button class="br-btn br-btn-ghost br-btn-sm" on:click=move |_| ctx.quick_capture_open.set(false)>
                                    "Cancel"
                                </button>
                                <button class="br-btn br-btn-sm" on:click=move |_| save_note(true)>
                                    "Save & Open"
                                </button>
                                <button class="br-btn br-btn-primary br-btn-sm" on:click=move |_| save_note(false)>
                                    "Save"
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </Show>
    }
}

// ============================================================================
// Automation Studio Slide-Over Drawer (Ctrl/Cmd + Shift + M)
// ============================================================================

#[component]
pub fn PowerToolsDrawer() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();
    let starters = builtin_starter_macros();
    let default_script = starters
        .last()
        .map(|m| m.script.clone())
        .unwrap_or_default();

    let active_macro_name = RwSignal::new("Custom Script".to_string());
    let script_text = RwSignal::new(default_script);
    let last_report = RwSignal::new(Option::<AutomationReport>::None);

    let run_current_script = move |_| {
        let label = active_macro_name.get_untracked();
        let src = script_text.get_untracked();
        let report = execute_macro_script(ctx, &label, &src);
        last_report.set(Some(report));
    };

    view! {
        <Show when=move || ctx.power_tools_open.get()>
            <aside class="br-drawer">
                <div class="br-drawer-header">
                    <div style="display:flex;align-items:center;gap:8px;">
                        <span style="color:var(--accent);">{icon_terminal()}</span>
                        <div>
                            <div style="font-weight:600;font-size:14px;">"Automation Studio"</div>
                            <div class="br-muted" style="font-size:11.5px;">"Workspace scripts & macros"</div>
                        </div>
                    </div>
                    <button class="br-icon-btn" on:click=move |_| ctx.power_tools_open.set(false)>
                        {icon_close()}
                    </button>
                </div>

                <div class="br-drawer-body">
                    <div class="br-card" style="padding:10px 12px;background:var(--bg-surface-subtle);">
                        <div style="display:flex;align-items:center;justify-content:space-between;font-size:12px;">
                            <div>
                                <span class="br-muted">"App: "</span>
                                <strong>
                                    {move || match ctx.active_route.get() {
                                        WorkspaceRoute::Home => "Home",
                                        WorkspaceRoute::App { app, .. } => app.name(),
                                    }}
                                </strong>
                            </div>
                            <div>
                                <span class="br-muted">"Files: "</span>
                                <strong>
                                    {move || ctx.drive.with(|d| format!("{} ({})", d.list_files(false).len(), format_bytes(d.total_bytes())))}
                                </strong>
                            </div>
                        </div>
                    </div>

                    <div style="display:flex;flex-direction:column;gap:8px;">
                        <div style="display:flex;align-items:center;justify-content:space-between;">
                            <strong style="font-size:12.5px;">"Macros"</strong>
                            <span class="br-muted" style="font-size:11px;">"Load or run"</span>
                        </div>

                        <div style="display:flex;flex-direction:column;gap:6px;">
                            {builtin_starter_macros().into_iter().map(|m| {
                                let name_load = m.name.clone();
                                let script_load = m.script.clone();
                                let name_run = m.name.clone();
                                let script_run = m.script.clone();
                                let target_lbl = m.target_app.label();
                                view! {
                                    <div class="br-macro-card">
                                        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                                            <strong style="font-size:12.5px;font-weight:600;">{m.name}</strong>
                                            <span class="br-pill" style="font-size:10px;padding:1px 7px;">
                                                {target_lbl}
                                            </span>
                                        </div>
                                        <div class="br-muted" style="font-size:11.5px;line-height:1.4;">
                                            {m.description}
                                        </div>
                                        <div style="display:flex;align-items:center;justify-content:flex-end;gap:5px;margin-top:3px;">
                                            <button
                                                class="br-btn br-btn-sm"
                                                style="height:24px;padding:0 8px;font-size:11.5px;"
                                                on:click=move |_| {
                                                    active_macro_name.set(name_load.clone());
                                                    script_text.set(script_load.clone());
                                                }
                                            >
                                                "Load"
                                            </button>
                                            <button
                                                class="br-btn br-btn-primary br-btn-sm"
                                                style="height:24px;padding:0 9px;font-size:11.5px;"
                                                on:click=move |_| {
                                                    active_macro_name.set(name_run.clone());
                                                    script_text.set(script_run.clone());
                                                    let rep = execute_macro_script(ctx, &name_run, &script_run);
                                                    last_report.set(Some(rep));
                                                }
                                            >
                                                "Run"
                                            </button>
                                        </div>
                                    </div>
                                }
                            }).collect_view()}
                        </div>
                    </div>

                    <div style="display:flex;flex-direction:column;gap:8px;padding-top:6px;border-top:1px solid var(--border-subtle);">
                        <div style="display:flex;align-items:center;justify-content:space-between;">
                            <strong style="font-size:12.5px;">"Script"</strong>
                            <span class="br-muted" style="font-size:11px;">
                                {move || active_macro_name.get()}
                            </span>
                        </div>
                        <textarea
                            class="br-textarea br-code-editor"
                            rows="7"
                            spellcheck="false"
                            prop:value=move || script_text.get()
                            on:input=move |ev| script_text.set(event_target_value(&ev))
                        />
                        <div style="display:flex;gap:6px;">
                            <button
                                class="br-btn br-btn-primary br-btn-sm"
                                style="flex:1;"
                                on:click=run_current_script
                            >
                                "Run Script"
                            </button>
                            <button
                                class="br-btn br-btn-sm"
                                on:click=move |_| {
                                    active_macro_name.set("Custom Script".into());
                                    script_text.set(
                                        "show_toast(\"Script completed\", \"Executed locally in WebAssembly.\", level=\"success\")\n"
                                            .into(),
                                    );
                                }
                            >
                                "Reset"
                            </button>
                        </div>
                    </div>

                    <div style="display:flex;flex-direction:column;gap:6px;">
                        <div style="display:flex;align-items:center;justify-content:space-between;">
                            <strong style="font-size:12.5px;">"Output"</strong>
                            {move || last_report.get().map(|rep| {
                                let status_lbl = if rep.succeeded { "OK" } else { "ERR" };
                                view! {
                                    <span class="br-pill" style="font-size:10.5px;">
                                        {format!("{status_lbl} · {} steps · {} actions", rep.steps_executed, rep.actions_applied)}
                                    </span>
                                }
                            })}
                        </div>

                        {move || match last_report.get() {
                            None => view! {
                                <div class="br-muted" style="font-size:11.5px;padding:8px 10px;background:var(--bg-surface-subtle);border-radius:7px;">
                                    "Run a macro or custom script to inspect execution steps."
                                </div>
                            }.into_any(),
                            Some(rep) => view! {
                                <div style="display:flex;flex-direction:column;gap:5px;">
                                    {rep.error.map(|err| view! {
                                        <div style="padding:8px 10px;border-radius:7px;background:var(--danger-soft);border-left:2px solid var(--danger);font-size:12px;">
                                            <div style="color:var(--danger);font-weight:500;">{err.clear}</div>
                                        </div>
                                    })}
                                    <div style="max-height:170px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;font-family:var(--font-mono);font-size:11px;">
                                        {rep.trace_lines.into_iter().map(|line| view! {
                                            <div style="padding:5px 8px;background:var(--bg-surface-subtle);border-radius:6px;color:var(--text-secondary);word-break:break-word;">
                                                {line}
                                            </div>
                                        }).collect_view()}
                                    </div>
                                </div>
                            }.into_any(),
                        }}
                    </div>
                </div>
            </aside>
        </Show>
    }
}

// ============================================================================
// Quiet Minimal Bottom-Center Toast Pill (Single Pill, Auto-Dismisses in 2.6s)
// ============================================================================

#[component]
pub fn ToastPill() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();
    let scheduled = RwSignal::new(std::collections::HashSet::<String>::new());

    Effect::new(move |_| {
        let current = ctx.toasts.get();
        for t in current {
            let id = t.id.clone();
            let already = scheduled.with_untracked(|set| set.contains(&id));
            if !already {
                scheduled.update_untracked(|set| {
                    set.insert(id.clone());
                });
                wasm_bindgen_futures::spawn_local(async move {
                    gloo_timers::future::TimeoutFuture::new(2_600).await;
                    ctx.dismiss_toast(&id);
                    scheduled.update_untracked(|set| {
                        set.remove(&id);
                    });
                });
            }
        }
    });

    view! {
        <div class="br-toast-region" aria-live="polite">
            {move || {
                ctx.toasts.get().into_iter().last().map(|toast| {
                    let id = toast.id.clone();
                    let cls = match toast.level {
                        ToastLevel::Info => "br-toast-pill level-info",
                        ToastLevel::Success => "br-toast-pill level-success",
                        ToastLevel::Warning => "br-toast-pill level-warning",
                        ToastLevel::Error => "br-toast-pill level-error",
                    };
                    let detail = toast.detail.trim().to_string();
                    let show_detail = !detail.is_empty() && detail != toast.title;
                    view! {
                        <button
                            class=cls
                            title="Dismiss"
                            on:click=move |_| ctx.dismiss_toast(&id)
                        >
                            <span class="br-toast-dot"></span>
                            <span>{toast.title}</span>
                            {show_detail.then(|| view! {
                                <span class="br-toast-pill-detail">{format!("— {detail}")}</span>
                            })}
                        </button>
                    }
                })
            }}
        </div>
    }
}

// ============================================================================
// Panic Mode Overlay (Ctrl/Cmd + Shift + B)
// ============================================================================

#[component]
pub fn PanicOverlay() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();
    let ledger_text = PANIC_REPORT_LINES.join("\n");

    view! {
        <Show when=move || ctx.panic_mode.get()>
            <div class="br-panic-overlay">
                <div class="br-panic-bar">
                    <span>"ERP-LEDGER-PRO v4.12 // CONSOLIDATED FY26 Q4 AUDIT"</span>
                    <span>"SESSION: SECURE // READ-ONLY"</span>
                </div>
                <pre class="br-panic-pre">{ledger_text.clone()}</pre>
                <button
                    class="br-panic-exit"
                    on:click=move |_| ctx.panic_mode.set(false)
                >
                    "Return to workspace (Esc)"
                </button>
            </div>
        </Show>
    }
}
