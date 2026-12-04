use boredroom_core::{AppId, ThemeMode};
use leptos::ev;
use leptos::prelude::*;

use crate::context::WorkspaceContext;
use crate::icons::{
    app_icon_svg, icon_external_link, icon_home, icon_moon, icon_more_horizontal, icon_search,
    icon_sun, icon_waffle,
};

/// Optional center slot inside `IndependentAppHeader` (e.g., menus, view switcher, tabs).
#[slot]
pub struct HeaderCenter {
    pub children: Children,
}

/// Optional app-specific right-hand actions slot inside `IndependentAppHeader` (e.g., Export, Share, Present).
#[slot]
pub struct HeaderActions {
    pub children: Children,
}

/// Single unified 48px Apple/Notion translucent titlebar shared by every independent app.
///
/// Rendering `<IndependentAppHeader app=... />` inside an app automatically suppresses the
/// shell fallback header so there is never a double top bar.
#[component]
pub fn IndependentAppHeader(
    /// The independent application rendered in this viewport.
    app: AppId,
    /// Optional reactive document or view title displayed next to the app mark.
    #[prop(optional, into)]
    title: Option<Signal<String>>,
    /// When provided alongside `title`, turns the document title into a borderless inline input.
    #[prop(optional)]
    on_title_change: Option<Callback<String>>,
    /// Optional quiet inline status label (e.g., `"Saved"`, `"142 words"`).
    #[prop(optional, into)]
    status: Option<Signal<String>>,
    /// Optional center menu / segmented-control slot.
    #[prop(optional)]
    header_center: Option<HeaderCenter>,
    /// Optional app-specific right-side actions slot.
    #[prop(optional)]
    header_actions: Option<HeaderActions>,
    /// Internal flag used by the shell fallback bar so it does not suppress itself.
    #[prop(optional)]
    is_fallback: bool,
) -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();
    let overflow_open = RwSignal::new(false);

    if !is_fallback {
        Effect::new(move |_| {
            ctx.header_owner_count.update(|n| *n += 1);
        });
        on_cleanup(move || {
            ctx.header_owner_count.update(|n| *n = n.saturating_sub(1));
        });
    }

    let has_actions = header_actions.is_some();
    let has_title = title.is_some();
    let accent_style = format!(
        "color:{};background:color-mix(in srgb, {} 11%, transparent);",
        app.accent_color(),
        app.accent_color()
    );

    view! {
        <header class="br-app-header" data-app=app.id()>
            // Left: 3x3 Waffle + App identity + optional inline document title + quiet status
            <div class="br-app-header-left">
                <button
                    class=move || if ctx.launcher_open.get() { "br-tool-btn br-waffle-btn active" } else { "br-tool-btn br-waffle-btn" }
                    title="Switch apps or go Home"
                    aria-label="Open App Switcher"
                    on:click=move |ev: ev::MouseEvent| {
                        ev.stop_propagation();
                        overflow_open.set(false);
                        ctx.launcher_open.update(|v| *v = !*v);
                    }
                >
                    {icon_waffle()}
                </button>

                <button
                    class="br-app-badge"
                    title="Return to Boredroom Home"
                    on:click=move |_| {
                        overflow_open.set(false);
                        ctx.go_home();
                    }
                >
                    <span class="br-app-badge-icon" style=accent_style>
                        {app_icon_svg(app, 14)}
                    </span>
                    <span class=if has_title { "br-app-badge-name muted" } else { "br-app-badge-name" }>
                        {app.name()}
                    </span>
                </button>

                {title.map(|title_sig| {
                    view! {
                        <span class="br-app-header-slash">"/"</span>
                        {if let Some(on_change) = on_title_change {
                            view! {
                                <input
                                    class="br-doc-title-input"
                                    type="text"
                                    aria-label="Document title"
                                    placeholder=app.blank_file_title()
                                    prop:value=move || title_sig.get()
                                    on:input=move |ev| {
                                        on_change.run(event_target_value(&ev));
                                    }
                                    on:keydown=move |ev: ev::KeyboardEvent| {
                                        if ev.key() == "Enter" {
                                            #[cfg(target_arch = "wasm32")]
                                            if let Some(target) = ev.target() {
                                                use wasm_bindgen::JsCast;
                                                if let Ok(el) = target.dyn_into::<web_sys::HtmlElement>() {
                                                    let _ = el.blur();
                                                }
                                            }
                                            #[cfg(not(target_arch = "wasm32"))]
                                            let _ = ev;
                                        }
                                    }
                                />
                            }.into_any()
                        } else {
                            view! {
                                <span class="br-doc-title-static">{move || title_sig.get()}</span>
                            }.into_any()
                        }}
                    }
                })}

                {status.map(|status_sig| {
                    view! {
                        <span class="br-doc-status">{move || status_sig.get()}</span>
                    }
                })}
            </div>

            // Center: Optional app menus or view switch
            <div class="br-app-header-center">
                {header_center.map(|slot| (slot.children)())}
            </div>

            // Right: Optional app actions + quiet global utility icons
            <div class="br-app-header-right">
                {header_actions.map(|slot| {
                    view! {
                        <div class="br-app-header-actions">
                            {(slot.children)()}
                        </div>
                    }
                })}

                {has_actions.then(|| view! { <span class="br-tool-sep"></span> })}

                <div class="br-app-header-utils">
                    <button
                        class="br-tool-btn"
                        title="Search apps, files, and commands (Ctrl/Cmd+K)"
                        aria-label="Search"
                        on:click=move |_| {
                            overflow_open.set(false);
                            ctx.launcher_open.set(false);
                            ctx.command_palette_open.set(true);
                        }
                    >
                        {icon_search()}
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

                    <div class="br-popover-anchor">
                        <button
                            class=move || if overflow_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                            title="More options"
                            aria-label="More options"
                            on:click=move |ev: ev::MouseEvent| {
                                ev.stop_propagation();
                                ctx.launcher_open.set(false);
                                overflow_open.update(|v| *v = !*v);
                            }
                        >
                            {icon_more_horizontal()}
                        </button>

                        <Show when=move || overflow_open.get()>
                            <div
                                class="br-popover-backdrop"
                                on:click=move |_| overflow_open.set(false)
                            />
                            <div
                                class="br-popover br-menu br-menu-right"
                                on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                            >
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        overflow_open.set(false);
                                        ctx.go_home();
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        {icon_home()}
                                        <span>"Home Launchpad"</span>
                                    </span>
                                    <span class="br-menu-shortcut">"Alt+0"</span>
                                </button>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        overflow_open.set(false);
                                        ctx.open_current_in_new_tab();
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        {icon_external_link()}
                                        <span>"Open in New Tab"</span>
                                    </span>
                                    <span class="br-menu-shortcut">"↗"</span>
                                </button>

                                <div class="br-menu-sep"></div>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        overflow_open.set(false);
                                        ctx.load_sample_for_app(app);
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        <span>{format!("Load {} Sample", app.name())}</span>
                                    </span>
                                </button>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        overflow_open.set(false);
                                        ctx.quick_capture_open.set(true);
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        <span>"Quick Capture Note"</span>
                                    </span>
                                    <span class="br-menu-shortcut">"Alt+N"</span>
                                </button>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        overflow_open.set(false);
                                        ctx.power_tools_open.update(|v| *v = !*v);
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        <span>"Automation Studio"</span>
                                    </span>
                                    <span class="br-menu-shortcut">"⌘⇧M"</span>
                                </button>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        overflow_open.set(false);
                                        ctx.shortcuts_open.set(true);
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        <span>"Keyboard Shortcuts"</span>
                                    </span>
                                    <span class="br-menu-shortcut">"?"</span>
                                </button>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        overflow_open.set(false);
                                        ctx.settings_open.set(true);
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        <span>"Settings"</span>
                                    </span>
                                    <span class="br-menu-shortcut">"⌘,"</span>
                                </button>

                                <div class="br-menu-sep"></div>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        overflow_open.set(false);
                                        ctx.toggle_panic_mode();
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        <span>"Panic Mode"</span>
                                    </span>
                                    <span class="br-menu-shortcut">"⌘⇧B"</span>
                                </button>
                            </div>
                        </Show>
                    </div>
                </div>
            </div>
        </header>
    }
}
