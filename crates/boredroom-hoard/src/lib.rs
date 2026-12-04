mod helpers;
mod styles;

use boredroom_core::{clean_display_name, AppId, BoredError, FileRecord};
use boredroom_storage::{
    app_icon_svg, format_bytes, icon_close, icon_external_link, icon_plus, icon_search,
    trigger_download_bytes, HeaderActions, HeaderCenter, IndependentAppHeader, VirtualDrive,
    WorkspaceContext,
};
use helpers::{
    build_file_preview, compute_storage_breakdown, file_raw_bytes, filter_and_sort_files,
    format_folder_label, format_short_ts, human_kind_label, is_user_visible_file,
    prepare_uploaded_file, DriveView, FilePreview, LayoutMode, SortField,
};
use leptos::ev;
use leptos::html;
use leptos::prelude::*;
use styles::HOARD_CSS;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;

fn icon_clock() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="9"/>
            <polyline points="12 7 12 12 15.5 14"/>
        </svg>
    }
}

fn icon_drive() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2.5"/>
            <line x1="3" y1="14" x2="21" y2="14"/>
            <line x1="7" y1="17" x2="7.01" y2="17"/>
        </svg>
    }
}

fn icon_folder() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>
        </svg>
    }
}

fn icon_star(filled: bool) -> impl IntoView {
    if filled {
        view! {
            <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
            </svg>
        }
        .into_any()
    } else {
        view! {
            <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
            </svg>
        }
        .into_any()
    }
}

fn icon_trash() -> impl IntoView {
    view! {
        <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
        </svg>
    }
}

fn icon_upload() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="17 8 12 3 7 8"/>
            <line x1="12" y1="3" x2="12" y2="15"/>
        </svg>
    }
}

fn icon_download() -> impl IntoView {
    view! {
        <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
    }
}

fn icon_archive() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="4" width="20" height="5" rx="1.5"/>
            <path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/>
            <path d="M10 13h4"/>
        </svg>
    }
}

fn icon_grid() -> impl IntoView {
    view! {
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="7" height="7" rx="1.2"/>
            <rect x="14" y="3" width="7" height="7" rx="1.2"/>
            <rect x="14" y="14" width="7" height="7" rx="1.2"/>
            <rect x="3" y="14" width="7" height="7" rx="1.2"/>
        </svg>
    }
}

fn icon_list() -> impl IntoView {
    view! {
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <line x1="8" y1="6" x2="21" y2="6"/>
            <line x1="8" y1="12" x2="21" y2="12"/>
            <line x1="8" y1="18" x2="21" y2="18"/>
            <line x1="3" y1="6" x2="3.01" y2="6"/>
            <line x1="3" y1="12" x2="3.01" y2="12"/>
            <line x1="3" y1="18" x2="3.01" y2="18"/>
        </svg>
    }
}

fn icon_info() -> impl IntoView {
    view! {
        <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="9"/>
            <line x1="12" y1="16" x2="12" y2="12"/>
            <line x1="12" y1="8" x2="12.01" y2="8"/>
        </svg>
    }
}

fn icon_restore() -> impl IntoView {
    view! {
        <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="1 4 1 10 7 10"/>
            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
        </svg>
    }
}

fn icon_drop_upload() -> impl IntoView {
    view! {
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="17 8 12 3 7 8"/>
            <line x1="12" y1="3" x2="12" y2="15"/>
        </svg>
    }
}

fn app_icon_tile_style(app: AppId) -> String {
    format!(
        "color:{};background:color-mix(in srgb, {} 11%, transparent);",
        app.accent_color(),
        app.accent_color()
    )
}

#[component]
pub fn HoardApp() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();

    let current_view = RwSignal::new(DriveView::All);
    let search_query = RwSignal::new(String::new());
    let sort_field = RwSignal::new(SortField::Updated);
    let sort_asc = RwSignal::new(false);
    let layout_mode = RwSignal::new(LayoutMode::Grid);
    let selected_file_id = RwSignal::new(Option::<String>::None);
    let drag_depth = RwSignal::new(0i32);
    let is_dragging = Signal::derive(move || drag_depth.get() > 0);

    // Header popover states
    let new_menu_open = RwSignal::new(false);
    let backup_menu_open = RwSignal::new(false);

    // Inline folder creation
    let adding_folder = RwSignal::new(false);
    let new_folder_name = RwSignal::new(String::new());

    // Inspector editable state
    let rename_draft = RwSignal::new(String::new());
    let snapshot_label = RwSignal::new(String::new());
    let tag_draft = RwSignal::new(String::new());

    let upload_input_ref = NodeRef::<html::Input>::new();
    let zip_input_ref = NodeRef::<html::Input>::new();

    // If navigated directly to `#/hoard/<file_id>`, open that file in the Inspector.
    Effect::new(move |_| {
        if let Some(id) = ctx.active_file_id.get() {
            let is_hoard_file = ctx
                .drive
                .with_untracked(|d| d.get_file(&id).is_some_and(|f| f.app == AppId::Hoard));
            if is_hoard_file {
                selected_file_id.set(Some(id));
            }
        }
    });

    // Keep rename_draft synchronized with the selected file's clean display name.
    Effect::new(move |_| {
        if let Some(id) = selected_file_id.get() {
            if let Some(display) = ctx
                .drive
                .with_untracked(|d| d.get_file(&id).map(|f| f.display_name()))
            {
                rename_draft.set(display);
            }
        }
    });

    let visible_files = Memo::new(move |_| {
        let view = current_view.get();
        let q = search_query.get();
        let sf = sort_field.get();
        let asc = sort_asc.get();
        ctx.drive
            .with(|d| filter_and_sort_files(d, &view, &q, sf, asc))
    });

    let total_active_files = Memo::new(move |_| {
        ctx.drive.with(|d| {
            d.list_files(false)
                .into_iter()
                .filter(|f| is_user_visible_file(f))
                .count()
        })
    });

    let selected_file = Memo::new(move |_| {
        let id = selected_file_id.get()?;
        ctx.drive.with(|d| d.get_file(&id).cloned())
    });

    let storage_segments = Memo::new(move |_| ctx.drive.with(compute_storage_breakdown));

    let header_title = Signal::derive(move || current_view.get().label());
    let header_status = Signal::derive(move || {
        let n = visible_files.with(Vec::len);
        if n == 0 {
            String::new()
        } else if n == 1 {
            "1 item".to_string()
        } else {
            format!("{n} items")
        }
    });

    let handle_file_list = move |files: web_sys::FileList, explicit_folder: Option<String>| {
        let count = files.length();
        for idx in 0..count {
            let Some(file) = files.item(idx) else {
                continue;
            };
            let fname = file.name();
            let folder_override = explicit_folder.clone();
            let Ok(reader) = web_sys::FileReader::new() else {
                continue;
            };
            let reader_clone = reader.clone();
            let on_load = Closure::once(move |_ev: web_sys::Event| {
                let Ok(res) = reader_clone.result() else {
                    return;
                };
                let bytes = js_sys::Uint8Array::new(&res).to_vec();
                let lower = fname.to_ascii_lowercase();
                if lower.ends_with(".zip") {
                    match VirtualDrive::import_zip(&bytes) {
                        Ok(imported) => {
                            let imported_count = imported.files.len();
                            ctx.update_drive(|d| {
                                for f in imported.files {
                                    d.upsert_file(f);
                                }
                            });
                            ctx.toast_info(
                                format!("Imported {fname}"),
                                format!("Merged {imported_count} file(s) into Drive."),
                            );
                        }
                        Err(e) => ctx.toast_error(&e),
                    }
                    return;
                }

                let prepared = prepare_uploaded_file(&fname, &bytes);
                let target_folder = folder_override
                    .unwrap_or_else(|| prepared.app.default_folder().to_string());
                let display = clean_display_name(&prepared.name);
                let mut created_id = None;
                ctx.update_drive(|d| {
                    let mut rec = d.create_file(
                        prepared.name.clone(),
                        &target_folder,
                        prepared.app,
                        prepared.content,
                        prepared.is_base64,
                    );
                    rec.mime_type = prepared.mime_type;
                    created_id = Some(rec.id.clone());
                    d.upsert_file(rec);
                });
                selected_file_id.set(created_id);
                ctx.toast_info(
                    format!("Uploaded {display}"),
                    format!(
                        "{} saved to {}",
                        format_bytes(bytes.len()),
                        format_folder_label(&target_folder)
                    ),
                );
            });
            reader.set_onload(Some(on_load.as_ref().unchecked_ref()));
            on_load.forget();
            let _ = reader.read_as_array_buffer(&file);
        }
    };

    let on_upload_change = move |ev: ev::Event| {
        let Some(target) = ev.target() else { return };
        let Ok(input) = target.dyn_into::<web_sys::HtmlInputElement>() else {
            return;
        };
        if let Some(files) = input.files() {
            let folder = match current_view.get_untracked() {
                DriveView::Folder(f) => Some(f),
                _ => None,
            };
            handle_file_list(files, folder);
        }
        input.set_value("");
    };

    let on_zip_import_change = move |ev: ev::Event| {
        let Some(target) = ev.target() else { return };
        let Ok(input) = target.dyn_into::<web_sys::HtmlInputElement>() else {
            return;
        };
        let Some(files) = input.files() else { return };
        let Some(file) = files.item(0) else { return };
        let fname = file.name();
        let Ok(reader) = web_sys::FileReader::new() else {
            return;
        };
        let reader_clone = reader.clone();
        let on_load = Closure::once(move |_ev: web_sys::Event| {
            let Ok(res) = reader_clone.result() else {
                return;
            };
            let bytes = js_sys::Uint8Array::new(&res).to_vec();
            match VirtualDrive::import_zip(&bytes) {
                Ok(restored) => {
                    let count = restored.files.len();
                    ctx.drive.set(restored);
                    ctx.save_drive();
                    selected_file_id.set(None);
                    ctx.toast_info(
                        format!("Restored {fname}"),
                        format!("Loaded {count} file(s) from archive."),
                    );
                }
                Err(err) => ctx.toast_error(&err),
            }
        });
        reader.set_onload(Some(on_load.as_ref().unchecked_ref()));
        on_load.forget();
        let _ = reader.read_as_array_buffer(&file);
        input.set_value("");
    };

    let on_drop = move |ev: ev::DragEvent| {
        ev.prevent_default();
        drag_depth.set(0);
        if let Some(dt) = ev.data_transfer() {
            if let Some(files) = dt.files() {
                if files.length() > 0 {
                    let folder = match current_view.get_untracked() {
                        DriveView::Folder(f) => Some(f),
                        _ => None,
                    };
                    handle_file_list(files, folder);
                }
            }
        }
    };

    let create_folder_submit = move |_| {
        let raw = new_folder_name.get().trim().to_string();
        if raw.is_empty() {
            adding_folder.set(false);
            return;
        }
        let mut created = String::new();
        ctx.update_drive(|d| {
            created = d.create_folder(&raw);
        });
        current_view.set(DriveView::Folder(created.clone()));
        new_folder_name.set(String::new());
        adding_folder.set(false);
        ctx.toast_info(format!("Created folder {}", format_folder_label(&created)), "");
    };

    let download_file = move |file: &FileRecord| {
        let bytes = file_raw_bytes(file);
        let display = file.display_name();
        match trigger_download_bytes(&file.name, &file.mime_type, &bytes) {
            Ok(()) => ctx.toast_info(
                format!("Downloaded {display}"),
                format_bytes(bytes.len()),
            ),
            Err(e) => ctx.toast_error(&e),
        }
    };

    let open_or_inspect = move |file_id: &str, app: AppId, is_trashed: bool| {
        if is_trashed || app == AppId::Hoard {
            selected_file_id.set(Some(file_id.to_string()));
        } else {
            ctx.open_file(file_id);
        }
    };

    let toggle_sort_column = move |field: SortField| {
        if sort_field.get_untracked() == field {
            sort_asc.update(|a| *a = !*a);
        } else {
            sort_field.set(field);
            sort_asc.set(field == SortField::Name || field == SortField::App);
        }
    };

    #[cfg(target_arch = "wasm32")]
    {
        let key_cleanup = StoredValue::new_local(install_hoard_escape_handler(
            new_menu_open,
            backup_menu_open,
            adding_folder,
            selected_file_id,
        ));
        on_cleanup(move || {
            if let Some(unsub) = key_cleanup.write_value().take() {
                unsub();
            }
        });
    }

    view! {
        <div
            class="hrd-shell"
            on:dragenter=move |ev: ev::DragEvent| {
                ev.prevent_default();
                drag_depth.update(|d| *d += 1);
            }
            on:dragover=move |ev: ev::DragEvent| {
                ev.prevent_default();
            }
            on:dragleave=move |ev: ev::DragEvent| {
                ev.prevent_default();
                drag_depth.update(|d| *d = (*d - 1).max(0));
            }
            on:drop=on_drop
        >
            <style>{HOARD_CSS}</style>

            // Hidden real desktop file inputs
            <input
                node_ref=upload_input_ref
                type="file"
                multiple
                style="display:none;"
                on:change=on_upload_change
            />
            <input
                node_ref=zip_input_ref
                type="file"
                accept=".zip,application/zip"
                style="display:none;"
                on:change=on_zip_import_change
            />

            // Unified 48px Apple/Notion Independent App Header
            <IndependentAppHeader
                app=AppId::Hoard
                title=header_title
                status=header_status
            >
                <HeaderCenter slot>
                    <div class="hrd-header-center">
                        <div class="hrd-search-box">
                            {icon_search()}
                            <input
                                class="hrd-search-input"
                                type="text"
                                aria-label="Search files"
                                placeholder="Search drive..."
                                prop:value=move || search_query.get()
                                on:input=move |ev| search_query.set(event_target_value(&ev))
                                on:keydown=move |ev: ev::KeyboardEvent| {
                                    if ev.key() == "Escape" {
                                        search_query.set(String::new());
                                    }
                                }
                            />
                            <Show when=move || !search_query.get().is_empty()>
                                <button
                                    class="hrd-search-clear"
                                    title="Clear search"
                                    aria-label="Clear search"
                                    on:click=move |_| search_query.set(String::new())
                                >
                                    "×"
                                </button>
                            </Show>
                        </div>

                        <div class="br-segmented" role="group" aria-label="View layout">
                            <button
                                class=move || {
                                    if layout_mode.get() == LayoutMode::Grid {
                                        "br-segmented-btn active"
                                    } else {
                                        "br-segmented-btn"
                                    }
                                }
                                title="Icon grid view"
                                on:click=move |_| layout_mode.set(LayoutMode::Grid)
                            >
                                {icon_grid()}
                                <span>"Grid"</span>
                            </button>
                            <button
                                class=move || {
                                    if layout_mode.get() == LayoutMode::List {
                                        "br-segmented-btn active"
                                    } else {
                                        "br-segmented-btn"
                                    }
                                }
                                title="List view"
                                on:click=move |_| layout_mode.set(LayoutMode::List)
                            >
                                {icon_list()}
                                <span>"List"</span>
                            </button>
                        </div>
                    </div>
                </HeaderCenter>

                <HeaderActions slot>
                    <button
                        class="br-tool-btn"
                        title="Upload files from your device"
                        on:click=move |_| {
                            new_menu_open.set(false);
                            backup_menu_open.set(false);
                            if let Some(el) = upload_input_ref.get() {
                                el.click();
                            }
                        }
                    >
                        {icon_upload()}
                        <span>"Upload"</span>
                    </button>

                    // New Blank File / Folder Popover Menu
                    <div class="br-popover-anchor">
                        <button
                            class=move || if new_menu_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                            title="Create a new blank file or folder"
                            on:click=move |ev: ev::MouseEvent| {
                                ev.stop_propagation();
                                backup_menu_open.set(false);
                                new_menu_open.update(|v| *v = !*v);
                            }
                        >
                            {icon_plus()}
                            <span>"New"</span>
                        </button>

                        <Show when=move || new_menu_open.get()>
                            <div
                                class="br-popover-backdrop"
                                on:click=move |_| new_menu_open.set(false)
                            />
                            <div
                                class="br-popover br-menu br-menu-right"
                                on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                            >
                                <div class="br-menu-label">"New Blank"</div>
                                {[
                                    (AppId::Typo, "Document"),
                                    (AppId::Cellmate, "Spreadsheet"),
                                    (AppId::Slideways, "Presentation"),
                                    (AppId::Napkin, "Note"),
                                    (AppId::RedTape, "Form"),
                                ]
                                .into_iter()
                                .map(|(app, label)| {
                                    view! {
                                        <button
                                            class="br-menu-item"
                                            on:click=move |_| {
                                                new_menu_open.set(false);
                                                ctx.create_blank_file_for_app(app);
                                            }
                                        >
                                            <span class="br-menu-item-left">
                                                <span style=format!("color:{};display:inline-flex;", app.accent_color())>
                                                    {app_icon_svg(app, 14)}
                                                </span>
                                                <span>{label}</span>
                                            </span>
                                            <span class="br-menu-shortcut">{app.name()}</span>
                                        </button>
                                    }
                                })
                                .collect_view()}

                                <div class="br-menu-sep"></div>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        new_menu_open.set(false);
                                        adding_folder.set(true);
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        {icon_folder()}
                                        <span>"New Folder"</span>
                                    </span>
                                </button>
                            </div>
                        </Show>
                    </div>

                    // Backup / Restore ZIP Popover Menu
                    <div class="br-popover-anchor">
                        <button
                            class=move || if backup_menu_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                            title="Export or restore ZIP backup"
                            on:click=move |ev: ev::MouseEvent| {
                                ev.stop_propagation();
                                new_menu_open.set(false);
                                backup_menu_open.update(|v| *v = !*v);
                            }
                        >
                            {icon_archive()}
                            <span>"Backup"</span>
                        </button>

                        <Show when=move || backup_menu_open.get()>
                            <div
                                class="br-popover-backdrop"
                                on:click=move |_| backup_menu_open.set(false)
                            />
                            <div
                                class="br-popover br-menu br-menu-right"
                                on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                            >
                                <div class="br-menu-label">"Workspace Archive"</div>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        backup_menu_open.set(false);
                                        ctx.export_workspace_zip();
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        {icon_download()}
                                        <span>"Export Backup (.zip)"</span>
                                    </span>
                                </button>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        backup_menu_open.set(false);
                                        if let Some(el) = zip_input_ref.get() {
                                            el.click();
                                        }
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        {icon_upload()}
                                        <span>"Restore from ZIP..."</span>
                                    </span>
                                </button>
                                <div class="br-menu-sep"></div>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        backup_menu_open.set(false);
                                        ctx.load_demo_workspace();
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        <span>"Load Sample Workspace"</span>
                                    </span>
                                </button>
                            </div>
                        </Show>
                    </div>
                </HeaderActions>
            </IndependentAppHeader>

            <div class="hrd-workspace">
                // Clean macOS Finder Sidebar
                <aside class="hrd-sidebar" aria-label="Drive locations">
                    <div class="hrd-side-section">
                        <div class="hrd-side-heading">"Locations"</div>

                        <button
                            class=move || if current_view.get() == DriveView::Recent { "hrd-side-item active" } else { "hrd-side-item" }
                            on:click=move |_| current_view.set(DriveView::Recent)
                        >
                            <span class="hrd-side-item-left">
                                <span class="hrd-side-icon">{icon_clock()}</span>
                                <span class="hrd-side-item-label">"Recents"</span>
                            </span>
                            <span class="hrd-side-count">
                                {move || {
                                    let n = total_active_files.get();
                                    if n > 0 { n.to_string() } else { String::new() }
                                }}
                            </span>
                        </button>

                        <button
                            class=move || if current_view.get() == DriveView::All { "hrd-side-item active" } else { "hrd-side-item" }
                            on:click=move |_| current_view.set(DriveView::All)
                        >
                            <span class="hrd-side-item-left">
                                <span class="hrd-side-icon">{icon_drive()}</span>
                                <span class="hrd-side-item-label">"All Files"</span>
                            </span>
                            <span class="hrd-side-count">
                                {move || {
                                    let n = total_active_files.get();
                                    if n > 0 { n.to_string() } else { String::new() }
                                }}
                            </span>
                        </button>

                        <button
                            class=move || if current_view.get() == DriveView::Starred { "hrd-side-item active" } else { "hrd-side-item" }
                            on:click=move |_| current_view.set(DriveView::Starred)
                        >
                            <span class="hrd-side-item-left">
                                <span class="hrd-side-icon">{icon_star(false)}</span>
                                <span class="hrd-side-item-label">"Starred"</span>
                            </span>
                            <span class="hrd-side-count">
                                {move || {
                                    let n = ctx.drive.with(|d| {
                                        d.starred_files()
                                            .into_iter()
                                            .filter(|f| is_user_visible_file(f))
                                            .count()
                                    });
                                    if n > 0 { n.to_string() } else { String::new() }
                                }}
                            </span>
                        </button>

                        <button
                            class=move || if current_view.get() == DriveView::Trash { "hrd-side-item active" } else { "hrd-side-item" }
                            on:click=move |_| current_view.set(DriveView::Trash)
                        >
                            <span class="hrd-side-item-left">
                                <span class="hrd-side-icon">{icon_trash()}</span>
                                <span class="hrd-side-item-label">"Trash"</span>
                            </span>
                            <span class="hrd-side-count">
                                {move || {
                                    let n = ctx.drive.with(|d| {
                                        d.trashed_files()
                                            .into_iter()
                                            .filter(|f| is_user_visible_file(f))
                                            .count()
                                    });
                                    if n > 0 { n.to_string() } else { String::new() }
                                }}
                            </span>
                        </button>
                    </div>

                    <div class="hrd-side-section">
                        <div class="hrd-side-heading">
                            <span>"Folders"</span>
                            <button
                                class="hrd-side-add-btn"
                                title="New folder"
                                aria-label="New folder"
                                on:click=move |_| adding_folder.update(|v| *v = !*v)
                            >
                                {icon_plus()}
                            </button>
                        </div>

                        <Show when=move || adding_folder.get()>
                            <div class="hrd-folder-create">
                                <input
                                    class="hrd-folder-input"
                                    type="text"
                                    placeholder="Folder name"
                                    prop:value=move || new_folder_name.get()
                                    on:input=move |ev| new_folder_name.set(event_target_value(&ev))
                                    on:keydown=move |ev: ev::KeyboardEvent| {
                                        if ev.key() == "Enter" {
                                            create_folder_submit(());
                                        } else if ev.key() == "Escape" {
                                            adding_folder.set(false);
                                        }
                                    }
                                />
                                <button
                                    class="br-btn br-btn-primary br-btn-sm"
                                    on:click=move |_| create_folder_submit(())
                                >
                                    "Add"
                                </button>
                            </div>
                        </Show>

                        {move || {
                            let folders: Vec<(String, usize)> = ctx.drive.with(|d| {
                                d.folders
                                    .iter()
                                    .filter(|p| p.as_str() != "/")
                                    .map(|p| {
                                        let count = d
                                            .files_in_folder(p)
                                            .into_iter()
                                            .filter(|f| is_user_visible_file(f))
                                            .count();
                                        (p.clone(), count)
                                    })
                                    .collect()
                            });
                            folders
                                .into_iter()
                                .map(|(folder, count)| {
                                    let f_click = folder.clone();
                                    let f_active = folder.clone();
                                    let label = format_folder_label(&folder);
                                    view! {
                                        <button
                                            class=move || {
                                                if current_view.get() == DriveView::Folder(f_active.clone()) {
                                                    "hrd-side-item active"
                                                } else {
                                                    "hrd-side-item"
                                                }
                                            }
                                            on:click=move |_| current_view.set(DriveView::Folder(f_click.clone()))
                                        >
                                            <span class="hrd-side-item-left">
                                                <span class="hrd-side-icon">{icon_folder()}</span>
                                                <span class="hrd-side-item-label">{label}</span>
                                            </span>
                                            <span class="hrd-side-count">
                                                {if count > 0 { count.to_string() } else { String::new() }}
                                            </span>
                                        </button>
                                    }
                                })
                                .collect_view()
                        }}
                    </div>

                    // Quiet Local Storage Footer
                    <div class="hrd-storage-foot">
                        <div class="hrd-storage-row">
                            <span>"Local Drive"</span>
                            <span style="font-variant-numeric:tabular-nums;">
                                {move || ctx.drive.with(|d| format_bytes(d.total_bytes()))}
                            </span>
                        </div>
                        <div class="hrd-storage-bar" title="Storage usage by file type">
                            {move || {
                                storage_segments
                                    .get()
                                    .into_iter()
                                    .map(|seg| {
                                        let w = seg.percent.max(2.0);
                                        view! {
                                            <div
                                                title=format!(
                                                    "{}: {} ({} files)",
                                                    seg.app.name(),
                                                    format_bytes(seg.bytes),
                                                    seg.count
                                                )
                                                style=format!("width:{w:.1}%;background:{};opacity:0.75;", seg.app.accent_color())
                                            />
                                        }
                                    })
                                    .collect_view()
                            }}
                        </div>
                        <div class="hrd-storage-sub">
                            {move || {
                                let n = total_active_files.get();
                                if n == 1 {
                                    "1 file stored locally".to_string()
                                } else {
                                    format!("{n} files stored locally")
                                }
                            }}
                        </div>
                    </div>
                </aside>

                // Main Finder Canvas
                <section class="hrd-main">
                    // Razor-clean 38px Sub-Toolbar
                    <div class="br-tool-bar hrd-subbar">
                        <div class="hrd-subbar-left">
                            {move || {
                                let q = search_query.get();
                                if !q.trim().is_empty() {
                                    view! {
                                        <span class="hrd-crumb">{format!("Search: \"{}\"", q.trim())}</span>
                                        <button
                                            class="br-tool-btn"
                                            on:click=move |_| search_query.set(String::new())
                                        >
                                            "Clear"
                                        </button>
                                    }.into_any()
                                } else {
                                    match current_view.get() {
                                        DriveView::Folder(path) => view! {
                                            <span class="hrd-crumb-meta">"Drive"</span>
                                            <span class="hrd-crumb-meta">"/"</span>
                                            <span class="hrd-crumb">{format_folder_label(&path)}</span>
                                        }.into_any(),
                                        DriveView::Recent => view! {
                                            <span class="hrd-crumb-meta">"Recently modified"</span>
                                        }.into_any(),
                                        DriveView::Starred => view! {
                                            <span class="hrd-crumb-meta">"Starred items"</span>
                                        }.into_any(),
                                        DriveView::Trash => view! {
                                            <span class="hrd-crumb-meta">"Deleted items"</span>
                                        }.into_any(),
                                        DriveView::All => view! {
                                            <span class="hrd-crumb-meta">"Local Drive"</span>
                                        }.into_any(),
                                    }
                                }
                            }}

                            <Show when=move || {
                                current_view.get() == DriveView::Trash
                                    && ctx.drive.with(|d| !d.trashed_files().is_empty())
                            }>
                                <span class="br-tool-sep"></span>
                                <button
                                    class="br-btn br-btn-danger br-btn-sm"
                                    on:click=move |_| {
                                        let mut n = 0usize;
                                        ctx.update_drive(|d| n = d.empty_trash());
                                        selected_file_id.set(None);
                                        ctx.toast_info(
                                            format!("Emptied trash ({n} removed)"),
                                            "",
                                        );
                                    }
                                >
                                    "Empty Trash"
                                </button>
                            </Show>
                        </div>

                        <div class="hrd-subbar-right">
                            <select
                                class="br-tool-select"
                                aria-label="Sort files by"
                                prop:value=move || sort_field.get().as_str()
                                on:change=move |ev| sort_field.set(SortField::from_str(&event_target_value(&ev)))
                            >
                                <option value="updated">"Date Modified"</option>
                                <option value="name">"Name"</option>
                                <option value="app">"Kind"</option>
                                <option value="size">"Size"</option>
                            </select>

                            <button
                                class="br-tool-btn"
                                title="Reverse sort order"
                                on:click=move |_| sort_asc.update(|a| *a = !*a)
                            >
                                {move || if sort_asc.get() { "↑" } else { "↓" }}
                            </button>

                            <Show when=move || selected_file.get().is_some()>
                                <span class="br-tool-sep"></span>
                                <button
                                    class="br-tool-btn active"
                                    title="Close Inspector"
                                    on:click=move |_| selected_file_id.set(None)
                                >
                                    {icon_info()}
                                    <span>"Inspector"</span>
                                </button>
                            </Show>
                        </div>
                    </div>

                    <div class="hrd-content">
                        {move || {
                            let files = visible_files.get();
                            if files.is_empty() {
                                let view_now = current_view.get();
                                let has_query = !search_query.get().trim().is_empty();
                                let drive_is_blank = total_active_files.get() == 0;

                                if drive_is_blank && !has_query && view_now != DriveView::Trash && view_now != DriveView::Starred {
                                    return view! {
                                        <div class="hrd-empty">
                                            <div class="hrd-empty-icon">{icon_folder()}</div>
                                            <h2 class="hrd-empty-title">"Your drive is empty."</h2>
                                            <p class="hrd-empty-sub">
                                                "Drop files here to upload, or create a blank document or spreadsheet to get started."
                                            </p>
                                            <div class="hrd-empty-actions">
                                                <button
                                                    class="br-btn br-btn-primary br-btn-sm"
                                                    on:click=move |_| {
                                                        if let Some(el) = upload_input_ref.get() {
                                                            el.click();
                                                        }
                                                    }
                                                >
                                                    {icon_upload()}
                                                    <span>"Upload Files"</span>
                                                </button>
                                                <button
                                                    class="br-btn br-btn-sm"
                                                    on:click=move |_| {
                                                        ctx.create_blank_file_for_app(AppId::Typo);
                                                    }
                                                >
                                                    "New Document"
                                                </button>
                                                <button
                                                    class="br-btn br-btn-sm"
                                                    on:click=move |_| {
                                                        ctx.create_blank_file_for_app(AppId::Cellmate);
                                                    }
                                                >
                                                    "New Spreadsheet"
                                                </button>
                                            </div>
                                            <div class="hrd-empty-sample">
                                                "Want to explore first? "
                                                <button
                                                    class="br-inline-link"
                                                    on:click=move |_| ctx.load_demo_workspace()
                                                >
                                                    "Load sample workspace"
                                                </button>
                                            </div>
                                        </div>
                                    }
                                    .into_any();
                                }

                                let (headline, sub) = if has_query {
                                    (
                                        "No matching files.",
                                        "Try a different search term or check another location.",
                                    )
                                } else {
                                    match view_now {
                                        DriveView::Trash => (
                                            "Trash is empty.",
                                            "Files you delete appear here until you empty the trash.",
                                        ),
                                        DriveView::Starred => (
                                            "No starred files.",
                                            "Star important files to keep them easy to reach.",
                                        ),
                                        _ => (
                                            "This folder is empty.",
                                            "Drop files here or upload from your computer.",
                                        ),
                                    }
                                };

                                return view! {
                                    <div class="hrd-empty">
                                        <div class="hrd-empty-icon">{icon_folder()}</div>
                                        <h2 class="hrd-empty-title">{headline}</h2>
                                        <p class="hrd-empty-sub">{sub}</p>
                                        {(!has_query && view_now != DriveView::Trash && view_now != DriveView::Starred).then(|| view! {
                                            <div class="hrd-empty-actions">
                                                <button
                                                    class="br-btn br-btn-sm"
                                                    on:click=move |_| {
                                                        if let Some(el) = upload_input_ref.get() {
                                                            el.click();
                                                        }
                                                    }
                                                >
                                                    {icon_upload()}
                                                    <span>"Upload Files"</span>
                                                </button>
                                            </div>
                                        })}
                                    </div>
                                }
                                .into_any();
                            }

                            if layout_mode.get() == LayoutMode::Grid {
                                view! {
                                    <div class="hrd-grid">
                                        {files.into_iter().map(|file| {
                                            let display = file.display_name();
                                            let display_title = display.clone();
                                            let kind = human_kind_label(&file);
                                            let app = file.app;
                                            let is_trashed = file.trashed;
                                            let is_starred = file.starred;
                                            let size_str = format_bytes(file.size_bytes);
                                            let folder_lbl = format_folder_label(&file.folder_path);
                                            let version_count = file.versions.len();

                                            let id_click = file.id.clone();
                                            let id_tab = file.id.clone();
                                            let id_insp = file.id.clone();
                                            let id_star = file.id.clone();
                                            let id_trash = file.id.clone();
                                            let id_check = file.id.clone();
                                            let file_dl = file.clone();

                                            let is_selected = move || {
                                                selected_file_id.get().as_deref() == Some(id_check.as_str())
                                            };

                                            view! {
                                                <div
                                                    class=move || if is_selected() { "hrd-card selected" } else { "hrd-card" }
                                                    on:click=move |_| open_or_inspect(&id_click, app, is_trashed)
                                                >
                                                    <div class="hrd-card-top">
                                                        <span class="hrd-file-icon" style=app_icon_tile_style(app)>
                                                            {app_icon_svg(app, 18)}
                                                        </span>

                                                        <div class="hrd-card-quick">
                                                            {(!is_trashed).then(|| {
                                                                let tab_id = id_tab.clone();
                                                                view! {
                                                                    <button
                                                                        class="hrd-icon-action"
                                                                        title="Open in new tab"
                                                                        aria-label="Open in new tab"
                                                                        on:click=move |ev: ev::MouseEvent| {
                                                                            ev.stop_propagation();
                                                                            ctx.open_file_in_new_tab(app, &tab_id);
                                                                        }
                                                                    >
                                                                        {icon_external_link()}
                                                                    </button>
                                                                }
                                                            })}
                                                            <button
                                                                class="hrd-icon-action"
                                                                title="Inspect file & versions"
                                                                aria-label="Inspect file"
                                                                on:click=move |ev: ev::MouseEvent| {
                                                                    ev.stop_propagation();
                                                                    if selected_file_id.get_untracked().as_deref() == Some(id_insp.as_str()) {
                                                                        selected_file_id.set(None);
                                                                    } else {
                                                                        selected_file_id.set(Some(id_insp.clone()));
                                                                    }
                                                                }
                                                            >
                                                                {icon_info()}
                                                            </button>
                                                            <button
                                                                class=if is_starred { "hrd-icon-action starred" } else { "hrd-icon-action" }
                                                                title=if is_starred { "Remove star" } else { "Star file" }
                                                                aria-label="Toggle star"
                                                                on:click=move |ev: ev::MouseEvent| {
                                                                    ev.stop_propagation();
                                                                    ctx.update_drive(|d| { let _ = d.toggle_star(&id_star); });
                                                                }
                                                            >
                                                                {icon_star(is_starred)}
                                                            </button>
                                                        </div>
                                                    </div>

                                                    <div class="hrd-card-title" title=display_title>
                                                        {display}
                                                    </div>

                                                    <div class="hrd-card-foot">
                                                        <div class="hrd-card-meta">
                                                            <span>{kind}</span>
                                                            <span>"·"</span>
                                                            <span>{size_str}</span>
                                                            {(version_count > 0).then(|| view! {
                                                                <>
                                                                    <span>"·"</span>
                                                                    <span>{format!("v{}", version_count + 1)}</span>
                                                                </>
                                                            })}
                                                        </div>

                                                        {(!is_trashed).then(|| {
                                                            let folder_title = folder_lbl.clone();
                                                            view! {
                                                                <span class="hrd-card-folder" title=folder_title>
                                                                    {folder_lbl}
                                                                </span>
                                                            }
                                                        })}

                                                        <div class="hrd-card-foot-actions">
                                                            {is_trashed.then(|| {
                                                                let id_res = id_trash.clone();
                                                                view! {
                                                                    <button
                                                                        class="hrd-icon-action"
                                                                        title="Restore file"
                                                                        aria-label="Restore file"
                                                                        on:click=move |ev: ev::MouseEvent| {
                                                                            ev.stop_propagation();
                                                                            ctx.update_drive(|d| { let _ = d.set_trashed(&id_res, false); });
                                                                            ctx.toast_info("File restored", "");
                                                                        }
                                                                    >
                                                                        {icon_restore()}
                                                                    </button>
                                                                }
                                                            })}
                                                            <button
                                                                class="hrd-icon-action"
                                                                title="Download"
                                                                aria-label="Download file"
                                                                on:click=move |ev: ev::MouseEvent| {
                                                                    ev.stop_propagation();
                                                                    download_file(&file_dl);
                                                                }
                                                            >
                                                                {icon_download()}
                                                            </button>
                                                            <button
                                                                class="hrd-icon-action danger"
                                                                title=if is_trashed { "Delete permanently" } else { "Move to Trash" }
                                                                aria-label=if is_trashed { "Delete permanently" } else { "Move to Trash" }
                                                                on:click=move |ev: ev::MouseEvent| {
                                                                    ev.stop_propagation();
                                                                    if is_trashed {
                                                                        ctx.update_drive(|d| { let _ = d.delete_permanently(&id_trash); });
                                                                        if selected_file_id.get_untracked().as_deref() == Some(id_trash.as_str()) {
                                                                            selected_file_id.set(None);
                                                                        }
                                                                    } else {
                                                                        ctx.update_drive(|d| { let _ = d.set_trashed(&id_trash, true); });
                                                                        ctx.toast_info("Moved to Trash", "");
                                                                    }
                                                                }
                                                            >
                                                                {icon_trash()}
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>
                                            }
                                        }).collect_view()}
                                    </div>
                                }
                                .into_any()
                            } else {
                                view! {
                                    <div class="hrd-list-wrap">
                                        <table class="hrd-table">
                                            <thead>
                                                <tr>
                                                    <th style="width:38%;">
                                                        <button class="hrd-th-btn" on:click=move |_| toggle_sort_column(SortField::Name)>
                                                            <span>"Name"</span>
                                                            {move || (sort_field.get() == SortField::Name).then(|| if sort_asc.get() { "↑" } else { "↓" })}
                                                        </button>
                                                    </th>
                                                    <th style="width:14%;">
                                                        <button class="hrd-th-btn" on:click=move |_| toggle_sort_column(SortField::App)>
                                                            <span>"Kind"</span>
                                                            {move || (sort_field.get() == SortField::App).then(|| if sort_asc.get() { "↑" } else { "↓" })}
                                                        </button>
                                                    </th>
                                                    <th style="width:13%;">"Folder"</th>
                                                    <th style="width:10%;">
                                                        <button class="hrd-th-btn" on:click=move |_| toggle_sort_column(SortField::Size)>
                                                            <span>"Size"</span>
                                                            {move || (sort_field.get() == SortField::Size).then(|| if sort_asc.get() { "↑" } else { "↓" })}
                                                        </button>
                                                    </th>
                                                    <th style="width:13%;">
                                                        <button class="hrd-th-btn" on:click=move |_| toggle_sort_column(SortField::Updated)>
                                                            <span>"Modified"</span>
                                                            {move || (sort_field.get() == SortField::Updated).then(|| if sort_asc.get() { "↑" } else { "↓" })}
                                                        </button>
                                                    </th>
                                                    <th style="width:12%;text-align:right;">""</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {files.into_iter().map(|file| {
                                                    let display = file.display_name();
                                                    let display_title = display.clone();
                                                    let kind = human_kind_label(&file);
                                                    let app = file.app;
                                                    let is_trashed = file.trashed;
                                                    let is_starred = file.starred;
                                                    let version_count = file.versions.len();
                                                    let folder_lbl = format_folder_label(&file.folder_path);
                                                    let size_str = format_bytes(file.size_bytes);
                                                    let updated_str = format_short_ts(&file.updated_at);

                                                    let id_click = file.id.clone();
                                                    let id_tab = file.id.clone();
                                                    let id_insp = file.id.clone();
                                                    let id_star = file.id.clone();
                                                    let id_trash = file.id.clone();
                                                    let id_check = file.id.clone();
                                                    let file_dl = file.clone();

                                                    let is_selected = move || {
                                                        selected_file_id.get().as_deref() == Some(id_check.as_str())
                                                    };

                                                    view! {
                                                        <tr
                                                            class=move || if is_selected() { "selected" } else { "" }
                                                            on:click=move |_| open_or_inspect(&id_click, app, is_trashed)
                                                        >
                                                            <td>
                                                                <div class="hrd-row-name">
                                                                    <span class="hrd-file-icon-sm" style=app_icon_tile_style(app)>
                                                                        {app_icon_svg(app, 13)}
                                                                    </span>
                                                                    <span class="hrd-row-title" title=display_title>
                                                                        {display}
                                                                    </span>
                                                                    {(version_count > 0).then(|| view! {
                                                                        <span class="hrd-ver-tag">
                                                                            {format!("v{}", version_count + 1)}
                                                                        </span>
                                                                    })}
                                                                </div>
                                                            </td>
                                                            <td>{kind}</td>
                                                            <td style="color:var(--text-muted);">{folder_lbl}</td>
                                                            <td class="hrd-mono-cell">{size_str}</td>
                                                            <td class="hrd-mono-cell">{updated_str}</td>
                                                            <td style="text-align:right;">
                                                                <div class="hrd-row-actions">
                                                                    {(!is_trashed).then(|| {
                                                                        let tab_id = id_tab.clone();
                                                                        view! {
                                                                            <button
                                                                                class="hrd-icon-action"
                                                                                title="Open in new tab"
                                                                                aria-label="Open in new tab"
                                                                                on:click=move |ev: ev::MouseEvent| {
                                                                                    ev.stop_propagation();
                                                                                    ctx.open_file_in_new_tab(app, &tab_id);
                                                                                }
                                                                            >
                                                                                {icon_external_link()}
                                                                            </button>
                                                                        }
                                                                    })}
                                                                    <button
                                                                        class="hrd-icon-action"
                                                                        title="Inspect file & versions"
                                                                        aria-label="Inspect file"
                                                                        on:click=move |ev: ev::MouseEvent| {
                                                                            ev.stop_propagation();
                                                                            if selected_file_id.get_untracked().as_deref() == Some(id_insp.as_str()) {
                                                                                selected_file_id.set(None);
                                                                            } else {
                                                                                selected_file_id.set(Some(id_insp.clone()));
                                                                            }
                                                                        }
                                                                    >
                                                                        {icon_info()}
                                                                    </button>
                                                                    <button
                                                                        class=if is_starred { "hrd-icon-action starred" } else { "hrd-icon-action" }
                                                                        title=if is_starred { "Remove star" } else { "Star file" }
                                                                        aria-label="Toggle star"
                                                                        on:click=move |ev: ev::MouseEvent| {
                                                                            ev.stop_propagation();
                                                                            ctx.update_drive(|d| { let _ = d.toggle_star(&id_star); });
                                                                        }
                                                                    >
                                                                        {icon_star(is_starred)}
                                                                    </button>
                                                                    {is_trashed.then(|| {
                                                                        let id_res = id_trash.clone();
                                                                        view! {
                                                                            <button
                                                                                class="hrd-icon-action"
                                                                                title="Restore file"
                                                                                aria-label="Restore file"
                                                                                on:click=move |ev: ev::MouseEvent| {
                                                                                    ev.stop_propagation();
                                                                                    ctx.update_drive(|d| { let _ = d.set_trashed(&id_res, false); });
                                                                                    ctx.toast_info("File restored", "");
                                                                                }
                                                                            >
                                                                                {icon_restore()}
                                                                            </button>
                                                                        }
                                                                    })}
                                                                    <button
                                                                        class="hrd-icon-action"
                                                                        title="Download"
                                                                        aria-label="Download file"
                                                                        on:click=move |ev: ev::MouseEvent| {
                                                                            ev.stop_propagation();
                                                                            download_file(&file_dl);
                                                                        }
                                                                    >
                                                                        {icon_download()}
                                                                    </button>
                                                                    <button
                                                                        class="hrd-icon-action danger"
                                                                        title=if is_trashed { "Delete permanently" } else { "Move to Trash" }
                                                                        aria-label=if is_trashed { "Delete permanently" } else { "Move to Trash" }
                                                                        on:click=move |ev: ev::MouseEvent| {
                                                                            ev.stop_propagation();
                                                                            if is_trashed {
                                                                                ctx.update_drive(|d| { let _ = d.delete_permanently(&id_trash); });
                                                                                if selected_file_id.get_untracked().as_deref() == Some(id_trash.as_str()) {
                                                                                    selected_file_id.set(None);
                                                                                }
                                                                            } else {
                                                                                ctx.update_drive(|d| { let _ = d.set_trashed(&id_trash, true); });
                                                                                ctx.toast_info("Moved to Trash", "");
                                                                            }
                                                                        }
                                                                    >
                                                                        {icon_trash()}
                                                                    </button>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    }
                                                }).collect_view()}
                                            </tbody>
                                        </table>
                                    </div>
                                }
                                .into_any()
                            }
                        }}
                    </div>

                    <Show when=move || is_dragging.get()>
                        <div class="hrd-drop-overlay">
                            {icon_drop_upload()}
                            <div class="hrd-drop-title">"Drop files to upload"</div>
                            <div class="hrd-drop-sub">
                                "PDFs open in Squint, Markdown in Typo, CSV in Cellmate, and ZIP archives restore backups."
                            </div>
                        </div>
                    </Show>
                </section>

                // Finder Inspector & Version History Drawer
                <Show when=move || selected_file.get().is_some()>
                    {move || selected_file.get().map(|file| {
                        let app = file.app;
                        let kind = human_kind_label(&file);
                        let is_trashed = file.trashed;
                        let is_starred = file.starred;
                        let fid_open = file.id.clone();
                        let fid_tab = file.id.clone();
                        let fid_ren = file.id.clone();
                        let fid_ren_enter = file.id.clone();
                        let fid_move = file.id.clone();
                        let fid_star = file.id.clone();
                        let fid_trash = file.id.clone();
                        let fid_snap = file.id.clone();
                        let fid_tag = file.id.clone();
                        let fid_tag_enter = file.id.clone();
                        let file_dl = file.clone();
                        let folders: Vec<String> = ctx.drive.with(|d| d.folders.clone());
                        let preview = build_file_preview(&file);
                        let versions = file.versions.clone();
                        let tags = file.tags.clone();

                        let commit_rename = move |target_id: &str| {
                            let next = rename_draft.get().trim().to_string();
                            let mut res = Ok(());
                            ctx.update_drive(|d| res = d.rename_file(target_id, &next));
                            match res {
                                Ok(()) => ctx.toast_info("Renamed", clean_display_name(&next)),
                                Err(e) => ctx.toast_error(&e),
                            }
                        };

                        let commit_tag = move |target_id: &str| {
                            let t = tag_draft.get().trim().trim_start_matches('#').to_string();
                            if !t.is_empty() {
                                ctx.update_drive(|d| {
                                    if let Some(f) = d.get_file_mut(target_id) {
                                        if !f.tags.contains(&t) {
                                            f.tags.push(t.clone());
                                        }
                                    }
                                });
                                tag_draft.set(String::new());
                            }
                        };

                        view! {
                            <aside class="hrd-inspector" aria-label="File inspector">
                                <div class="hrd-inspector-head">
                                    <div class="hrd-inspector-title">
                                        <span class="hrd-file-icon-sm" style=app_icon_tile_style(app)>
                                            {app_icon_svg(app, 13)}
                                        </span>
                                        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                                            {kind}
                                        </span>
                                    </div>
                                    <div style="display:flex;align-items:center;gap:2px;">
                                        {(!is_trashed).then(|| view! {
                                            <button
                                                class="hrd-icon-action"
                                                title="Open in new tab"
                                                aria-label="Open in new tab"
                                                on:click=move |_| ctx.open_file_in_new_tab(app, &fid_tab)
                                            >
                                                {icon_external_link()}
                                            </button>
                                        })}
                                        <button
                                            class=if is_starred { "hrd-icon-action starred" } else { "hrd-icon-action" }
                                            title=if is_starred { "Remove star" } else { "Star file" }
                                            aria-label="Toggle star"
                                            on:click=move |_| ctx.update_drive(|d| { let _ = d.toggle_star(&fid_star); })
                                        >
                                            {icon_star(is_starred)}
                                        </button>
                                        <button
                                            class="hrd-icon-action"
                                            title="Close Inspector"
                                            aria-label="Close Inspector"
                                            on:click=move |_| selected_file_id.set(None)
                                        >
                                            {icon_close()}
                                        </button>
                                    </div>
                                </div>

                                <div class="hrd-inspector-body">
                                    // Preview (Pure-Rust PDF Thumbnail / Summary / Snippet)
                                    <div class="hrd-insp-section">
                                        <div class="hrd-preview-box">
                                            {match preview {
                                                FilePreview::PdfThumb { svg, pages, title } => view! {
                                                    <div style="display:flex;flex-direction:column;gap:8px;">
                                                        <div class="hrd-pdf-thumb" inner_html=svg></div>
                                                        <div style="font-size:11.5px;color:var(--text-muted);">
                                                            {format!(
                                                                "{} · {} page{}",
                                                                title.unwrap_or_else(|| "PDF Preview".into()),
                                                                pages,
                                                                if pages == 1 { "" } else { "s" }
                                                            )}
                                                        </div>
                                                    </div>
                                                }.into_any(),
                                                FilePreview::Summary { headline, bullets } => view! {
                                                    <div style="display:flex;flex-direction:column;gap:4px;">
                                                        <div style="font-weight:600;color:var(--text-primary);font-size:13px;">
                                                            {headline}
                                                        </div>
                                                        {bullets.into_iter().map(|b| view! {
                                                            <div style="font-size:12px;color:var(--text-secondary);line-height:1.45;">
                                                                {b}
                                                            </div>
                                                        }).collect_view()}
                                                    </div>
                                                }.into_any(),
                                                FilePreview::CodeSnippet(snippet) => view! {
                                                    <pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-family:var(--font-mono);font-size:11px;color:var(--text-secondary);max-height:150px;overflow:auto;">
                                                        {snippet}
                                                    </pre>
                                                }.into_any(),
                                            }}
                                        </div>
                                    </div>

                                    // Primary Actions
                                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                        {if !is_trashed {
                                            view! {
                                                <button
                                                    class="br-btn br-btn-primary br-btn-sm"
                                                    style="flex:1;"
                                                    on:click=move |_| ctx.open_file(&fid_open)
                                                >
                                                    {format!("Open in {}", app.name())}
                                                </button>
                                            }.into_any()
                                        } else {
                                            let id_r = fid_trash.clone();
                                            view! {
                                                <button
                                                    class="br-btn br-btn-primary br-btn-sm"
                                                    style="flex:1;"
                                                    on:click=move |_| {
                                                        ctx.update_drive(|d| { let _ = d.set_trashed(&id_r, false); });
                                                        ctx.toast_info("File restored", "");
                                                    }
                                                >
                                                    "Restore"
                                                </button>
                                            }.into_any()
                                        }}
                                        <button
                                            class="br-btn br-btn-sm"
                                            on:click=move |_| download_file(&file_dl)
                                        >
                                            "Download"
                                        </button>
                                        <button
                                            class="br-btn br-btn-danger br-btn-sm"
                                            on:click=move |_| {
                                                if is_trashed {
                                                    ctx.update_drive(|d| { let _ = d.delete_permanently(&fid_trash); });
                                                    selected_file_id.set(None);
                                                    ctx.toast_info("Deleted permanently", "");
                                                } else {
                                                    ctx.update_drive(|d| { let _ = d.set_trashed(&fid_trash, true); });
                                                    ctx.toast_info("Moved to Trash", "");
                                                }
                                            }
                                        >
                                            {if is_trashed { "Delete" } else { "Trash" }}
                                        </button>
                                    </div>

                                    // Rename
                                    <div class="hrd-insp-section">
                                        <label class="hrd-insp-label">"Name"</label>
                                        <div style="display:flex;gap:6px;">
                                            <input
                                                class="br-input"
                                                style="height:30px;font-size:12.5px;"
                                                prop:value=move || rename_draft.get()
                                                on:input=move |ev| rename_draft.set(event_target_value(&ev))
                                                on:keydown=move |ev: ev::KeyboardEvent| {
                                                    if ev.key() == "Enter" {
                                                        commit_rename(&fid_ren_enter);
                                                    }
                                                }
                                            />
                                            <button
                                                class="br-btn br-btn-sm"
                                                style="height:30px;"
                                                on:click=move |_| commit_rename(&fid_ren)
                                            >
                                                "Save"
                                            </button>
                                        </div>
                                    </div>

                                    // Folder Move Selector
                                    <div class="hrd-insp-section">
                                        <label class="hrd-insp-label">"Location"</label>
                                        <select
                                            class="br-select"
                                            style="height:30px;padding:0 8px;font-size:12.5px;"
                                            prop:value=file.folder_path.clone()
                                            on:change=move |ev| {
                                                let dest = event_target_value(&ev);
                                                ctx.update_drive(|d| { let _ = d.move_file(&fid_move, &dest); });
                                                ctx.toast_info("Moved file", format!("Moved to {}", format_folder_label(&dest)));
                                            }
                                        >
                                            {folders.into_iter().map(|folder| {
                                                let sel = folder == file.folder_path;
                                                let f_val = folder.clone();
                                                let f_lbl = format_folder_label(&folder);
                                                view! {
                                                    <option value=f_val selected=sel>{f_lbl}</option>
                                                }
                                            }).collect_view()}
                                        </select>
                                    </div>

                                    // File Information Grid
                                    <div class="hrd-insp-section">
                                        <span class="hrd-insp-label">"Information"</span>
                                        <div class="hrd-meta-grid">
                                            <div>
                                                <div class="hrd-meta-k">"Kind"</div>
                                                <div class="hrd-meta-v">{kind}</div>
                                            </div>
                                            <div>
                                                <div class="hrd-meta-k">"Size"</div>
                                                <div class="hrd-meta-v">{format_bytes(file.size_bytes)}</div>
                                            </div>
                                            <div>
                                                <div class="hrd-meta-k">"Modified"</div>
                                                <div class="hrd-meta-v">{format_short_ts(&file.updated_at)}</div>
                                            </div>
                                            <div>
                                                <div class="hrd-meta-k">"Application"</div>
                                                <div class="hrd-meta-v">{app.name()}</div>
                                            </div>
                                        </div>
                                    </div>

                                    // Tags
                                    <div class="hrd-insp-section">
                                        <span class="hrd-insp-label">"Tags"</span>
                                        {(!tags.is_empty()).then(|| view! {
                                            <div style="display:flex;flex-wrap:wrap;gap:5px;">
                                                {tags.into_iter().map(|t| {
                                                    let fid_rm = file.id.clone();
                                                    let t_rm = t.clone();
                                                    view! {
                                                        <span class="hrd-tag-chip">
                                                            <span>{t}</span>
                                                            <button
                                                                class="hrd-tag-rm"
                                                                aria-label="Remove tag"
                                                                on:click=move |_| {
                                                                    ctx.update_drive(|d| {
                                                                        if let Some(f) = d.get_file_mut(&fid_rm) {
                                                                            f.tags.retain(|x| x != &t_rm);
                                                                        }
                                                                    });
                                                                }
                                                            >"×"</button>
                                                        </span>
                                                    }
                                                }).collect_view()}
                                            </div>
                                        })}
                                        <div style="display:flex;gap:6px;">
                                            <input
                                                class="br-input"
                                                style="height:28px;font-size:12px;"
                                                placeholder="Add tag..."
                                                prop:value=move || tag_draft.get()
                                                on:input=move |ev| tag_draft.set(event_target_value(&ev))
                                                on:keydown=move |ev: ev::KeyboardEvent| {
                                                    if ev.key() == "Enter" {
                                                        commit_tag(&fid_tag_enter);
                                                    }
                                                }
                                            />
                                            <button
                                                class="br-btn br-btn-sm"
                                                on:click=move |_| commit_tag(&fid_tag)
                                            >
                                                "Add"
                                            </button>
                                        </div>
                                    </div>

                                    // Version History
                                    <div class="hrd-insp-section" style="padding-top:10px;border-top:1px solid var(--border-subtle);">
                                        <span class="hrd-insp-label">
                                            {format!("Version History ({})", versions.len())}
                                        </span>
                                        <div style="display:flex;gap:6px;">
                                            <input
                                                class="br-input"
                                                style="height:28px;font-size:12px;"
                                                placeholder="Snapshot label..."
                                                prop:value=move || snapshot_label.get()
                                                on:input=move |ev| snapshot_label.set(event_target_value(&ev))
                                            />
                                            <button
                                                class="br-btn br-btn-sm"
                                                on:click=move |_| {
                                                    let lbl = snapshot_label.get().trim().to_string();
                                                    let final_lbl = if lbl.is_empty() {
                                                        "Manual snapshot".into()
                                                    } else {
                                                        lbl
                                                    };
                                                    let mut res = Ok(());
                                                    ctx.update_drive(|d| {
                                                        res = d.create_snapshot(&fid_snap, final_lbl.clone()).map(|_| ());
                                                    });
                                                    match res {
                                                        Ok(()) => {
                                                            snapshot_label.set(String::new());
                                                            ctx.toast_info("Snapshot saved", final_lbl);
                                                        }
                                                        Err(e) => ctx.toast_error(&e),
                                                    }
                                                }
                                            >
                                                "Save"
                                            </button>
                                        </div>

                                        {if versions.is_empty() {
                                            view! {
                                                <div style="font-size:12px;color:var(--text-muted);">
                                                    "No saved snapshots yet."
                                                </div>
                                            }.into_any()
                                        } else {
                                            let fid_for_ver = file.id.clone();
                                            view! {
                                                <div style="display:flex;flex-direction:column;gap:6px;">
                                                    {versions.into_iter().rev().map(|ver| {
                                                        let fid_r = fid_for_ver.clone();
                                                        let vid = ver.id.clone();
                                                        let vlabel = ver.label.clone();
                                                        view! {
                                                            <div class="hrd-version-row">
                                                                <div style="min-width:0;flex:1;">
                                                                    <div style="font-weight:500;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                                                                        {ver.label}
                                                                    </div>
                                                                    <div style="font-size:11px;color:var(--text-muted);font-variant-numeric:tabular-nums;">
                                                                        {format!("{} · {}", format_short_ts(&ver.timestamp), format_bytes(ver.size_bytes))}
                                                                    </div>
                                                                </div>
                                                                <button
                                                                    class="br-btn br-btn-sm"
                                                                    on:click=move |_| {
                                                                        let mut res: Result<(), BoredError> = Ok(());
                                                                        ctx.update_drive(|d| {
                                                                            res = d.restore_version(&fid_r, &vid);
                                                                        });
                                                                        match res {
                                                                            Ok(()) => ctx.toast_info("Restored snapshot", vlabel.clone()),
                                                                            Err(e) => ctx.toast_error(&e),
                                                                        }
                                                                    }
                                                                >
                                                                    "Restore"
                                                                </button>
                                                            </div>
                                                        }
                                                    }).collect_view()}
                                                </div>
                                            }.into_any()
                                        }}
                                    </div>
                                </div>
                            </aside>
                        }
                    })}
                </Show>
            </div>
        </div>
    }
}

#[cfg(target_arch = "wasm32")]
fn install_hoard_escape_handler(
    new_menu_open: RwSignal<bool>,
    backup_menu_open: RwSignal<bool>,
    adding_folder: RwSignal<bool>,
    selected_file_id: RwSignal<Option<String>>,
) -> Option<Box<dyn FnOnce()>> {
    let win = web_sys::window()?;
    let cb = Closure::<dyn FnMut(web_sys::KeyboardEvent)>::new(move |ev: web_sys::KeyboardEvent| {
        if ev.key() != "Escape" {
            return;
        }
        if new_menu_open.get_untracked() || backup_menu_open.get_untracked() {
            new_menu_open.set(false);
            backup_menu_open.set(false);
        } else if adding_folder.get_untracked() {
            adding_folder.set(false);
        } else if selected_file_id.get_untracked().is_some() {
            let typing = ev
                .target()
                .and_then(|t| t.dyn_into::<web_sys::Element>().ok())
                .is_some_and(|el| matches!(el.tag_name().as_str(), "INPUT" | "TEXTAREA" | "SELECT"));
            if !typing {
                selected_file_id.set(None);
            }
        }
    });
    let func = cb.as_ref().unchecked_ref::<js_sys::Function>().clone();
    let _ = win.add_event_listener_with_callback("keydown", &func);
    Some(Box::new(move || {
        let _ = win.remove_event_listener_with_callback("keydown", &func);
        drop(cb);
    }))
}

#[cfg(test)]
mod tests {
    use super::helpers::*;
    use boredroom_core::{AppId, FileRecord};
    use boredroom_storage::{VirtualDrive, SAMPLE_SQUINT_FILE_ID};

    #[test]
    fn storage_breakdown_sums_to_100_percent() {
        let drive = VirtualDrive::seeded();
        let segs = compute_storage_breakdown(&drive);
        assert!(!segs.is_empty());
        let sum: f64 = segs.iter().map(|s| s.percent).sum();
        assert!((sum - 100.0).abs() < 0.1);
    }

    #[test]
    fn uploaded_markdown_and_csv_convert_to_native_apps() {
        let md = prepare_uploaded_file("notes.md", b"# Hello\n- [x] Ship Hoard\n");
        assert_eq!(md.app, AppId::Typo);
        assert!(md.name.ends_with(".typo.json"));
        assert!(!md.is_base64);

        let csv = prepare_uploaded_file("budget.csv", b"Item,Cost\nEspresso,420\n");
        assert_eq!(csv.app, AppId::Cellmate);
        assert!(csv.name.ends_with(".cell.json"));
        assert!(csv.content.contains("Espresso"));

        let pdf = prepare_uploaded_file("report.pdf", b"%PDF-1.4\n%%EOF");
        assert_eq!(pdf.app, AppId::Squint);
        assert!(pdf.is_base64);
    }

    #[test]
    fn filter_and_sort_respects_views_and_query() {
        let drive = VirtualDrive::seeded();
        let starred = filter_and_sort_files(&drive, &DriveView::Starred, "", SortField::Name, true);
        assert!(starred.iter().all(|f| f.starred));

        let q = filter_and_sort_files(&drive, &DriveView::All, "handbook", SortField::Size, false);
        assert!(q.iter().any(|f| f.name.contains("Handbook")));
    }

    #[test]
    fn hides_internal_squint_store_and_maps_human_kind_labels() {
        let drive = VirtualDrive::seeded();
        let all = filter_and_sort_files(&drive, &DriveView::All, "", SortField::Name, true);
        assert!(all.iter().all(|f| f.id != SAMPLE_SQUINT_FILE_ID));
        assert!(all
            .iter()
            .all(|f| !f.display_name().ends_with(".typo.json")
                && !f.display_name().ends_with(".cell.json")
                && !f.display_name().ends_with(".deck.json")));

        let doc = FileRecord {
            app: AppId::Typo,
            name: "Plan.typo.json".into(),
            ..Default::default()
        };
        assert_eq!(doc.display_name(), "Plan");
        assert_eq!(human_kind_label(&doc), "Document");

        let pdf = FileRecord {
            app: AppId::Squint,
            name: "Report.pdf".into(),
            ..Default::default()
        };
        assert_eq!(human_kind_label(&pdf), "PDF");
    }
}
