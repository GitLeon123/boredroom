mod model;
mod styles;

use boredroom_core::{
    new_id, now_iso, AppId, BoredError, CrossAppEvent, FormSubmission, HumorLevel,
};
use boredroom_storage::{
    copy_text_to_clipboard, icon_more_horizontal, icon_plus, trigger_download_bytes,
    HeaderActions, HeaderCenter, IndependentAppHeader, WorkspaceContext, SAMPLE_FORMS_FILE_ID,
};
use leptos::ev;
use leptos::html;
use leptos::prelude::*;
use model::{
    compute_question_stats, decode_shareable_hash, encode_shareable_hash, form_submissions_to_csv,
    is_question_visible, simulate_crowd_responses, validate_submission, FieldType,
    FieldValidationError, StudioForm, StudioQuestion, StudioWorkspace, VisibilityCondition,
};
use std::collections::BTreeMap;
use styles::REDTAPE_CSS;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;

fn svg_sidebar() -> impl IntoView {
    view! {
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2.5"/>
            <line x1="9" y1="3" x2="9" y2="21"/>
        </svg>
    }
}

fn svg_share() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
        </svg>
    }
}

fn svg_copy() -> impl IntoView {
    view! {
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2"/>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
        </svg>
    }
}

fn svg_trash() -> impl IntoView {
    view! {
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
        </svg>
    }
}

fn svg_sparkles() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>
        </svg>
    }
}

fn svg_chart_bar() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="20" x2="18" y2="10"/>
            <line x1="12" y1="20" x2="12" y2="4"/>
            <line x1="6" y1="20" x2="6" y2="14"/>
        </svg>
    }
}

fn svg_check_circle() -> impl IntoView {
    view! {
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
            <polyline points="22 4 12 14.01 9 11.01"/>
        </svg>
    }
}

fn svg_checkbox(checked: bool) -> AnyView {
    if checked {
        view! {
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="4"/>
                <polyline points="9 12 11.5 14.5 16 9.5"/>
            </svg>
        }
        .into_any()
    } else {
        view! {
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="4"/>
            </svg>
        }
        .into_any()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum StudioTab {
    Build,
    Fill,
    Responses,
}

const ACCENT_CHOICES: &[&str] = &[
    "#0071E3", "#1D9A6C", "#C97A00", "#BE185D", "#4F46E5", "#52525B",
];

fn resolve_forms_file_id(ctx: WorkspaceContext) -> Option<String> {
    ctx.drive.with_untracked(|d| {
        if let Some(active) = ctx.active_file_id.get_untracked() {
            if d.get_file(&active)
                .is_some_and(|f| !f.trashed && f.app == AppId::RedTape)
            {
                return Some(active);
            }
        }
        if let Some(first) = d.files_for_app(AppId::RedTape).first() {
            return Some(first.id.clone());
        }
        if d.get_file(SAMPLE_FORMS_FILE_ID).is_some() {
            return Some(SAMPLE_FORMS_FILE_ID.to_string());
        }
        None
    })
}

fn load_workspace(ctx: WorkspaceContext) -> (Option<String>, StudioWorkspace) {
    let target_id = resolve_forms_file_id(ctx);
    if let Some(ref fid) = target_id {
        if let Some(ws) = ctx
            .drive
            .with_untracked(|d| d.load_json_file::<StudioWorkspace>(fid))
            .filter(|ws| !ws.forms.is_empty())
        {
            return (target_id, ws);
        }
    }
    (
        target_id,
        StudioWorkspace {
            forms: vec![StudioForm::new_blank()],
        },
    )
}

#[derive(Clone, Copy)]
struct FormEditor {
    ctx: WorkspaceContext,
    file_id: RwSignal<Option<String>>,
    workspace: RwSignal<StudioWorkspace>,
    active_form_id: RwSignal<String>,
}

impl FormEditor {
    fn persist(&self, ws: &StudioWorkspace) {
        let current_fid = self.file_id.get_untracked();
        let primary_title = ws
            .forms
            .first()
            .map(|f| f.title.trim().to_string())
            .filter(|t| !t.is_empty())
            .unwrap_or_else(|| "Untitled form".to_string());
        let json = serde_json::to_string_pretty(ws).unwrap_or_default();

        let mut ensured_id = current_fid.clone();
        self.ctx.update_drive(|d| {
            if let Some(ref fid) = current_fid {
                if d.get_file(fid).is_some() {
                    let _ = d.save_content(fid, json, None);
                    if ws.forms.len() == 1 {
                        let _ = d.rename_file(fid, &primary_title);
                    }
                    return;
                }
            }
            let unique = d.unique_name_in_folder(&primary_title, "/Forms");
            let rec = d.create_file(unique, "/Forms", AppId::RedTape, json, false);
            ensured_id = Some(rec.id);
        });

        if ensured_id != current_fid {
            self.file_id.set(ensured_id.clone());
            self.ctx.active_file_id.set(ensured_id);
        }
    }

    fn edit(&self, f: impl FnOnce(&mut StudioForm)) {
        let id = self.active_form_id.get_untracked();
        self.workspace.update(|ws| {
            if let Some(form) = ws.forms.iter_mut().find(|x| x.id == id) {
                f(form);
                form.updated_at = now_iso();
            }
            self.persist(ws);
        });
    }
}

#[component]
pub fn RedTapeApp() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();

    let (initial_fid, initial_ws) = load_workspace(ctx);
    let file_id = RwSignal::new(initial_fid);
    let workspace = RwSignal::new(initial_ws);
    let active_form_id = RwSignal::new(
        workspace
            .with_untracked(|ws| ws.forms.first().map(|f| f.id.clone()))
            .unwrap_or_default(),
    );
    let active_tab = RwSignal::new(StudioTab::Build);
    let sidebar_open = RwSignal::new(false);
    let share_open = RwSignal::new(false);
    let menu_open = RwSignal::new(false);
    let add_menu_open = RwSignal::new(false);

    // Fill tab state
    let draft_answers = RwSignal::new(BTreeMap::<String, Vec<String>>::new());
    let respondent_name = RwSignal::new(ctx.settings.with_untracked(|s| {
        if s.user_name.trim().is_empty() || s.user_name == "You" {
            String::new()
        } else {
            s.user_name.clone()
        }
    }));
    let validation_errors = RwSignal::new(BTreeMap::<String, FieldValidationError>::new());
    let submitted_just_now = RwSignal::new(false);
    let confetti_on_submit = RwSignal::new(true);

    let share_link_input = RwSignal::new(String::new());
    let json_import_ref = NodeRef::<html::Input>::new();

    // Reload when external navigation (e.g. Load Sample Survey, Hoard open, or Clear Workspace) changes the active RedTape file.
    Effect::new(move |_| {
        let next_active = ctx.active_file_id.get();
        let _drive_count = ctx.drive.with(|d| d.files.len());
        let cur_fid = file_id.get_untracked();

        let target = next_active
            .filter(|id| {
                ctx.drive
                    .with_untracked(|d| d.get_file(id).is_some_and(|f| !f.trashed && f.app == AppId::RedTape))
            })
            .or_else(|| resolve_forms_file_id(ctx));

        if target != cur_fid {
            file_id.set(target.clone());
            if let Some(ref fid) = target {
                if let Some(ws) = ctx
                    .drive
                    .with_untracked(|d| d.load_json_file::<StudioWorkspace>(fid))
                    .filter(|ws| !ws.forms.is_empty())
                {
                    let first_id = ws.forms.first().map(|f| f.id.clone()).unwrap_or_default();
                    let has_multiple = ws.forms.len() > 1;
                    workspace.set(ws);
                    active_form_id.set(first_id);
                    if has_multiple {
                        sidebar_open.set(true);
                    }
                    draft_answers.set(BTreeMap::new());
                    validation_errors.set(BTreeMap::new());
                    submitted_just_now.set(false);
                }
            } else {
                let blank = StudioForm::new_blank();
                let bid = blank.id.clone();
                workspace.set(StudioWorkspace { forms: vec![blank] });
                active_form_id.set(bid);
            }
        }
    });

    // Auto-detect `#redtape=<payload>` URL hash on mount so shared links open straight into Fill.
    Effect::new(move |_| {
        if let Some(hash) = web_sys::window().and_then(|w| w.location().hash().ok()) {
            if hash.contains("#redtape=") {
                if let Ok(shared_form) = decode_shareable_hash(&hash) {
                    let shared_id = shared_form.id.clone();
                    let shared_title = shared_form.title.clone();
                    let ed = FormEditor {
                        ctx,
                        file_id,
                        workspace,
                        active_form_id,
                    };
                    workspace.update(|ws| {
                        if let Some(existing) = ws.forms.iter_mut().find(|f| f.id == shared_id) {
                            existing.title = shared_form.title;
                            existing.description = shared_form.description;
                            existing.accent_color = shared_form.accent_color;
                            existing.questions = shared_form.questions;
                        } else {
                            ws.forms.insert(0, shared_form);
                        }
                        ed.persist(ws);
                    });
                    active_form_id.set(shared_id);
                    active_tab.set(StudioTab::Fill);
                    draft_answers.set(BTreeMap::new());
                    validation_errors.set(BTreeMap::new());
                    submitted_just_now.set(false);
                    ctx.toast_info(format!("Loaded shared form \"{shared_title}\""), "");
                }
            }
        }
    });

    let active_form = Memo::new(move |_| {
        let id = active_form_id.get();
        workspace.with(|ws| {
            ws.forms
                .iter()
                .find(|f| f.id == id)
                .or_else(|| ws.forms.first())
                .cloned()
        })
    });

    let editor = FormEditor {
        ctx,
        file_id,
        workspace,
        active_form_id,
    };

    let create_new_blank_form = move || {
        let fresh = StudioForm::new_blank();
        let fid = fresh.id.clone();
        workspace.update(|ws| {
            ws.forms.insert(0, fresh);
            editor.persist(ws);
        });
        active_form_id.set(fid);
        active_tab.set(StudioTab::Build);
        draft_answers.set(BTreeMap::new());
        validation_errors.set(BTreeMap::new());
        submitted_just_now.set(false);
        ctx.toast_info("New blank form created", "");
    };

    let copy_share_link = move || {
        let Some(form) = active_form.get_untracked() else {
            return;
        };
        match encode_shareable_hash(&form) {
            Ok(hash) => {
                let full_url = web_sys::window()
                    .and_then(|w| {
                        let loc = w.location();
                        let origin = loc.origin().ok()?;
                        let path = loc.pathname().ok()?;
                        Some(format!("{origin}{path}{hash}"))
                    })
                    .unwrap_or_else(|| hash.clone());
                copy_text_to_clipboard(&full_url);
                ctx.toast_info("Share link copied", "");
            }
            Err(e) => ctx.toast_error(&e),
        }
    };

    let import_from_share_input = move || {
        let raw = share_link_input.get().trim().to_string();
        if raw.is_empty() {
            return;
        }
        match decode_shareable_hash(&raw) {
            Ok(mut form) => {
                form.id = new_id("shared");
                let fid = form.id.clone();
                let title = form.title.clone();
                workspace.update(|ws| {
                    ws.forms.insert(0, form);
                    editor.persist(ws);
                });
                active_form_id.set(fid);
                active_tab.set(StudioTab::Fill);
                share_link_input.set(String::new());
                share_open.set(false);
                ctx.toast_info(format!("Loaded \"{title}\""), "");
            }
            Err(e) => ctx.toast_error(&e),
        }
    };

    let on_import_json_change = move |ev: ev::Event| {
        let Some(target) = ev.target() else { return };
        let Ok(input) = target.dyn_into::<web_sys::HtmlInputElement>() else {
            return;
        };
        let Some(files) = input.files() else { return };
        let Some(file) = files.item(0) else { return };
        let Ok(reader) = web_sys::FileReader::new() else {
            return;
        };
        let reader_clone = reader.clone();
        let on_load = Closure::once(move |_ev: web_sys::Event| {
            let Ok(res) = reader_clone.result() else { return };
            let text = res.as_string().unwrap_or_default();

            if let Ok(subs) = serde_json::from_str::<Vec<FormSubmission>>(&text) {
                let n = subs.len();
                editor.edit(|form| form.submissions.extend(subs));
                ctx.toast_info(format!("Imported {n} response(s)"), "");
            } else if let Ok(mut form) = serde_json::from_str::<StudioForm>(&text) {
                if form.id.is_empty() {
                    form.id = new_id("form");
                }
                let fid = form.id.clone();
                let title = form.title.clone();
                workspace.update(|ws| {
                    ws.forms.insert(0, form);
                    editor.persist(ws);
                });
                active_form_id.set(fid);
                ctx.toast_info(format!("Imported \"{title}\""), "");
            } else {
                ctx.toast_error(&BoredError::import_failed(
                    "JSON must be a RedTape form or an array of responses.",
                ));
            }
        });
        reader.set_onload(Some(on_load.as_ref().unchecked_ref()));
        on_load.forget();
        let _ = reader.read_as_text(&file);
        input.set_value("");
    };

    let header_title = Signal::derive(move || {
        active_form
            .get()
            .map(|f| f.title)
            .unwrap_or_else(|| "Untitled form".to_string())
    });

    let header_status = Signal::derive(move || {
        active_form
            .get()
            .map(|f| {
                let state = if f.published { "Live" } else { "Draft" };
                let n = f.submissions.len();
                if n == 0 {
                    state.to_string()
                } else {
                    format!("{state} · {n}")
                }
            })
            .unwrap_or_default()
    });

    view! {
        <style>{REDTAPE_CSS}</style>
        <div class="rt-shell">
            <input
                node_ref=json_import_ref
                type="file"
                accept=".json,application/json"
                style="display:none;"
                on:change=on_import_json_change
            />

            <IndependentAppHeader
                app=AppId::RedTape
                title=header_title
                on_title_change=Callback::new(move |next_title: String| {
                    editor.edit(move |f| f.title = next_title);
                })
                status=header_status
            >
                <HeaderCenter slot>
                    <div class="br-segmented" role="tablist" aria-label="Form view">
                        <button
                            class=move || if active_tab.get() == StudioTab::Build { "br-segmented-btn active" } else { "br-segmented-btn" }
                            on:click=move |_| active_tab.set(StudioTab::Build)
                        >
                            "Build"
                        </button>
                        <button
                            class=move || if active_tab.get() == StudioTab::Fill { "br-segmented-btn active" } else { "br-segmented-btn" }
                            on:click=move |_| {
                                active_tab.set(StudioTab::Fill);
                                submitted_just_now.set(false);
                            }
                        >
                            "Fill"
                        </button>
                        <button
                            class=move || if active_tab.get() == StudioTab::Responses { "br-segmented-btn active" } else { "br-segmented-btn" }
                            on:click=move |_| active_tab.set(StudioTab::Responses)
                        >
                            <span>"Responses"</span>
                            {move || {
                                let n = active_form.get().map(|f| f.submissions.len()).unwrap_or(0);
                                (n > 0).then(|| view! {
                                    <span style="font-size:11px;color:var(--text-muted);">{n}</span>
                                })
                            }}
                        </button>
                    </div>
                </HeaderCenter>

                <HeaderActions slot>
                    <button
                        class=move || if sidebar_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Toggle forms sidebar"
                        on:click=move |_| sidebar_open.update(|v| *v = !*v)
                    >
                        {svg_sidebar()}
                    </button>

                    // Share Popover
                    <div class="br-popover-anchor">
                        <button
                            class=move || if share_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                            title="Share or load form link"
                            on:click=move |ev: ev::MouseEvent| {
                                ev.stop_propagation();
                                menu_open.set(false);
                                share_open.update(|v| *v = !*v);
                            }
                        >
                            {svg_share()}
                            <span>"Share"</span>
                        </button>
                        <Show when=move || share_open.get()>
                            <div class="br-popover-backdrop" on:click=move |_| share_open.set(false) />
                            <div
                                class="br-popover br-menu-right rt-share-pop"
                                on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                            >
                                <div style="font-size:13px;font-weight:600;">"Share Form Link"</div>
                                <div class="br-muted" style="font-size:12px;line-height:1.4;">
                                    "Encodes this form directly into a portable #redtape= URL hash."
                                </div>
                                <button
                                    class="br-btn br-btn-primary br-btn-sm"
                                    on:click=move |_| {
                                        copy_share_link();
                                        share_open.set(false);
                                    }
                                >
                                    "Copy Share Link"
                                </button>
                                <div class="br-menu-sep" style="margin:2px 0;"></div>
                                <div style="display:flex;gap:6px;">
                                    <input
                                        class="br-input"
                                        style="height:28px;font-size:12px;padding:0 8px;"
                                        placeholder="Paste #redtape=... link"
                                        prop:value=move || share_link_input.get()
                                        on:input=move |ev| share_link_input.set(event_target_value(&ev))
                                    />
                                    <button
                                        class="br-btn br-btn-sm"
                                        on:click=move |_| import_from_share_input()
                                    >
                                        "Load"
                                    </button>
                                </div>
                            </div>
                        </Show>
                    </div>

                    // Form Actions Overflow Menu
                    <div class="br-popover-anchor">
                        <button
                            class=move || if menu_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                            title="Form actions"
                            on:click=move |ev: ev::MouseEvent| {
                                ev.stop_propagation();
                                share_open.set(false);
                                menu_open.update(|v| *v = !*v);
                            }
                        >
                            {icon_more_horizontal()}
                        </button>
                        <Show when=move || menu_open.get()>
                            <div class="br-popover-backdrop" on:click=move |_| menu_open.set(false) />
                            <div
                                class="br-popover br-menu br-menu-right"
                                on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                            >
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        menu_open.set(false);
                                        create_new_blank_form();
                                    }
                                >
                                    <span>"New Blank Form"</span>
                                </button>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        menu_open.set(false);
                                        ctx.load_sample_for_app(AppId::RedTape);
                                    }
                                >
                                    <span>"Load Sample Survey"</span>
                                </button>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        menu_open.set(false);
                                        editor.edit(|f| f.published = !f.published);
                                    }
                                >
                                    <span>
                                        {move || {
                                            let is_pub = active_form.get().is_some_and(|f| f.published);
                                            if is_pub { "Switch to Draft" } else { "Publish Form" }
                                        }}
                                    </span>
                                </button>

                                <div class="br-menu-sep"></div>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        menu_open.set(false);
                                        if let Some(f) = active_form.get_untracked() {
                                            let csv = form_submissions_to_csv(&f);
                                            let fname = format!("{}_responses.csv", f.id);
                                            match trigger_download_bytes(&fname, "text/csv;charset=utf-8", csv.as_bytes()) {
                                                Ok(()) => ctx.toast_info("CSV exported", ""),
                                                Err(e) => ctx.toast_error(&e),
                                            }
                                        }
                                    }
                                >
                                    <span>"Export CSV"</span>
                                </button>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        menu_open.set(false);
                                        if let Some(f) = active_form.get_untracked() {
                                            let json = serde_json::to_string_pretty(&f.submissions).unwrap_or_default();
                                            let fname = format!("{}_responses.json", f.id);
                                            match trigger_download_bytes(&fname, "application/json", json.as_bytes()) {
                                                Ok(()) => ctx.toast_info("JSON exported", ""),
                                                Err(e) => ctx.toast_error(&e),
                                            }
                                        }
                                    }
                                >
                                    <span>"Export JSON"</span>
                                </button>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        menu_open.set(false);
                                        if let Some(el) = json_import_ref.get() {
                                            el.click();
                                        }
                                    }
                                >
                                    <span>"Import JSON"</span>
                                </button>

                                <div class="br-menu-sep"></div>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        menu_open.set(false);
                                        if let Some(f) = active_form.get_untracked() {
                                            let csv = form_submissions_to_csv(&f);
                                            let title = format!("{} — Responses", f.title);
                                            ctx.dispatch(CrossAppEvent::OpenInCellmate {
                                                title,
                                                csv_or_rows: csv,
                                            });
                                        }
                                    }
                                >
                                    <span>"Analyze in Cellmate"</span>
                                </button>
                            </div>
                        </Show>
                    </div>
                </HeaderActions>
            </IndependentAppHeader>

            <div class="rt-body">
                // Collapsible Minimal Forms Sidebar
                <Show when=move || sidebar_open.get()>
                    <aside class="rt-sidebar">
                        <div class="rt-sidebar-head">
                            <span class="rt-sidebar-label">"Forms"</span>
                            <button
                                class="br-tool-btn"
                                title="New blank form"
                                on:click=move |_| create_new_blank_form()
                            >
                                {icon_plus()}
                            </button>
                        </div>

                        <div style="display:flex;flex-direction:column;gap:2px;">
                            {move || workspace.with(|ws| ws.forms.clone()).into_iter().map(|form| {
                                let fid = form.id.clone();
                                let fid_active = form.id.clone();
                                let fid_dup = form.id.clone();
                                let fid_del = form.id.clone();
                                let is_active = move || active_form_id.get() == fid_active;
                                let display_title = if form.title.trim().is_empty() {
                                    "Untitled form".to_string()
                                } else {
                                    form.title.clone()
                                };
                                view! {
                                    <div
                                        class=move || if is_active() { "rt-form-item active" } else { "rt-form-item" }
                                        on:click=move |_| {
                                            active_form_id.set(fid.clone());
                                            draft_answers.set(BTreeMap::new());
                                            validation_errors.set(BTreeMap::new());
                                            submitted_just_now.set(false);
                                        }
                                    >
                                        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                                            <span class="rt-status-dot" style=format!("background:{};", form.accent_color)></span>
                                            <span class="rt-form-item-title">{display_title}</span>
                                        </div>
                                        <div class="rt-form-item-meta">
                                            <span>{format!("{} Q · {} resp", form.questions.len(), form.submissions.len())}</span>
                                            <span class="rt-form-item-actions">
                                                <button
                                                    class="br-tool-btn"
                                                    style="width:22px;height:22px;min-width:22px;padding:0;"
                                                    title="Duplicate"
                                                    on:click=move |ev: ev::MouseEvent| {
                                                        ev.stop_propagation();
                                                        let mut next_id = None;
                                                        workspace.update(|ws| {
                                                            if let Some(orig) = ws.forms.iter().find(|f| f.id == fid_dup).cloned() {
                                                                let mut copy = orig;
                                                                copy.id = new_id("form");
                                                                copy.title = format!("{} (Copy)", copy.title);
                                                                copy.submissions.clear();
                                                                next_id = Some(copy.id.clone());
                                                                ws.forms.push(copy);
                                                                editor.persist(ws);
                                                            }
                                                        });
                                                        if let Some(id) = next_id {
                                                            active_form_id.set(id);
                                                        }
                                                    }
                                                >{svg_copy()}</button>
                                                <button
                                                    class="br-tool-btn"
                                                    style="width:22px;height:22px;min-width:22px;padding:0;"
                                                    title="Delete"
                                                    on:click=move |ev: ev::MouseEvent| {
                                                        ev.stop_propagation();
                                                        workspace.update(|ws| {
                                                            if ws.forms.len() > 1 {
                                                                ws.forms.retain(|f| f.id != fid_del);
                                                                editor.persist(ws);
                                                            }
                                                        });
                                                        let fallback = workspace.with_untracked(|ws| ws.forms.first().map(|f| f.id.clone()).unwrap_or_default());
                                                        active_form_id.set(fallback);
                                                    }
                                                >{svg_trash()}</button>
                                            </span>
                                        </div>
                                    </div>
                                }
                            }).collect_view()}
                        </div>
                    </aside>
                </Show>

                // Main Minimal Studio Viewport
                <section class="rt-studio">
                    <div class="rt-canvas">
                        {move || match active_tab.get() {
                            StudioTab::Build => render_build_tab(ctx, active_form, add_menu_open, editor).into_any(),
                            StudioTab::Fill => render_fill_tab(
                                ctx,
                                active_form,
                                draft_answers,
                                respondent_name,
                                validation_errors,
                                submitted_just_now,
                                confetti_on_submit,
                                active_tab,
                                editor,
                            )
                            .into_any(),
                            StudioTab::Responses => render_responses_tab(
                                ctx,
                                active_form,
                                json_import_ref,
                                editor,
                            )
                            .into_any(),
                        }}
                    </div>
                </section>
            </div>
        </div>
    }
}

// ============================================================================
// Tab 1: Build (Notion / Typeform Minimal Form Builder)
// ============================================================================

fn render_build_tab(
    ctx: WorkspaceContext,
    active_form: Memo<Option<StudioForm>>,
    add_menu_open: RwSignal<bool>,
    editor: FormEditor,
) -> impl IntoView {
    view! {
        {move || active_form.get().map(|form| {
            let questions = form.questions.clone();
            let q_len = questions.len();
            let is_pristine_blank = q_len == 1
                && questions[0].prompt.trim().is_empty()
                && form.description.trim().is_empty()
                && form.submissions.is_empty();

            view! {
                <div class="rt-centered">
                    // Minimal Form Header Card
                    <div class="rt-banner-card">
                        <div class="rt-accent-stripe" style=format!("background:{};", form.accent_color)></div>
                        <div style="padding:22px 24px 18px;display:flex;flex-direction:column;gap:8px;">
                            <input
                                class="rt-title-input"
                                placeholder="Untitled form"
                                prop:value=form.title.clone()
                                on:input=move |ev| {
                                    let v = event_target_value(&ev);
                                    editor.edit(move |f| f.title = v);
                                }
                            />
                            <textarea
                                class="rt-desc-input"
                                rows="2"
                                placeholder="Add a short description (optional)..."
                                prop:value=form.description.clone()
                                on:input=move |ev| {
                                    let v = event_target_value(&ev);
                                    editor.edit(move |f| f.description = v);
                                }
                            />
                            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:8px;border-top:1px solid var(--border-subtle);">
                                <div style="display:flex;align-items:center;gap:7px;">
                                    <span class="br-muted" style="font-size:11.5px;">"Accent"</span>
                                    {ACCENT_CHOICES.iter().map(|&hex| {
                                        let active = form.accent_color.eq_ignore_ascii_case(hex);
                                        view! {
                                            <button
                                                class=if active { "br-swatch active" } else { "br-swatch" }
                                                style=format!("background:{hex};width:16px;height:16px;")
                                                title=hex
                                                on:click=move |_| editor.edit(move |f| f.accent_color = hex.into())
                                            />
                                        }
                                    }).collect_view()}
                                </div>
                                <button
                                    class="br-tool-btn"
                                    style="font-size:12px;"
                                    on:click=move |_| editor.edit(|f| f.published = !f.published)
                                >
                                    <span
                                        class="rt-status-dot"
                                        style=if form.published { "background:var(--success);" } else { "background:var(--text-faint);" }
                                    ></span>
                                    <span>{if form.published { "Live" } else { "Draft" }}</span>
                                </button>
                            </div>
                        </div>
                    </div>

                    // Question Cards
                    {questions.iter().cloned().enumerate().map(|(idx, q)| {
                        let q_id = q.id.clone();
                        let ft = q.field_type();
                        let earlier_questions: Vec<StudioQuestion> = questions[..idx].to_vec();
                        let has_cond = q.condition.is_some();
                        let cond_src = q.condition.as_ref().map(|c| c.source_question_id.clone()).unwrap_or_default();
                        let cond_eq = q.condition.as_ref().map(|c| c.equals_value.clone()).unwrap_or_default();

                        let is_first = idx == 0;
                        let is_last = idx + 1 >= q_len;
                        let id_prompt = q_id.clone();
                        let id_help = q_id.clone();
                        let id_type = q_id.clone();
                        let id_req = q_id.clone();
                        let id_dup = q_id.clone();
                        let id_del = q_id.clone();
                        let id_add_opt = q_id.clone();
                        let id_cond_toggle = q_id.clone();
                        let id_cond_src = q_id.clone();
                        let id_cond_val = q_id.clone();

                        view! {
                            <div class="rt-q-card">
                                <div class="rt-q-head">
                                    <div style="display:flex;align-items:center;gap:6px;">
                                        <span class="rt-q-index">{format!("{}.", idx + 1)}</span>
                                        <select
                                            class="br-tool-select"
                                            prop:value=ft.code()
                                            on:change=move |ev| {
                                                let next = FieldType::from_code(&event_target_value(&ev));
                                                let qid = id_type.clone();
                                                editor.edit(move |f| {
                                                    if let Some(item) = f.questions.iter_mut().find(|x| x.id == qid) {
                                                        item.set_field_type(next);
                                                    }
                                                });
                                            }
                                        >
                                            {FieldType::ALL.into_iter().map(|t| {
                                                let is_sel = t == ft;
                                                view! {
                                                    <option value=t.code() selected=is_sel>{t.label()}</option>
                                                }
                                            }).collect_view()}
                                        </select>
                                    </div>

                                    <div style="display:flex;align-items:center;gap:2px;">
                                        <button
                                            class=if q.required { "br-tool-btn active" } else { "br-tool-btn" }
                                            title="Toggle required"
                                            on:click=move |_| {
                                                let qid = id_req.clone();
                                                editor.edit(move |f| {
                                                    if let Some(item) = f.questions.iter_mut().find(|x| x.id == qid) {
                                                        item.required = !item.required;
                                                    }
                                                });
                                            }
                                        >
                                            "Required"
                                        </button>

                                        {(!earlier_questions.is_empty()).then(|| {
                                            let default_src = earlier_questions
                                                .first()
                                                .map(|e| e.id.clone())
                                                .unwrap_or_default();
                                            let default_eq = earlier_questions
                                                .first()
                                                .and_then(|e| e.options.first().cloned())
                                                .unwrap_or_else(|| "Yes".into());
                                            view! {
                                                <button
                                                    class=if has_cond { "br-tool-btn active" } else { "br-tool-btn" }
                                                    title="Toggle conditional visibility"
                                                    on:click=move |_| {
                                                        let qid = id_cond_toggle.clone();
                                                        let ds = default_src.clone();
                                                        let de = default_eq.clone();
                                                        editor.edit(move |f| {
                                                            if let Some(item) = f.questions.iter_mut().find(|x| x.id == qid) {
                                                                if item.condition.is_some() {
                                                                    item.condition = None;
                                                                } else {
                                                                    item.condition = Some(VisibilityCondition {
                                                                        source_question_id: ds,
                                                                        equals_value: de,
                                                                    });
                                                                }
                                                            }
                                                        });
                                                    }
                                                >
                                                    "Logic"
                                                </button>
                                            }
                                        })}

                                        <span class="br-tool-sep"></span>

                                        <button
                                            class="br-tool-btn"
                                            title="Move up"
                                            disabled=is_first
                                            on:click=move |_| editor.edit(move |f| {
                                                if idx > 0 && idx < f.questions.len() {
                                                    f.questions.swap(idx, idx - 1);
                                                }
                                            })
                                        >"↑"</button>
                                        <button
                                            class="br-tool-btn"
                                            title="Move down"
                                            disabled=is_last
                                            on:click=move |_| editor.edit(move |f| {
                                                if idx + 1 < f.questions.len() {
                                                    f.questions.swap(idx, idx + 1);
                                                }
                                            })
                                        >"↓"</button>
                                        <button
                                            class="br-tool-btn"
                                            title="Duplicate question"
                                            on:click=move |_| {
                                                let qid = id_dup.clone();
                                                editor.edit(move |f| {
                                                    if let Some(pos) = f.questions.iter().position(|x| x.id == qid) {
                                                        let mut dup = f.questions[pos].clone();
                                                        dup.id = new_id("q");
                                                        if !dup.prompt.is_empty() {
                                                            dup.prompt = format!("{} (Copy)", dup.prompt);
                                                        }
                                                        f.questions.insert(pos + 1, dup);
                                                    }
                                                });
                                            }
                                        >{svg_copy()}</button>
                                        <button
                                            class="br-tool-btn"
                                            title="Delete question"
                                            on:click=move |_| {
                                                let qid = id_del.clone();
                                                editor.edit(move |f| {
                                                    f.questions.retain(|x| x.id != qid);
                                                });
                                            }
                                        >{svg_trash()}</button>
                                    </div>
                                </div>

                                <input
                                    class="rt-q-prompt-input"
                                    placeholder="Type your question..."
                                    prop:value=q.prompt.clone()
                                    on:input=move |ev| {
                                        let v = event_target_value(&ev);
                                        let qid = id_prompt.clone();
                                        editor.edit(move |f| {
                                            if let Some(item) = f.questions.iter_mut().find(|x| x.id == qid) {
                                                item.prompt = v;
                                            }
                                        });
                                    }
                                />

                                <input
                                    class="rt-q-helper-input"
                                    placeholder="Helper text (optional)"
                                    prop:value=q.helper_text.clone()
                                    on:input=move |ev| {
                                        let v = event_target_value(&ev);
                                        let qid = id_help.clone();
                                        editor.edit(move |f| {
                                            if let Some(item) = f.questions.iter_mut().find(|x| x.id == qid) {
                                                item.helper_text = v;
                                            }
                                        });
                                    }
                                />

                                // Choice Options Editor OR subtle answer line preview
                                {if ft.has_options() {
                                    let opts = q.options.clone();
                                    view! {
                                        <div style="display:flex;flex-direction:column;gap:6px;padding-top:4px;">
                                            {opts.into_iter().enumerate().map(|(o_idx, opt)| {
                                                let qid_edit = q.id.clone();
                                                let qid_rm = q.id.clone();
                                                view! {
                                                    <div style="display:flex;gap:6px;align-items:center;">
                                                        <span class="br-muted" style="font-size:12px;width:18px;display:inline-flex;justify-content:center;">
                                                            {match ft {
                                                                FieldType::MultiChoice => svg_checkbox(false),
                                                                FieldType::Dropdown => view! { <span>"▾"</span> }.into_any(),
                                                                _ => view! { <span>"○"</span> }.into_any(),
                                                            }}
                                                        </span>
                                                        <input
                                                            class="br-input"
                                                            style="height:30px;font-size:13px;"
                                                            placeholder=format!("Option {}", o_idx + 1)
                                                            prop:value=opt
                                                            on:input=move |ev| {
                                                                let v = event_target_value(&ev);
                                                                let qid = qid_edit.clone();
                                                                editor.edit(move |f| {
                                                                    if let Some(item) = f.questions.iter_mut().find(|x| x.id == qid) {
                                                                        if let Some(slot) = item.options.get_mut(o_idx) {
                                                                            *slot = v;
                                                                        }
                                                                    }
                                                                });
                                                            }
                                                        />
                                                        <button
                                                            class="br-tool-btn"
                                                            title="Remove option"
                                                            on:click=move |_| {
                                                                let qid = qid_rm.clone();
                                                                editor.edit(move |f| {
                                                                    if let Some(item) = f.questions.iter_mut().find(|x| x.id == qid) {
                                                                        if item.options.len() > 1 {
                                                                            item.options.remove(o_idx);
                                                                        }
                                                                    }
                                                                });
                                                            }
                                                        >"×"</button>
                                                    </div>
                                                }
                                            }).collect_view()}
                                            <div>
                                                <button
                                                    class="br-tool-btn"
                                                    style="font-size:12px;"
                                                    on:click=move |_| {
                                                        let qid = id_add_opt.clone();
                                                        editor.edit(move |f| {
                                                            if let Some(item) = f.questions.iter_mut().find(|x| x.id == qid) {
                                                                let n = item.options.len() + 1;
                                                                item.options.push(format!("Option {n}"));
                                                            }
                                                        });
                                                    }
                                                >
                                                    {icon_plus()}
                                                    <span>"Add option"</span>
                                                </button>
                                            </div>
                                        </div>
                                    }.into_any()
                                } else {
                                    let preview_placeholder = match ft {
                                        FieldType::ShortText => "Short answer text",
                                        FieldType::LongText => "Long answer paragraph",
                                        FieldType::Email => "name@example.com",
                                        FieldType::Date => "YYYY-MM-DD",
                                        FieldType::Rating => "★  ★  ★  ★  ★",
                                        FieldType::YesNo => "Yes / No",
                                        _ => "",
                                    };
                                    view! {
                                        <div class="rt-q-preview-line">{preview_placeholder}</div>
                                    }.into_any()
                                }}

                                // Conditional Visibility Rule (shown only when enabled)
                                {(has_cond && !earlier_questions.is_empty()).then(|| {
                                    let eq_list = earlier_questions.clone();
                                    let src_val = cond_src.clone();
                                    let eq_val = cond_eq.clone();
                                    view! {
                                        <div class="rt-logic-box">
                                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;">
                                                <span class="br-muted">"Show only if"</span>
                                                <select
                                                    class="br-select"
                                                    style="width:auto;max-width:240px;height:28px;padding:0 8px;font-size:12px;"
                                                    prop:value=src_val.clone()
                                                    on:change=move |ev| {
                                                        let v = event_target_value(&ev);
                                                        let qid = id_cond_src.clone();
                                                        editor.edit(move |f| {
                                                            if let Some(item) = f.questions.iter_mut().find(|x| x.id == qid) {
                                                                if let Some(c) = &mut item.condition {
                                                                    c.source_question_id = v;
                                                                }
                                                            }
                                                        });
                                                    }
                                                >
                                                    {eq_list.into_iter().enumerate().map(|(e_i, eq)| {
                                                        let sel = eq.id == src_val;
                                                        let lbl = if eq.prompt.trim().is_empty() {
                                                            format!("Q{}", e_i + 1)
                                                        } else {
                                                            format!("Q{}: {}", e_i + 1, eq.prompt)
                                                        };
                                                        view! {
                                                            <option value=eq.id selected=sel>{lbl}</option>
                                                        }
                                                    }).collect_view()}
                                                </select>
                                                <span class="br-muted">"equals"</span>
                                                <input
                                                    class="br-input"
                                                    style="width:170px;height:28px;font-size:12px;"
                                                    placeholder="Exact answer..."
                                                    prop:value=eq_val
                                                    on:input=move |ev| {
                                                        let v = event_target_value(&ev);
                                                        let qid = id_cond_val.clone();
                                                        editor.edit(move |f| {
                                                            if let Some(item) = f.questions.iter_mut().find(|x| x.id == qid) {
                                                                if let Some(c) = &mut item.condition {
                                                                    c.equals_value = v;
                                                                }
                                                            }
                                                        });
                                                    }
                                                />
                                            </div>
                                        </div>
                                    }
                                })}
                            </div>
                        }
                    }).collect_view()}

                    // Clean Add-Question Bar with Frosted Type Picker Popover
                    <div class="rt-add-bar">
                        <div style="display:flex;align-items:center;gap:6px;">
                            <button
                                class="br-btn br-btn-sm"
                                on:click=move |_| editor.edit(|f| {
                                    f.questions.push(StudioQuestion::new_blank_short_text());
                                })
                            >
                                {icon_plus()}
                                <span>"Add Question"</span>
                            </button>

                            <div class="br-popover-anchor">
                                <button
                                    class="br-tool-btn"
                                    on:click=move |ev: ev::MouseEvent| {
                                        ev.stop_propagation();
                                        add_menu_open.update(|v| *v = !*v);
                                    }
                                >
                                    <span>"Question type ▾"</span>
                                </button>
                                <Show when=move || add_menu_open.get()>
                                    <div class="br-popover-backdrop" on:click=move |_| add_menu_open.set(false) />
                                    <div
                                        class="br-popover br-menu"
                                        on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                                    >
                                        {FieldType::ALL.into_iter().map(|ft| {
                                            view! {
                                                <button
                                                    class="br-menu-item"
                                                    on:click=move |_| {
                                                        add_menu_open.set(false);
                                                        editor.edit(move |f| {
                                                            f.questions.push(StudioQuestion::new_question(ft));
                                                        });
                                                    }
                                                >
                                                    <span>{ft.label()}</span>
                                                </button>
                                            }
                                        }).collect_view()}
                                    </div>
                                </Show>
                            </div>
                        </div>
                    </div>

                    {is_pristine_blank.then(|| view! {
                        <div class="rt-hint-row">
                            "Start typing above, or "
                            <button
                                class="br-inline-link"
                                on:click=move |_| {
                                    ctx.load_sample_for_app(AppId::RedTape);
                                }
                            >
                                "load a sample survey"
                            </button>
                            "."
                        </div>
                    })}
                </div>
            }
        })}
    }
}

// ============================================================================
// Tab 2: Fill / Preview (Minimal Typeform / Notion Experience)
// ============================================================================

#[allow(clippy::too_many_arguments)]
fn render_fill_tab(
    ctx: WorkspaceContext,
    active_form: Memo<Option<StudioForm>>,
    draft_answers: RwSignal<BTreeMap<String, Vec<String>>>,
    respondent_name: RwSignal<String>,
    validation_errors: RwSignal<BTreeMap<String, FieldValidationError>>,
    submitted_just_now: RwSignal<bool>,
    confetti_on_submit: RwSignal<bool>,
    active_tab: RwSignal<StudioTab>,
    editor: FormEditor,
) -> impl IntoView {
    let set_single = move |qid: String, val: String| {
        draft_answers.update(|map| {
            if val.is_empty() {
                map.remove(&qid);
            } else {
                map.insert(qid.clone(), vec![val]);
            }
        });
        validation_errors.update(|errs| {
            errs.remove(&qid);
        });
    };

    let toggle_multi = move |qid: String, opt: String| {
        draft_answers.update(|map| {
            let entry = map.entry(qid.clone()).or_default();
            if entry.contains(&opt) {
                entry.retain(|x| x != &opt);
            } else {
                entry.push(opt);
            }
            if entry.is_empty() {
                map.remove(&qid);
            }
        });
        validation_errors.update(|errs| {
            errs.remove(&qid);
        });
    };

    let submit_form = move |_| {
        let Some(form) = active_form.get_untracked() else {
            return;
        };
        let answers = draft_answers.get_untracked();
        let errs = validate_submission(&form, &answers);
        if !errs.is_empty() {
            let n = errs.len();
            validation_errors.set(errs);
            ctx.toast(
                boredroom_core::ToastLevel::Warning,
                format!("{n} required field(s) missing"),
                "",
                None,
            );
            return;
        }

        let who = {
            let r = respondent_name.get_untracked();
            if r.trim().is_empty() {
                "Anonymous".into()
            } else {
                r.trim().to_string()
            }
        };

        let sub = FormSubmission {
            id: new_id("sub"),
            submitted_at: now_iso(),
            respondent: who,
            answers,
        };
        editor.edit(move |f| {
            f.submissions.push(sub);
        });
        validation_errors.set(BTreeMap::new());
        submitted_just_now.set(true);
        if confetti_on_submit.get_untracked() {
            ctx.trigger_confetti();
        }
        ctx.toast_info("Response recorded", "");
    };

    view! {
        {move || active_form.get().map(|form| {
            let answers_snapshot = draft_answers.get();
            let visible_qs: Vec<StudioQuestion> = form
                .questions
                .iter()
                .filter(|q| is_question_visible(q, &answers_snapshot))
                .cloned()
                .collect();
            let answered_count = visible_qs
                .iter()
                .filter(|q| {
                    answers_snapshot
                        .get(&q.id)
                        .is_some_and(|v| v.iter().any(|s| !s.trim().is_empty()))
                })
                .count();
            let pct = if visible_qs.is_empty() {
                0
            } else {
                (answered_count * 100) / visible_qs.len()
            };
            let accent = form.accent_color.clone();

            if submitted_just_now.get() {
                return view! {
                    <div class="rt-centered">
                        <div class="rt-banner-card" style="text-align:center;">
                            <div class="rt-accent-stripe" style=format!("background:{accent};")></div>
                            <div style="padding:40px 28px;display:flex;flex-direction:column;align-items:center;gap:12px;">
                                <div>{svg_check_circle()}</div>
                                <h2 style="margin:0;font-size:20px;font-weight:600;letter-spacing:-0.02em;">"Response submitted"</h2>
                                <p class="br-muted" style="max-width:380px;margin:0;font-size:13.5px;">
                                    "Saved locally to this form's response table and charts."
                                </p>
                                <div style="display:flex;gap:8px;margin-top:8px;">
                                    <button
                                        class="br-btn br-btn-sm"
                                        on:click=move |_| {
                                            draft_answers.set(BTreeMap::new());
                                            validation_errors.set(BTreeMap::new());
                                            submitted_just_now.set(false);
                                        }
                                    >
                                        "Submit another"
                                    </button>
                                    <button
                                        class="br-btn br-btn-primary br-btn-sm"
                                        on:click=move |_| active_tab.set(StudioTab::Responses)
                                    >
                                        "View responses"
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                }.into_any();
            }

            let humor_level = ctx.settings.with(|s| s.humor);
            let errs_map = validation_errors.get();
            let display_title = if form.title.trim().is_empty() {
                "Untitled form".to_string()
            } else {
                form.title.clone()
            };

            view! {
                <div class="rt-centered">
                    <div class="rt-banner-card">
                        <div class="rt-accent-stripe" style=format!("background:{accent};")></div>
                        <div style="padding:24px 26px;display:flex;flex-direction:column;gap:8px;">
                            <h1 style="margin:0;font-size:24px;font-weight:600;letter-spacing:-0.025em;">{display_title}</h1>
                            {(!form.description.trim().is_empty()).then(|| view! {
                                <p class="br-muted" style="margin:0;font-size:14px;">{form.description.clone()}</p>
                            })}

                            <div style="display:flex;flex-direction:column;gap:6px;margin-top:10px;">
                                <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--text-muted);">
                                    <span>{format!("{answered_count} of {} answered", visible_qs.len())}</span>
                                    <span>{format!("{pct}%")}</span>
                                </div>
                                <div class="rt-progress-track">
                                    <div
                                        class="rt-progress-fill"
                                        style=format!("width:{pct}%;background:{accent};")
                                    ></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="rt-q-card">
                        <label style="display:flex;flex-direction:column;gap:6px;">
                            <span style="font-size:13px;font-weight:500;color:var(--text-secondary);">"Your name (optional)"</span>
                            <input
                                class="br-input"
                                placeholder="Anonymous"
                                prop:value=move || respondent_name.get()
                                on:input=move |ev| respondent_name.set(event_target_value(&ev))
                            />
                        </label>
                    </div>

                    {visible_qs.into_iter().enumerate().map(|(q_idx, q)| {
                        let qid = q.id.clone();
                        let ft = q.field_type();
                        let current_vals = answers_snapshot.get(&qid).cloned().unwrap_or_default();
                        let first_val = current_vals.first().cloned().unwrap_or_default();
                        let field_err = errs_map.get(&qid).cloned();
                        let card_cls = if field_err.is_some() { "rt-q-card invalid" } else { "rt-q-card" };
                        let prompt_lbl = if q.prompt.trim().is_empty() {
                            format!("Question {}", q_idx + 1)
                        } else {
                            q.prompt.clone()
                        };

                        view! {
                            <div class=card_cls>
                                <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;">
                                    <div style="font-size:14.5px;font-weight:600;color:var(--text-primary);">
                                        {prompt_lbl}
                                        {q.required.then(|| view! {
                                            <span style="color:var(--danger);margin-left:4px;">"*"</span>
                                        })}
                                    </div>
                                </div>

                                {(!q.helper_text.trim().is_empty()).then(|| view! {
                                    <div class="br-muted" style="font-size:12.5px;margin-top:-4px;">
                                        {q.helper_text.clone()}
                                    </div>
                                })}

                                {match ft {
                                    FieldType::ShortText => {
                                        let id_c = qid.clone();
                                        view! {
                                            <input
                                                class="br-input"
                                                placeholder="Your answer"
                                                prop:value=first_val
                                                on:input=move |ev| set_single(id_c.clone(), event_target_value(&ev))
                                            />
                                        }.into_any()
                                    }
                                    FieldType::LongText => {
                                        let id_c = qid.clone();
                                        view! {
                                            <textarea
                                                class="br-textarea"
                                                rows="4"
                                                placeholder="Your answer"
                                                prop:value=first_val
                                                on:input=move |ev| set_single(id_c.clone(), event_target_value(&ev))
                                            />
                                        }.into_any()
                                    }
                                    FieldType::Email => {
                                        let id_c = qid.clone();
                                        view! {
                                            <input
                                                class="br-input"
                                                type="email"
                                                placeholder="name@example.com"
                                                prop:value=first_val
                                                on:input=move |ev| set_single(id_c.clone(), event_target_value(&ev))
                                            />
                                        }.into_any()
                                    }
                                    FieldType::Date => {
                                        let id_c = qid.clone();
                                        view! {
                                            <input
                                                class="br-input"
                                                type="date"
                                                style="max-width:220px;"
                                                prop:value=first_val
                                                on:input=move |ev| set_single(id_c.clone(), event_target_value(&ev))
                                            />
                                        }.into_any()
                                    }
                                    FieldType::Dropdown => {
                                        let id_c = qid.clone();
                                        view! {
                                            <select
                                                class="br-select"
                                                prop:value=first_val.clone()
                                                on:change=move |ev| set_single(id_c.clone(), event_target_value(&ev))
                                            >
                                                <option value="">"Choose an option..."</option>
                                                {q.options.iter().map(|opt| {
                                                    let sel = *opt == first_val;
                                                    view! { <option value=opt.clone() selected=sel>{opt.clone()}</option> }
                                                }).collect_view()}
                                            </select>
                                        }.into_any()
                                    }
                                    FieldType::SingleChoice | FieldType::YesNo => {
                                        let choices = if ft == FieldType::YesNo {
                                            vec!["Yes".to_string(), "No".to_string()]
                                        } else {
                                            q.options.clone()
                                        };
                                        view! {
                                            <div style="display:flex;flex-direction:column;gap:7px;">
                                                {choices.into_iter().map(|opt| {
                                                    let selected = first_val == opt;
                                                    let id_c = qid.clone();
                                                    let opt_v = opt.clone();
                                                    view! {
                                                        <div
                                                            class=if selected { "rt-option-choice selected" } else { "rt-option-choice" }
                                                            on:click=move |_| set_single(id_c.clone(), opt_v.clone())
                                                        >
                                                            <span style="color:var(--accent);">{if selected { "●" } else { "○" }}</span>
                                                            <span>{opt}</span>
                                                        </div>
                                                    }
                                                }).collect_view()}
                                            </div>
                                        }.into_any()
                                    }
                                    FieldType::MultiChoice => {
                                        view! {
                                            <div style="display:flex;flex-direction:column;gap:7px;">
                                                {q.options.iter().cloned().map(|opt| {
                                                    let selected = current_vals.contains(&opt);
                                                    let id_c = qid.clone();
                                                    let opt_v = opt.clone();
                                                    view! {
                                                        <div
                                                            class=if selected { "rt-option-choice selected" } else { "rt-option-choice" }
                                                            on:click=move |_| toggle_multi(id_c.clone(), opt_v.clone())
                                                        >
                                                            <span style="display:inline-flex;align-items:center;">{svg_checkbox(selected)}</span>
                                                            <span>{opt}</span>
                                                        </div>
                                                    }
                                                }).collect_view()}
                                            </div>
                                        }.into_any()
                                    }
                                    FieldType::Rating => {
                                        let current_score = first_val.parse::<u8>().unwrap_or(0);
                                        view! {
                                            <div class="rt-stars">
                                                {(1u8..=5).map(|star| {
                                                    let lit = star <= current_score;
                                                    let id_c = qid.clone();
                                                    view! {
                                                        <button
                                                            type="button"
                                                            class=if lit { "rt-star-btn lit" } else { "rt-star-btn" }
                                                            title=format!("{star} star(s)")
                                                            on:click=move |_| set_single(id_c.clone(), star.to_string())
                                                        >
                                                            "★"
                                                        </button>
                                                    }
                                                }).collect_view()}
                                            </div>
                                        }.into_any()
                                    }
                                }}

                                {field_err.map(|err| view! {
                                    <div class="rt-err-box">
                                        <div class="rt-err-clear">{err.clear}</div>
                                        {(humor_level == HumorLevel::Full).then(|| view! {
                                            <div class="rt-err-quip">{err.quip}</div>
                                        })}
                                    </div>
                                })}
                            </div>
                        }
                    }).collect_view()}

                    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:4px 2px;">
                        <label style="display:inline-flex;align-items:center;gap:7px;font-size:12.5px;color:var(--text-secondary);cursor:pointer;">
                            <input
                                type="checkbox"
                                prop:checked=move || confetti_on_submit.get()
                                on:change=move |_| confetti_on_submit.update(|v| *v = !*v)
                            />
                            "Celebrate on submit"
                        </label>
                        <div style="display:flex;gap:8px;">
                            <button
                                class="br-btn br-btn-ghost br-btn-sm"
                                on:click=move |_| {
                                    draft_answers.set(BTreeMap::new());
                                    validation_errors.set(BTreeMap::new());
                                }
                            >
                                "Clear"
                            </button>
                            <button class="br-btn br-btn-primary br-btn-sm" on:click=submit_form>
                                "Submit"
                            </button>
                        </div>
                    </div>
                </div>
            }.into_any()
        })}
    }
}

// ============================================================================
// Tab 3: Responses & Live SVG Analytics
// ============================================================================

fn render_responses_tab(
    ctx: WorkspaceContext,
    active_form: Memo<Option<StudioForm>>,
    json_import_ref: NodeRef<html::Input>,
    editor: FormEditor,
) -> impl IntoView {
    view! {
        {move || active_form.get().map(|form| {
            let total_resp = form.submissions.len();
            let q_count = form.questions.len();
            let accent = form.accent_color.clone();

            let mut rating_avgs = Vec::new();
            for q in &form.questions {
                if q.field_type() == FieldType::Rating {
                    if let Some(avg) = compute_question_stats(q, &form.submissions).average_rating {
                        rating_avgs.push(avg);
                    }
                }
            }
            let overall_rating_label = if rating_avgs.is_empty() {
                "—".to_string()
            } else {
                let avg = rating_avgs.iter().sum::<f64>() / rating_avgs.len() as f64;
                format!("{avg:.1} ★")
            };

            let form_for_crowd = form.clone();
            let form_for_csv = form.clone();
            let form_for_cellmate = form.clone();
            let form_for_json = form.clone();

            view! {
                <div class="rt-centered-wide">
                    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                            <button
                                class="br-btn br-btn-primary br-btn-sm"
                                on:click=move |_| {
                                    let simulated = simulate_crowd_responses(&form_for_crowd, 10);
                                    editor.edit(move |f| {
                                        f.submissions.extend(simulated);
                                    });
                                    ctx.toast_info("Added 10 simulated responses", "");
                                }
                            >
                                {svg_sparkles()}
                                <span>"Simulate Crowd (+10)"</span>
                            </button>

                            <button
                                class="br-btn br-btn-sm"
                                on:click=move |_| {
                                    let csv = form_submissions_to_csv(&form_for_cellmate);
                                    let title = format!("{} — Responses", form_for_cellmate.title);
                                    ctx.dispatch(CrossAppEvent::OpenInCellmate {
                                        title,
                                        csv_or_rows: csv,
                                    });
                                }
                            >
                                {svg_chart_bar()}
                                <span>"Analyze in Cellmate"</span>
                            </button>
                        </div>

                        <div style="display:flex;gap:4px;flex-wrap:wrap;">
                            <button
                                class="br-tool-btn"
                                on:click=move |_| {
                                    let csv = form_submissions_to_csv(&form_for_csv);
                                    let fname = format!("{}_responses.csv", form_for_csv.id);
                                    match trigger_download_bytes(&fname, "text/csv;charset=utf-8", csv.as_bytes()) {
                                        Ok(()) => ctx.toast_info("CSV exported", ""),
                                        Err(e) => ctx.toast_error(&e),
                                    }
                                }
                            >
                                "Export CSV"
                            </button>
                            <button
                                class="br-tool-btn"
                                on:click=move |_| {
                                    let json = serde_json::to_string_pretty(&form_for_json.submissions).unwrap_or_default();
                                    let fname = format!("{}_responses.json", form_for_json.id);
                                    match trigger_download_bytes(&fname, "application/json", json.as_bytes()) {
                                        Ok(()) => ctx.toast_info("JSON exported", ""),
                                        Err(e) => ctx.toast_error(&e),
                                    }
                                }
                            >
                                "Export JSON"
                            </button>
                            <button
                                class="br-tool-btn"
                                on:click=move |_| {
                                    if let Some(el) = json_import_ref.get() {
                                        el.click();
                                    }
                                }
                            >
                                "Import JSON"
                            </button>
                        </div>
                    </div>

                    <div class="rt-kpi-grid">
                        <div class="rt-kpi">
                            <div class="br-muted" style="font-size:12px;">"Responses"</div>
                            <div class="rt-kpi-val">{total_resp}</div>
                        </div>
                        <div class="rt-kpi">
                            <div class="br-muted" style="font-size:12px;">"Questions"</div>
                            <div class="rt-kpi-val">{q_count}</div>
                        </div>
                        <div class="rt-kpi">
                            <div class="br-muted" style="font-size:12px;">"Average Rating"</div>
                            <div class="rt-kpi-val">{overall_rating_label}</div>
                        </div>
                        <div class="rt-kpi">
                            <div class="br-muted" style="font-size:12px;">"Status"</div>
                            <div class="rt-kpi-val" style="font-size:17px;padding-top:4px;">
                                {if form.published { "Live" } else { "Draft" }}
                            </div>
                        </div>
                    </div>

                    {if total_resp == 0 {
                        view! {
                            <div class="br-card br-empty-state">
                                <strong style="color:var(--text-primary);font-weight:600;">"No responses yet"</strong>
                                <span style="font-size:13px;">"Fill out the form, share a link, or run Simulate Crowd (+10) to view live charts."</span>
                            </div>
                        }.into_any()
                    } else {
                        view! {
                            <div style="display:flex;flex-direction:column;gap:14px;">
                                {form.questions.iter().enumerate().map(|(q_idx, q)| {
                                    let stats = compute_question_stats(q, &form.submissions);
                                    let bar_accent = accent.clone();
                                    let title_lbl = if q.prompt.trim().is_empty() {
                                        format!("Question {}", q_idx + 1)
                                    } else {
                                        format!("{}. {}", q_idx + 1, q.prompt)
                                    };
                                    view! {
                                        <div class="rt-q-card">
                                            <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;">
                                                <strong style="font-size:14px;font-weight:600;">{title_lbl}</strong>
                                                <div style="display:flex;gap:8px;align-items:center;">
                                                    {stats.average_rating.map(|avg| view! {
                                                        <span class="br-pill br-pill-accent">{format!("Avg {avg:.2} / 5")}</span>
                                                    })}
                                                    <span class="br-muted" style="font-size:12px;">
                                                        {format!("{} answer(s)", stats.total_answers)}
                                                    </span>
                                                </div>
                                            </div>

                                            {if !stats.bars.is_empty() {
                                                let row_h = 32usize;
                                                let svg_h = (stats.bars.len() * row_h + 10).max(42);
                                                view! {
                                                    <svg
                                                        viewBox=format!("0 0 640 {svg_h}")
                                                        style="width:100%;height:auto;display:block;"
                                                    >
                                                        {stats.bars.into_iter().enumerate().map(|(b_idx, bar)| {
                                                            let y = (b_idx * row_h + 5) as i32;
                                                            let bar_w = ((bar.percent / 100.0) * 320.0).max(if bar.count > 0 { 6.0 } else { 0.0 });
                                                            let short_lbl: String = bar.label.chars().take(28).collect();
                                                            view! {
                                                                <g>
                                                                    <text x="0" y={y + 15} fill="currentColor" font-size="12" font-weight="500">
                                                                        {short_lbl}
                                                                    </text>
                                                                    <rect x="215" y={y + 3} width="320" height="16" rx="5" fill="var(--bg-surface-subtle)" />
                                                                    <rect x="215" y={y + 3} width=format!("{bar_w:.1}") height="16" rx="5" fill=bar_accent.clone() opacity="0.88" />
                                                                    <text x="546" y={y + 15} fill="var(--text-muted)" font-size="11.5" font-family="var(--font-mono)">
                                                                        {format!("{} ({:.0}%)", bar.count, bar.percent)}
                                                                    </text>
                                                                </g>
                                                            }
                                                        }).collect_view()}
                                                    </svg>
                                                }.into_any()
                                            } else {
                                                view! {
                                                    <div style="display:flex;flex-wrap:wrap;gap:6px;">
                                                        {stats.text_samples.into_iter().map(|sample| view! {
                                                            <span style="padding:5px 9px;border-radius:7px;background:var(--bg-surface-subtle);border:1px solid var(--border-subtle);font-size:12.5px;">
                                                                {sample}
                                                            </span>
                                                        }).collect_view()}
                                                    </div>
                                                }.into_any()
                                            }}
                                        </div>
                                    }
                                }).collect_view()}

                                <div style="display:flex;flex-direction:column;gap:8px;">
                                    <span class="br-section-label">"Recent submissions"</span>
                                    <div style="overflow-x:auto;">
                                        <table class="rt-table">
                                            <thead>
                                                <tr>
                                                    <th>"Respondent"</th>
                                                    <th>"Submitted"</th>
                                                    <th>"Answers"</th>
                                                    <th style="text-align:right;">""</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {form.submissions.iter().rev().take(25).cloned().map(|sub| {
                                                    let sid = sub.id.clone();
                                                    let summary: String = form
                                                        .questions
                                                        .iter()
                                                        .filter_map(|q| {
                                                            let vals = sub.answers.get(&q.id)?;
                                                            if vals.is_empty() { None } else { Some(vals.join(", ")) }
                                                        })
                                                        .take(3)
                                                        .collect::<Vec<_>>()
                                                        .join(" · ");
                                                    let short_ts = if sub.submitted_at.len() >= 16 {
                                                        sub.submitted_at[..16].replace('T', " ")
                                                    } else {
                                                        sub.submitted_at.clone()
                                                    };
                                                    view! {
                                                        <tr>
                                                            <td style="font-weight:500;white-space:nowrap;">{sub.respondent}</td>
                                                            <td class="br-muted" style="font-family:var(--font-mono);font-size:11px;white-space:nowrap;">
                                                                {short_ts}
                                                            </td>
                                                            <td class="br-muted">{summary}</td>
                                                            <td style="text-align:right;">
                                                                <button
                                                                    class="br-tool-btn"
                                                                    title="Delete response"
                                                                    on:click=move |_| {
                                                                        let del_id = sid.clone();
                                                                        editor.edit(move |f| {
                                                                            f.submissions.retain(|s| s.id != del_id);
                                                                        });
                                                                    }
                                                                >
                                                                    "×"
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    }
                                                }).collect_view()}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </div>
                        }.into_any()
                    }}
                </div>
            }
        })}
    }
}

#[cfg(test)]
mod tests {
    use super::model::*;
    use std::collections::BTreeMap;

    #[test]
    fn blank_form_starts_clean_with_one_empty_short_text_question() {
        let form = StudioForm::new_blank();
        assert_eq!(form.title, "Untitled form");
        assert!(form.description.is_empty());
        assert!(!form.published);
        assert_eq!(form.questions.len(), 1);
        assert_eq!(form.questions[0].field_type(), FieldType::ShortText);
        assert!(form.questions[0].prompt.is_empty());
    }

    #[test]
    fn conditional_visibility_and_validation_work_cleanly() {
        let mut form = StudioForm::sample_with_logic();
        let mut email_q = StudioQuestion::new_question(FieldType::Email);
        email_q.required = true;
        let email_id = email_q.id.clone();
        form.questions.push(email_q);

        let empty = BTreeMap::new();
        assert!(is_question_visible(&form.questions[0], &empty));
        assert!(!is_question_visible(&form.questions[1], &empty));

        let mut ans = BTreeMap::new();
        ans.insert(
            form.questions[0].id.clone(),
            vec!["Needs improvement".into()],
        );
        ans.insert(email_id.clone(), vec!["not-an-email".into()]);
        assert!(is_question_visible(&form.questions[1], &ans));

        let errs = validate_submission(&form, &ans);
        assert!(errs.contains_key(&email_id));
        assert!(errs[&email_id].clear.contains("valid email"));

        ans.insert(email_id.clone(), vec!["alex@boredroom.local".into()]);
        assert!(validate_submission(&form, &ans).is_empty());
    }

    #[test]
    fn shareable_url_hash_roundtrip_compresses_and_restores_form() {
        let form = StudioForm::sample_with_logic();
        let hash = encode_shareable_hash(&form).expect("encode share hash");
        assert!(hash.starts_with("#redtape="));
        let restored = decode_shareable_hash(&format!("https://boredroom.local/{hash}"))
            .expect("decode share hash");
        assert_eq!(restored.title, form.title);
        assert_eq!(restored.questions.len(), form.questions.len());
        assert_eq!(restored.questions[1].condition, form.questions[1].condition);
    }

    #[test]
    fn crowd_simulator_and_csv_export_produce_valid_analytics() {
        let mut form = StudioForm::sample_with_logic();
        form.questions.push(StudioQuestion::new_question(FieldType::Rating));
        let sim = simulate_crowd_responses(&form, 10);
        assert_eq!(sim.len(), 10);
        form.submissions.extend(sim);

        let csv = form_submissions_to_csv(&form);
        assert_eq!(csv.lines().count(), 11);

        let stats = compute_question_stats(&form.questions[2], &form.submissions);
        assert_eq!(stats.total_answers, 10);
        assert!(stats.average_rating.unwrap() >= 1.0 && stats.average_rating.unwrap() <= 5.0);
    }
}
