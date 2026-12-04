use boredroom_core::{AppId, ThemeMode, SUITE_NAME};
use boredroom_storage::{
    app_icon_svg, icon_external_link, icon_moon, icon_plus, icon_search, icon_settings, icon_sun,
    WorkspaceContext,
};
use leptos::ev;
use leptos::prelude::*;

use crate::download::DesktopDownloadCard;

/// Serene Apple iCloud + Notion Launchpad Home (`#/`).
#[component]
pub fn LaunchpadHome() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();

    let quick_create_apps: &[(AppId, &str)] = &[
        (AppId::Typo, "New Document"),
        (AppId::Cellmate, "New Spreadsheet"),
        (AppId::Slideways, "New Presentation"),
        (AppId::Napkin, "New Note"),
        (AppId::RedTape, "New Form"),
    ];

    view! {
        <div class="br-home">
            // Minimal translucent top bar
            <header class="br-home-header">
                <div class="br-home-brand">
                    <span class="br-home-mark" aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                            <rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1.4"/>
                            <rect x="9" y="1.5" width="5.5" height="5.5" rx="1.4" opacity="0.55"/>
                            <rect x="1.5" y="9" width="5.5" height="5.5" rx="1.4" opacity="0.55"/>
                            <rect x="9" y="9" width="5.5" height="5.5" rx="1.4" fill="var(--accent)"/>
                        </svg>
                    </span>
                    <span class="br-home-wordmark">{SUITE_NAME}</span>
                </div>

                <div class="br-home-header-right">
                    <button
                        class="br-home-search-btn"
                        title="Search apps, files, and commands (Ctrl/Cmd+K)"
                        on:click=move |_| ctx.command_palette_open.set(true)
                    >
                        {icon_search()}
                        <span>"Search"</span>
                        <span class="br-kbd">"⌘K"</span>
                    </button>

                    <button
                        class="br-tool-btn"
                        title="Toggle Light / Dark appearance (Ctrl+Shift+L)"
                        aria-label="Toggle appearance"
                        on:click=move |_| ctx.toggle_theme()
                    >
                        {move || if ctx.settings.with(|s| s.theme == ThemeMode::Dark) {
                            icon_sun().into_any()
                        } else {
                            icon_moon().into_any()
                        }}
                    </button>

                    <button
                        class="br-tool-btn"
                        title="Settings (Ctrl+,)"
                        aria-label="Open Settings"
                        on:click=move |_| ctx.settings_open.set(true)
                    >
                        {icon_settings()}
                    </button>
                </div>
            </header>

            // Centered generous Apple/Notion workspace surface
            <main class="br-home-main">
                <section class="br-home-hero">
                    <h1 class="br-home-title">"Workspace"</h1>
                    <p class="br-home-subtitle">
                        "Independent local-first apps. Start blank or open any app in its own tab."
                    </p>
                </section>

                // Start Blank quick-launch row
                <section class="br-home-section">
                    <div class="br-section-head">
                        <span class="br-section-label">"Start blank"</span>
                    </div>
                    <div class="br-quick-create-row">
                        {quick_create_apps.iter().copied().map(|(app, label)| {
                            let icon_color = format!("color:{};display:inline-flex;align-items:center;", app.accent_color());
                            view! {
                                <button
                                    class="br-quick-create-btn"
                                    on:click=move |_| {
                                        ctx.create_blank_file_for_app(app);
                                    }
                                >
                                    <span class="br-quick-create-plus">{icon_plus()}</span>
                                    <span style=icon_color>{app_icon_svg(app, 14)}</span>
                                    <span>{label}</span>
                                </button>
                            }
                        }).collect_view()}
                    </div>
                </section>

                // 9-App macOS / iCloud Launchpad Grid
                <section class="br-home-section">
                    <div class="br-section-head">
                        <span class="br-section-label">"Applications"</span>
                    </div>
                    <div class="br-launchpad-grid">
                        {AppId::ALL.into_iter().map(|app| {
                            let icon_style = format!(
                                "color:{};background:color-mix(in srgb, {} 11%, transparent);",
                                app.accent_color(),
                                app.accent_color()
                            );
                            let href = app.hash_route();
                            view! {
                                <div
                                    class="br-app-tile"
                                    role="button"
                                    tabindex="0"
                                    on:click=move |_| ctx.switch_app(app)
                                    on:keydown=move |ev: ev::KeyboardEvent| {
                                        if ev.key() == "Enter" || ev.key() == " " {
                                            ev.prevent_default();
                                            ctx.switch_app(app);
                                        }
                                    }
                                >
                                    <span class="br-app-tile-icon" style=icon_style>
                                        {app_icon_svg(app, 22)}
                                    </span>
                                    <div class="br-app-tile-meta">
                                        <span class="br-app-tile-name">{app.name()}</span>
                                        <span class="br-app-tile-role">{app.role()}</span>
                                    </div>
                                    <a
                                        class="br-tile-ext"
                                        href=href
                                        target="_blank"
                                        rel="noopener"
                                        title=format!("Open {} in a new tab", app.name())
                                        aria-label=format!("Open {} in a new tab", app.name())
                                        on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                                    >
                                        {icon_external_link()}
                                    </a>
                                </div>
                            }
                        }).collect_view()}
                    </div>
                </section>

                // Recent user files (clean human names; quiet single-line empty state when blank)
                <section class="br-home-section">
                    <div class="br-section-head">
                        <span class="br-section-label">"Recent"</span>
                        <Show when=move || ctx.drive.with(|d| !d.recent_user_files(1).is_empty())>
                            <button
                                class="br-inline-link"
                                style="font-size:12px;"
                                on:click=move |_| ctx.switch_app(AppId::Hoard)
                            >
                                "All files"
                            </button>
                        </Show>
                    </div>

                    {move || {
                        let recent = ctx.drive.with(|d| {
                            d.recent_user_files(8)
                                .into_iter()
                                .cloned()
                                .collect::<Vec<_>>()
                        });

                        if recent.is_empty() {
                            view! {
                                <div class="br-home-empty">
                                    <span>
                                        "No documents yet. Start a blank file above, or "
                                        <button
                                            class="br-inline-link"
                                            on:click=move |_| ctx.load_demo_workspace()
                                        >
                                            "explore with sample files"
                                        </button>
                                        "."
                                    </span>
                                </div>
                            }.into_any()
                        } else {
                            view! {
                                <div class="br-recent-card">
                                    {recent.into_iter().map(|file| {
                                        let id_open = file.id.clone();
                                        let href = file.app.file_hash_route(&file.id);
                                        let display_title = file.display_name();
                                        let app = file.app;
                                        let updated_short = short_date(&file.updated_at);
                                        let icon_style = format!(
                                            "color:{};background:color-mix(in srgb, {} 11%, transparent);",
                                            app.accent_color(),
                                            app.accent_color()
                                        );
                                        view! {
                                            <div
                                                class="br-recent-row"
                                                role="button"
                                                tabindex="0"
                                                on:click=move |_| ctx.open_file(&id_open)
                                            >
                                                <div class="br-recent-left">
                                                    <span class="br-recent-icon" style=icon_style>
                                                        {app_icon_svg(app, 14)}
                                                    </span>
                                                    <span class="br-recent-title">{display_title}</span>
                                                </div>
                                                <div class="br-recent-right">
                                                    <span>{app.name()}</span>
                                                    <span>{updated_short}</span>
                                                    <a
                                                        class="br-recent-ext"
                                                        href=href
                                                        target="_blank"
                                                        rel="noopener"
                                                        title="Open in new tab"
                                                        aria-label="Open in new tab"
                                                        on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                                                    >
                                                        {icon_external_link()}
                                                    </a>
                                                </div>
                                            </div>
                                        }
                                    }).collect_view()}
                                </div>
                            }.into_any()
                        }
                    }}
                </section>

                // Serene Desktop App download section (Windows & Linux)
                <DesktopDownloadCard />
            </main>
        </div>
    }
}

fn short_date(iso: &str) -> String {
    if iso.len() >= 10 {
        iso[..10].to_string()
    } else if iso.is_empty() {
        "—".to_string()
    } else {
        iso.to_string()
    }
}
