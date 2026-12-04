use boredroom_core::{
    new_id, now_iso, now_ms, AppHandoff, AppId, BlockKind, BoredError, CalendarWorkspace,
    CellData, CellStyle, CellmateWorkbook, CrossAppEvent, DocBlock, FileRecord, FormQuestion,
    FormWorkspace, MailWorkspace, NapkinNote, NapkinWorkspace, QuestionKind, RedTapeForm, Slide,
    SlideDeck, SlideLayout, SlideTheme, SpreadsheetSheet, SquintWorkspace, ToastLevel,
    ToastMessage, TypoDoc, UserSettings, WorkspaceRoute, SUITE_NAME,
};
use leptos::prelude::*;
use std::collections::BTreeMap;

use crate::drive::VirtualDrive;
use crate::persistence::{
    clear_persisted_workspace, load_drive_sync, load_settings_sync, open_hash_in_new_tab,
    read_window_hash, save_drive_sync, save_settings_sync, set_document_title,
    trigger_download_bytes, write_window_hash,
};
use crate::seed;

/// Reactive workspace state shared across the independent Boredroom shell and all 9 applications.
/// All fields are `RwSignal`, so `WorkspaceContext` is `Copy` and ergonomic inside Leptos closures.
#[derive(Clone, Copy)]
pub struct WorkspaceContext {
    pub active_route: RwSignal<WorkspaceRoute>,
    pub active_app: RwSignal<AppId>,
    pub settings: RwSignal<UserSettings>,
    pub drive: RwSignal<VirtualDrive>,
    pub active_file_id: RwSignal<Option<String>>,
    pub launcher_open: RwSignal<bool>,
    pub header_owner_count: RwSignal<usize>,
    pub toasts: RwSignal<Vec<ToastMessage>>,
    pub command_palette_open: RwSignal<bool>,
    pub shortcuts_open: RwSignal<bool>,
    pub settings_open: RwSignal<bool>,
    pub quick_capture_open: RwSignal<bool>,
    pub power_tools_open: RwSignal<bool>,
    pub panic_mode: RwSignal<bool>,
    pub confetti_nonce: RwSignal<u64>,
    pub handoff_seq: RwSignal<u64>,
    pub last_handoff: RwSignal<Option<AppHandoff>>,
    pub storage_status: RwSignal<String>,
}

impl WorkspaceContext {
    pub fn init() -> Self {
        let initial_settings = load_settings_sync();
        let initial_drive = load_drive_sync();
        let initial_hash = read_window_hash();
        let initial_route = WorkspaceRoute::parse_hash(&initial_hash);

        let (initial_app, initial_file) = match &initial_route {
            WorkspaceRoute::Home => (AppId::Typo, None),
            WorkspaceRoute::App { app, file_id } => {
                let resolved_file = file_id
                    .as_ref()
                    .filter(|id| {
                        initial_drive
                            .get_file(id)
                            .is_some_and(|f| !f.trashed && f.app == *app)
                    })
                    .cloned()
                    .or_else(|| {
                        initial_drive
                            .files_for_app(*app)
                            .first()
                            .map(|f| f.id.clone())
                    });
                (*app, resolved_file)
            }
        };

        let ctx = Self {
            active_route: RwSignal::new(initial_route),
            active_app: RwSignal::new(initial_app),
            settings: RwSignal::new(initial_settings),
            drive: RwSignal::new(initial_drive),
            active_file_id: RwSignal::new(initial_file),
            launcher_open: RwSignal::new(false),
            header_owner_count: RwSignal::new(0),
            toasts: RwSignal::new(Vec::new()),
            command_palette_open: RwSignal::new(false),
            shortcuts_open: RwSignal::new(false),
            settings_open: RwSignal::new(false),
            quick_capture_open: RwSignal::new(false),
            power_tools_open: RwSignal::new(false),
            panic_mode: RwSignal::new(false),
            confetti_nonce: RwSignal::new(0),
            handoff_seq: RwSignal::new(0),
            last_handoff: RwSignal::new(None),
            storage_status: RwSignal::new("Saved".into()),
        };
        ctx.update_document_title();
        ctx
    }

    /// Navigate to a specific `WorkspaceRoute`, syncing signals, URL hash, and `document.title`.
    pub fn navigate_to(&self, route: WorkspaceRoute) {
        self.launcher_open.set(false);
        match &route {
            WorkspaceRoute::Home => {
                self.active_route.set(WorkspaceRoute::Home);
                write_window_hash("#/");
            }
            WorkspaceRoute::App { app, file_id } => {
                let resolved_file = file_id
                    .as_ref()
                    .filter(|id| {
                        self.drive.with_untracked(|d| {
                            d.get_file(id).is_some_and(|f| !f.trashed && f.app == *app)
                        })
                    })
                    .cloned()
                    .or_else(|| {
                        self.drive
                            .with_untracked(|d| d.files_for_app(*app).first().map(|f| f.id.clone()))
                    });
                self.active_app.set(*app);
                self.active_file_id.set(resolved_file.clone());
                let final_route = WorkspaceRoute::App {
                    app: *app,
                    file_id: resolved_file,
                };
                write_window_hash(&final_route.to_hash());
                self.active_route.set(final_route);
            }
        }
        self.update_document_title();
    }

    /// Navigate to the Home Launchpad (`#/`).
    pub fn go_home(&self) {
        self.last_handoff.set(None);
        self.navigate_to(WorkspaceRoute::Home);
    }

    /// Sync reactive route signals from an incoming browser `hashchange` event (without rewriting hash).
    pub fn sync_from_hash(&self, hash: &str) {
        let parsed = WorkspaceRoute::parse_hash(hash);
        self.launcher_open.set(false);
        match parsed {
            WorkspaceRoute::Home => {
                self.active_route.set(WorkspaceRoute::Home);
            }
            WorkspaceRoute::App { app, file_id } => {
                let resolved_file = file_id
                    .as_ref()
                    .filter(|id| {
                        self.drive
                            .with_untracked(|d| d.get_file(id).is_some_and(|f| !f.trashed))
                    })
                    .cloned()
                    .or_else(|| {
                        self.drive
                            .with_untracked(|d| d.files_for_app(app).first().map(|f| f.id.clone()))
                    });
                self.active_app.set(app);
                self.active_file_id.set(resolved_file.clone());
                self.active_route.set(WorkspaceRoute::App {
                    app,
                    file_id: resolved_file,
                });
            }
        }
        self.update_document_title();
    }

    /// Update the browser tab title to match the active independent app and document.
    pub fn update_document_title(&self) {
        let title = match self.active_route.get_untracked() {
            WorkspaceRoute::Home => SUITE_NAME.to_string(),
            WorkspaceRoute::App { app, file_id } => {
                let active_id = file_id.or_else(|| self.active_file_id.get_untracked());
                let doc_name = active_id.and_then(|id| {
                    self.drive.with_untracked(|d| {
                        d.get_file(&id)
                            .filter(|f| !f.trashed && f.app == app)
                            .map(|f| f.display_name())
                    })
                });
                match doc_name {
                    Some(name) if !name.is_empty() => format!("{name} — {}", app.name()),
                    _ => format!("{} — {SUITE_NAME}", app.name()),
                }
            }
        };
        set_document_title(&title);
    }

    pub fn switch_app(&self, app: AppId) {
        self.last_handoff.set(None);
        let current_matches = self.active_file_id.with_untracked(|id_opt| {
            id_opt.as_ref().is_some_and(|id| {
                self.drive
                    .with_untracked(|d| d.get_file(id).is_some_and(|f| f.app == app && !f.trashed))
            })
        });
        let next_id = if current_matches {
            self.active_file_id.get_untracked()
        } else {
            self.drive
                .with_untracked(|d| d.files_for_app(app).first().map(|f| f.id.clone()))
        };
        self.navigate_to(WorkspaceRoute::App {
            app,
            file_id: next_id,
        });
    }

    pub fn open_file(&self, file_id: &str) {
        let target = self
            .drive
            .with_untracked(|d| d.get_file(file_id).map(|f| (f.id.clone(), f.app)));
        if let Some((id, app)) = target {
            self.navigate_to(WorkspaceRoute::App {
                app,
                file_id: Some(id),
            });
        } else {
            self.toast_error(&BoredError::not_found(file_id));
        }
    }

    pub fn open_app_in_new_tab(&self, app: AppId) {
        open_hash_in_new_tab(&app.hash_route());
    }

    pub fn open_file_in_new_tab(&self, app: AppId, file_id: &str) {
        open_hash_in_new_tab(&app.file_hash_route(file_id));
    }

    pub fn open_current_in_new_tab(&self) {
        let hash = self.active_route.get_untracked().to_hash();
        open_hash_in_new_tab(&hash);
    }

    pub fn get_file(&self, id: &str) -> Option<FileRecord> {
        self.drive.with(|d| d.get_file(id).cloned())
    }

    pub fn files_for_app(&self, app: AppId) -> Vec<FileRecord> {
        self.drive
            .with(|d| d.files_for_app(app).into_iter().cloned().collect())
    }

    pub fn update_drive<F: FnOnce(&mut VirtualDrive)>(&self, f: F) {
        self.drive.update(f);
        self.save_drive();
        self.update_document_title();
    }

    pub fn save_drive(&self) {
        let res = self.drive.with_untracked(|d| save_drive_sync(d));
        match res {
            Ok(()) => self.storage_status.set("Saved".into()),
            Err(err) => {
                self.storage_status.set("Storage warning".into());
                self.toast_error(&err);
            }
        }
    }

    pub fn update_settings<F: FnOnce(&mut UserSettings)>(&self, f: F) {
        self.settings.update(f);
        let _ = self.settings.with_untracked(save_settings_sync);
    }

    pub fn toggle_theme(&self) {
        self.update_settings(|s| s.theme = s.theme.toggle());
    }

    pub fn toggle_density(&self) {
        self.update_settings(|s| s.density = s.density.toggle());
    }

    pub fn toggle_sidebar(&self) {
        self.update_settings(|s| s.sidebar_collapsed = !s.sidebar_collapsed);
    }

    pub fn trigger_confetti(&self) {
        self.confetti_nonce.update(|n| *n += 1);
    }

    pub fn toggle_panic_mode(&self) {
        self.panic_mode.update(|p| *p = !*p);
    }

    pub fn dismiss_toast(&self, id: &str) {
        self.toasts.update(|list| list.retain(|t| t.id != id));
    }

    pub fn toast(
        &self,
        level: ToastLevel,
        title: impl Into<String>,
        detail: impl Into<String>,
        quip: Option<String>,
    ) {
        let msg = ToastMessage {
            id: new_id("toast"),
            level,
            title: title.into(),
            detail: detail.into(),
            quip,
            timestamp_ms: now_ms(),
        };
        // Keep only the single latest understated pill so toasts never stack over the workspace.
        self.toasts.set(vec![msg]);
    }

    pub fn toast_info(&self, title: impl Into<String>, detail: impl Into<String>) {
        self.toast(ToastLevel::Info, title, detail, None);
    }

    pub fn toast_success(
        &self,
        title: impl Into<String>,
        detail: impl Into<String>,
        quip: impl Into<String>,
    ) {
        let q = quip.into();
        self.toast(
            ToastLevel::Success,
            title,
            detail,
            if q.is_empty() { None } else { Some(q) },
        );
    }

    pub fn toast_error(&self, err: &BoredError) {
        self.toast(
            ToastLevel::Error,
            "Action failed",
            err.clear.clone(),
            Some(err.quip.clone()),
        );
    }

    /// Create a 100% blank file for `app` (clean human title, zero placeholder copy) and open it.
    pub fn create_new_file_for_app(&self, app: AppId) -> FileRecord {
        let created = self.create_blank_file_internal(app, true);
        self.toast_info(format!("Created {}", created.display_name()), "");
        created
    }

    /// Create a 100% blank file for `app` silently (without showing a toast) and navigate to it.
    pub fn create_blank_file_for_app(&self, app: AppId) -> FileRecord {
        self.create_blank_file_internal(app, true)
    }

    /// Return the active file for `app` if present, otherwise open the first existing file or
    /// silently materialize a clean 100% blank file ready for immediate editing.
    pub fn ensure_active_file_for_app(&self, app: AppId) -> FileRecord {
        if let Some(active_id) = self.active_file_id.get_untracked() {
            if let Some(rec) = self
                .drive
                .with_untracked(|d| d.get_file(&active_id).filter(|f| !f.trashed && f.app == app).cloned())
            {
                return rec;
            }
        }
        if let Some(existing) = self
            .drive
            .with_untracked(|d| d.files_for_app(app).first().cloned().cloned())
        {
            self.active_file_id.set(Some(existing.id.clone()));
            return existing;
        }
        self.create_blank_file_internal(app, false)
    }

    fn create_blank_file_internal(&self, app: AppId, navigate: bool) -> FileRecord {
        let folder = app.default_folder();
        let base_title = app.blank_file_title();
        let name = self
            .drive
            .with_untracked(|d| d.unique_name_in_folder(base_title, folder));
        let content = build_blank_content_for_app(app, &name);

        let mut created_opt = None;
        self.update_drive(|d| {
            created_opt = Some(d.create_file(name, folder, app, content, false));
        });
        let created = created_opt.expect("blank file created");
        if navigate {
            self.navigate_to(WorkspaceRoute::App {
                app,
                file_id: Some(created.id.clone()),
            });
        } else {
            self.active_file_id.set(Some(created.id.clone()));
            self.update_document_title();
        }
        created
    }

    /// Opt-in: load the full collection of sample files across all 9 apps.
    pub fn load_demo_workspace(&self) {
        self.update_drive(|d| d.load_demo_data());
        self.toast_info("Sample files added", "");
    }

    /// Opt-in: load the sample file(s) for one specific app and open it immediately.
    pub fn load_sample_for_app(&self, app: AppId) -> FileRecord {
        let mut created_opt = None;
        self.update_drive(|d| {
            created_opt = Some(d.create_sample_for_app(app));
        });
        let rec = created_opt.expect("sample file created");
        if app == AppId::Hoard {
            self.switch_app(AppId::Hoard);
        } else {
            self.open_file(&rec.id);
        }
        self.toast_info(format!("Loaded {} sample", app.name()), "");
        rec
    }

    /// Clear local workspace storage back to a 100% blank state.
    pub fn clear_workspace_to_blank(&self) {
        clear_persisted_workspace();
        self.drive.set(VirtualDrive::blank());
        self.save_drive();
        self.active_file_id.set(None);
        self.update_document_title();
        self.toast_info("Workspace cleared", "");
    }

    pub fn export_workspace_zip(&self) {
        let result = self.drive.with_untracked(|d| d.export_zip());
        match result {
            Ok(bytes) => {
                let filename = format!(
                    "boredroom-backup-{}.zip",
                    chrono::Utc::now().format("%Y%m%d-%H%M")
                );
                match trigger_download_bytes(&filename, "application/zip", &bytes) {
                    Ok(()) => self.toast_success(
                        "Workspace backup exported",
                        format!("Downloaded {filename}"),
                        "",
                    ),
                    Err(e) => self.toast_error(&e),
                }
            }
            Err(e) => self.toast_error(&e),
        }
    }

    /// Dispatch a cross-app event or handoff through the shared workspace bus.
    pub fn dispatch(&self, event: CrossAppEvent) {
        let next_seq = self.handoff_seq.get_untracked() + 1;
        self.handoff_seq.set(next_seq);

        match &event {
            CrossAppEvent::SwitchApp(app) => {
                self.switch_app(*app);
            }
            CrossAppEvent::OpenFile(file_id) => {
                self.open_file(file_id);
            }
            CrossAppEvent::OpenInTypo { title, blocks_json } => {
                let clean_title = clean_handoff_title(title, AppId::Typo);
                let content = if serde_json::from_str::<TypoDoc>(blocks_json).is_ok() {
                    blocks_json.clone()
                } else {
                    let blocks: Vec<DocBlock> =
                        serde_json::from_str(blocks_json).unwrap_or_else(|_| {
                            vec![DocBlock {
                                id: new_id("blk"),
                                kind: BlockKind::Paragraph,
                                text: blocks_json.clone(),
                                ..Default::default()
                            }]
                        });
                    let doc = TypoDoc {
                        title: clean_title.clone(),
                        subtitle: String::new(),
                        icon: String::new(),
                        blocks,
                        comments: Vec::new(),
                        updated_at: now_iso(),
                        page_mode: true,
                        font_family: "sans".into(),
                    };
                    serde_json::to_string_pretty(&doc).unwrap_or_default()
                };
                let mut created_id = None;
                self.update_drive(|d| {
                    let unique = d.unique_name_in_folder(&clean_title, "/Documents");
                    let rec = d.create_file(unique, "/Documents", AppId::Typo, content, false);
                    created_id = Some(rec.id);
                });
                self.navigate_to(WorkspaceRoute::App {
                    app: AppId::Typo,
                    file_id: created_id,
                });
            }
            CrossAppEvent::OpenInCellmate { title, csv_or_rows } => {
                let clean_title = clean_handoff_title(title, AppId::Cellmate);
                let wb = workbook_from_csv(&clean_title, csv_or_rows);
                let json = serde_json::to_string_pretty(&wb).unwrap_or_default();
                let mut created_id = None;
                self.update_drive(|d| {
                    let unique = d.unique_name_in_folder(&clean_title, "/Spreadsheets");
                    let rec =
                        d.create_file(unique, "/Spreadsheets", AppId::Cellmate, json, false);
                    created_id = Some(rec.id);
                });
                self.navigate_to(WorkspaceRoute::App {
                    app: AppId::Cellmate,
                    file_id: created_id,
                });
            }
            CrossAppEvent::OpenInSlideways { title, slides_json } => {
                let clean_title = clean_handoff_title(title, AppId::Slideways);
                let mut created_id = None;
                self.update_drive(|d| {
                    let unique = d.unique_name_in_folder(&clean_title, "/Presentations");
                    let rec = d.create_file(
                        unique,
                        "/Presentations",
                        AppId::Slideways,
                        slides_json.clone(),
                        false,
                    );
                    created_id = Some(rec.id);
                });
                self.navigate_to(WorkspaceRoute::App {
                    app: AppId::Slideways,
                    file_id: created_id,
                });
            }
            CrossAppEvent::OpenInSquint {
                title,
                pdf_bytes_base64,
                ..
            } => {
                let file_name = if title.to_ascii_lowercase().ends_with(".pdf") {
                    title.clone()
                } else {
                    format!("{}.pdf", sanitize_filename(title))
                };
                let mut created_id = None;
                self.update_drive(|d| {
                    let rec = d.create_file(
                        file_name,
                        "/PDFs",
                        AppId::Squint,
                        pdf_bytes_base64.clone(),
                        true,
                    );
                    created_id = Some(rec.id);
                });
                self.navigate_to(WorkspaceRoute::App {
                    app: AppId::Squint,
                    file_id: created_id,
                });
            }
            CrossAppEvent::ScheduleFromEmail { .. } => {
                self.navigate_to(WorkspaceRoute::App {
                    app: AppId::Overbook,
                    file_id: None,
                });
            }
            CrossAppEvent::CreateNoteFromSelection { title, body, tag } => {
                self.update_drive(|d| {
                    let target_id = if d.get_file(seed::SAMPLE_NAPKIN_FILE_ID).is_some() {
                        seed::SAMPLE_NAPKIN_FILE_ID.to_string()
                    } else if let Some(first) = d.files_for_app(AppId::Napkin).first() {
                        first.id.clone()
                    } else {
                        let empty_ws = NapkinWorkspace {
                            notes: Vec::new(),
                            notebooks: vec!["Notes".into()],
                        };
                        let rec = d.create_file(
                            "Notes",
                            "/Notes",
                            AppId::Napkin,
                            serde_json::to_string_pretty(&empty_ws).unwrap_or_default(),
                            false,
                        );
                        rec.id
                    };

                    let mut ws: NapkinWorkspace =
                        d.load_json_file(&target_id).unwrap_or_else(|| NapkinWorkspace {
                            notes: Vec::new(),
                            notebooks: vec!["Notes".into()],
                        });
                    if !ws.notebooks.iter().any(|n| n == "Notes") {
                        ws.notebooks.insert(0, "Notes".into());
                    }
                    ws.notes.insert(
                        0,
                        NapkinNote {
                            id: new_id("note"),
                            title: title.clone(),
                            body: body.clone(),
                            notebook: "Notes".into(),
                            tags: if tag.is_empty() {
                                Vec::new()
                            } else {
                                vec![tag.clone()]
                            },
                            pinned: false,
                            color_tint: None,
                            checklist: Vec::new(),
                            updated_at: now_iso(),
                        },
                    );
                    let _ = d.save_json_file(&target_id, &ws, None);
                });
                self.toast_info(format!("Saved \"{title}\" to Napkin"), "");
            }
            CrossAppEvent::ComposeEmail { .. } => {
                self.navigate_to(WorkspaceRoute::App {
                    app: AppId::ReplyAll,
                    file_id: None,
                });
            }
            CrossAppEvent::TriggerConfetti => {
                self.trigger_confetti();
            }
            CrossAppEvent::TogglePanicMode => {
                self.toggle_panic_mode();
            }
            CrossAppEvent::ShowToast {
                level,
                title,
                detail,
                quip,
            } => {
                self.toast(*level, title.clone(), detail.clone(), quip.clone());
            }
            CrossAppEvent::MacroTriggered { .. } => {
                self.power_tools_open.set(true);
            }
        }

        self.last_handoff.set(Some(AppHandoff {
            seq: next_seq,
            event,
        }));
    }
}

/// Build clean, 100% blank serialized JSON payload for any application.
pub fn build_blank_content_for_app(app: AppId, title: &str) -> String {
    let ts = now_iso();
    match app {
        AppId::Typo => {
            let doc = TypoDoc {
                title: title.to_string(),
                subtitle: String::new(),
                icon: String::new(),
                blocks: vec![DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Paragraph,
                    text: String::new(),
                    ..Default::default()
                }],
                comments: Vec::new(),
                updated_at: ts,
                page_mode: true,
                font_family: "sans".into(),
            };
            serde_json::to_string_pretty(&doc).unwrap_or_default()
        }
        AppId::Cellmate => {
            let wb = CellmateWorkbook {
                title: title.to_string(),
                active_sheet: 0,
                sheets: vec![SpreadsheetSheet {
                    name: "Sheet 1".into(),
                    rows: 40,
                    cols: 16,
                    cells: BTreeMap::new(),
                    col_widths: BTreeMap::new(),
                    charts: Vec::new(),
                }],
            };
            serde_json::to_string_pretty(&wb).unwrap_or_default()
        }
        AppId::Slideways => {
            let deck = SlideDeck {
                title: title.to_string(),
                theme: SlideTheme::MinimalLight,
                slides: vec![Slide {
                    id: new_id("sl"),
                    layout: SlideLayout::TitleSlide,
                    title: String::new(),
                    subtitle: String::new(),
                    bullets: Vec::new(),
                    elements: Vec::new(),
                    speaker_notes: String::new(),
                    accent_override: None,
                }],
            };
            serde_json::to_string_pretty(&deck).unwrap_or_default()
        }
        AppId::Napkin => {
            let ws = NapkinWorkspace {
                notes: vec![NapkinNote {
                    id: new_id("note"),
                    title: String::new(),
                    body: String::new(),
                    notebook: "Notes".into(),
                    tags: Vec::new(),
                    pinned: false,
                    color_tint: None,
                    checklist: Vec::new(),
                    updated_at: ts,
                }],
                notebooks: vec!["Notes".into()],
            };
            serde_json::to_string_pretty(&ws).unwrap_or_default()
        }
        AppId::RedTape => {
            let ws = FormWorkspace {
                forms: vec![RedTapeForm {
                    id: new_id("form"),
                    title: title.to_string(),
                    description: String::new(),
                    accent_color: "#0071E3".into(),
                    published: false,
                    questions: vec![FormQuestion {
                        id: new_id("q"),
                        prompt: String::new(),
                        kind: QuestionKind::ShortText,
                        required: false,
                        options: Vec::new(),
                        helper_text: String::new(),
                    }],
                    submissions: Vec::new(),
                    updated_at: ts,
                }],
            };
            serde_json::to_string_pretty(&ws).unwrap_or_default()
        }
        AppId::ReplyAll => {
            let ws = MailWorkspace {
                threads: Vec::new(),
                rules: Vec::new(),
            };
            serde_json::to_string_pretty(&ws).unwrap_or_default()
        }
        AppId::Overbook => {
            let ws = CalendarWorkspace {
                events: Vec::new(),
                selected_date: chrono::Utc::now().format("%Y-%m-%d").to_string(),
            };
            serde_json::to_string_pretty(&ws).unwrap_or_default()
        }
        AppId::Squint => {
            let ws = SquintWorkspace::default();
            serde_json::to_string_pretty(&ws).unwrap_or_default()
        }
        AppId::Hoard => String::new(),
    }
}

fn clean_handoff_title(title: &str, app: AppId) -> String {
    let cleaned = boredroom_core::clean_display_name(title);
    if cleaned.is_empty() {
        app.blank_file_title().to_string()
    } else {
        cleaned
    }
}

fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "Untitled".into()
    } else {
        trimmed.to_string()
    }
}

fn workbook_from_csv(title: &str, csv_text: &str) -> CellmateWorkbook {
    let mut cells = BTreeMap::new();
    let mut max_cols = 8usize;
    let mut row_count = 0usize;

    for (r_idx, line) in csv_text.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        row_count = r_idx + 1;
        let parts = parse_csv_line(line);
        max_cols = max_cols.max(parts.len() + 2);
        for (c_idx, val) in parts.into_iter().enumerate() {
            let col_label = col_index_to_letters(c_idx);
            let addr = format!("{col_label}{}", r_idx + 1);
            cells.insert(
                addr,
                CellData {
                    raw: val,
                    style: CellStyle {
                        bold: r_idx == 0,
                        bg_color: if r_idx == 0 {
                            Some("#F7F7F5".into())
                        } else {
                            None
                        },
                        ..Default::default()
                    },
                },
            );
        }
    }

    CellmateWorkbook {
        title: title.into(),
        active_sheet: 0,
        sheets: vec![SpreadsheetSheet {
            name: "Sheet 1".into(),
            rows: (row_count + 15).max(30),
            cols: max_cols,
            cells,
            col_widths: BTreeMap::new(),
            charts: Vec::new(),
        }],
    }
}

fn parse_csv_line(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' => {
                if in_quotes && chars.peek() == Some(&'"') {
                    cur.push('"');
                    chars.next();
                } else {
                    in_quotes = !in_quotes;
                }
            }
            ',' if !in_quotes => {
                out.push(cur.trim().to_string());
                cur.clear();
            }
            _ => cur.push(c),
        }
    }
    out.push(cur.trim().to_string());
    out
}

fn col_index_to_letters(mut idx: usize) -> String {
    let mut out = String::new();
    loop {
        let rem = idx % 26;
        out.insert(0, (b'A' + rem as u8) as char);
        if idx < 26 {
            break;
        }
        idx = idx / 26 - 1;
    }
    out
}
