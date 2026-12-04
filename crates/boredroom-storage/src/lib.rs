//! Pure-Rust VirtualDrive, IndexedDB/localStorage persistence, cross-tab sync, ZIP backup/restore,
//! blank-by-default factories, opt-in demo content, shared `IndependentAppHeader`, and reactive `WorkspaceContext`.

pub mod context;
pub mod drive;
pub mod header;
pub mod icons;
pub mod persistence;
pub mod seed;
pub mod zip;

pub use context::{build_blank_content_for_app, WorkspaceContext};
pub use drive::{compute_size_bytes, format_bytes, VirtualDrive, DRIVE_SCHEMA_VERSION};
pub use header::{HeaderActions, HeaderCenter, IndependentAppHeader};
pub use icons::{
    app_icon_svg, icon_close, icon_external_link, icon_home, icon_moon, icon_more_horizontal,
    icon_plus, icon_search, icon_settings, icon_sun, icon_waffle,
};
pub use persistence::{
    clear_persisted_workspace, copy_text_to_clipboard, load_drive_from_idb, load_drive_sync,
    load_settings_sync, open_hash_in_new_tab, read_window_hash, save_drive_sync,
    save_settings_sync, set_document_title, subscribe_cross_tab_sync, trigger_download_bytes,
    write_window_hash, DRIVE_STORAGE_KEY, SETTINGS_STORAGE_KEY, SYNC_CHANNEL_NAME,
};
pub use seed::{
    build_seeded_drive, decode_base64_bytes, generate_minimal_starter_pdf, SAMPLE_CALENDAR_FILE_ID,
    SAMPLE_CELLMATE_FILE_ID, SAMPLE_FORMS_FILE_ID, SAMPLE_MAIL_FILE_ID, SAMPLE_NAPKIN_FILE_ID,
    SAMPLE_PDF_FILE_ID, SAMPLE_SLIDEWAYS_FILE_ID, SAMPLE_SQUINT_FILE_ID, SAMPLE_TYPO_FILE_ID,
    SAMPLE_TYPO_MEMO_ID,
};
pub use zip::{crc32, read_zip, write_zip, ZipEntry};

#[cfg(test)]
mod tests {
    use super::*;
    use boredroom_core::{
        AppId, CalendarWorkspace, CellmateWorkbook, FormWorkspace, MailWorkspace, NapkinWorkspace,
        SlideDeck, TypoDoc,
    };

    #[test]
    fn cross_tab_sync_ignores_self_originated_messages() {
        let msg = persistence::format_sync_message("tab_alpha", "drive_updated");
        assert_eq!(persistence::parse_remote_sync_message(&msg, "tab_alpha"), None);
        assert_eq!(
            persistence::parse_remote_sync_message(&msg, "tab_beta"),
            Some("drive_updated")
        );
        assert_eq!(
            persistence::parse_remote_sync_message("drive_updated", "tab_beta"),
            None
        );
    }

    #[test]
    fn default_initial_drive_starts_completely_blank() {
        let drive = VirtualDrive::default_initial();
        assert!(drive.files.is_empty());
        assert!(drive.folders.contains(&"/Documents".to_string()));
        assert!(drive.folders.contains(&"/Spreadsheets".to_string()));
        assert!(drive.folders.contains(&"/Presentations".to_string()));
        assert!(drive.folders.contains(&"/Notes".to_string()));
        assert!(drive.folders.contains(&"/Forms".to_string()));
        assert!(drive.folders.contains(&"/PDFs".to_string()));
        assert!(drive.folders.contains(&"/Uploads".to_string()));
    }

    #[test]
    fn blank_factories_produce_clean_empty_documents() {
        let typo_json = build_blank_content_for_app(AppId::Typo, "Untitled document");
        let typo: TypoDoc = serde_json::from_str(&typo_json).unwrap();
        assert_eq!(typo.title, "Untitled document");
        assert!(typo.subtitle.is_empty());
        assert_eq!(typo.blocks.len(), 1);
        assert!(typo.blocks[0].text.is_empty());

        let cell_json = build_blank_content_for_app(AppId::Cellmate, "Untitled spreadsheet");
        let wb: CellmateWorkbook = serde_json::from_str(&cell_json).unwrap();
        assert_eq!(wb.sheets.len(), 1);
        assert_eq!(wb.sheets[0].name, "Sheet 1");
        assert!(wb.sheets[0].cells.is_empty());

        let deck_json = build_blank_content_for_app(AppId::Slideways, "Untitled presentation");
        let deck: SlideDeck = serde_json::from_str(&deck_json).unwrap();
        assert_eq!(deck.slides.len(), 1);
        assert!(deck.slides[0].title.is_empty());
        assert!(deck.slides[0].subtitle.is_empty());

        let mail_json = build_blank_content_for_app(AppId::ReplyAll, "Mailbox");
        let mail: MailWorkspace = serde_json::from_str(&mail_json).unwrap();
        assert!(mail.threads.is_empty());

        let cal_json = build_blank_content_for_app(AppId::Overbook, "Calendar");
        let cal: CalendarWorkspace = serde_json::from_str(&cal_json).unwrap();
        assert!(cal.events.is_empty());
    }

    #[test]
    fn opt_in_demo_and_per_app_sample_loading_work() {
        let mut drive = VirtualDrive::blank();
        assert!(drive.files.is_empty());

        let sample = drive.create_sample_for_app(AppId::Typo);
        assert_eq!(sample.id, SAMPLE_TYPO_FILE_ID);
        assert_eq!(drive.files.len(), 1);

        drive.load_demo_data();
        assert!(drive.files.len() >= 9);

        drive.clear_to_blank();
        assert!(drive.files.is_empty());
    }

    #[test]
    fn seeded_drive_contains_valid_typed_content_for_all_nine_apps() {
        let drive = VirtualDrive::seeded();
        assert!(drive.files.len() >= 9);

        let typo: TypoDoc = drive
            .load_json_file(SAMPLE_TYPO_FILE_ID)
            .expect("Typo starter doc should deserialize");
        assert!(!typo.blocks.is_empty());

        let wb: CellmateWorkbook = drive
            .load_json_file(SAMPLE_CELLMATE_FILE_ID)
            .expect("Cellmate starter workbook should deserialize");
        assert_eq!(wb.sheets.len(), 2);
        assert!(wb.sheets[0].cells.contains_key("B7"));

        let deck: SlideDeck = drive
            .load_json_file(SAMPLE_SLIDEWAYS_FILE_ID)
            .expect("Slideways starter deck should deserialize");
        assert_eq!(deck.slides.len(), 5);

        let mail: MailWorkspace = drive
            .load_json_file(SAMPLE_MAIL_FILE_ID)
            .expect("ReplyAll starter mailbox should deserialize");
        assert!(mail.threads.len() >= 5);

        let cal: CalendarWorkspace = drive
            .load_json_file(SAMPLE_CALENDAR_FILE_ID)
            .expect("Overbook starter calendar should deserialize");
        let two_pm_count = cal.events.iter().filter(|e| e.start_hour == 14).count();
        assert!(two_pm_count >= 3);

        let napkin: NapkinWorkspace = drive
            .load_json_file(SAMPLE_NAPKIN_FILE_ID)
            .expect("Napkin starter workspace should deserialize");
        assert!(napkin.notes.len() >= 4);

        let forms: FormWorkspace = drive
            .load_json_file(SAMPLE_FORMS_FILE_ID)
            .expect("RedTape starter workspace should deserialize");
        assert!(forms.forms.len() >= 2);
        assert!(forms.forms[0].submissions.len() >= 4);

        let pdf_file = drive
            .get_file(SAMPLE_PDF_FILE_ID)
            .expect("Sample PDF should exist");
        assert!(pdf_file.is_base64);
        let pdf_bytes = decode_base64_bytes(&pdf_file.content).expect("Valid base64 PDF");
        assert!(pdf_bytes.starts_with(b"%PDF-1.4"));
        assert!(String::from_utf8_lossy(&pdf_bytes).contains("%%EOF"));
    }

    #[test]
    fn versioning_snapshot_and_restore_work_cleanly() {
        let mut drive = VirtualDrive::new();
        let file = drive.create_file(
            "Notes",
            "/Documents",
            AppId::Typo,
            "v1 content".into(),
            false,
        );
        drive
            .save_content(&file.id, "v2 content".into(), Some("Before major edit"))
            .unwrap();
        let updated = drive.get_file(&file.id).unwrap();
        assert_eq!(updated.content, "v2 content");
        assert_eq!(updated.versions.len(), 1);
        let ver_id = updated.versions[0].id.clone();

        drive.restore_version(&file.id, &ver_id).unwrap();
        let restored = drive.get_file(&file.id).unwrap();
        assert_eq!(restored.content, "v1 content");
        assert_eq!(restored.versions.len(), 2);
    }

    #[test]
    fn zip_roundtrip_and_drive_backup_restore() {
        let entries = vec![
            ZipEntry::new("hello.txt", b"Hello Boredroom from pure Rust ZIP!".to_vec()),
            ZipEntry::new("nested/repeated.txt", "synergy ".repeat(200).into_bytes()),
            ZipEntry::new("empty.bin", Vec::new()),
        ];
        let archive = write_zip(&entries).expect("ZIP creation should succeed");
        let parsed = read_zip(&archive).expect("ZIP reading should succeed");
        assert_eq!(parsed, entries);

        let seeded = VirtualDrive::seeded();
        let backup_zip = seeded.export_zip().expect("Drive export_zip should succeed");
        let restored =
            VirtualDrive::import_zip(&backup_zip).expect("Drive import_zip should succeed");
        assert_eq!(restored.files.len(), seeded.files.len());
        assert_eq!(
            restored.get_file(SAMPLE_TYPO_FILE_ID).unwrap().name,
            seeded.get_file(SAMPLE_TYPO_FILE_ID).unwrap().name
        );
    }

    #[test]
    fn search_and_trash_lifecycle() {
        let mut drive = VirtualDrive::seeded();
        let hits = drive.search("coffee");
        assert!(!hits.is_empty());

        drive.set_trashed(SAMPLE_TYPO_MEMO_ID, true).unwrap();
        assert_eq!(drive.trashed_files().len(), 1);
        assert!(drive
            .list_files(false)
            .iter()
            .all(|f| f.id != SAMPLE_TYPO_MEMO_ID));

        let removed = drive.empty_trash();
        assert_eq!(removed, 1);
        assert!(drive.get_file(SAMPLE_TYPO_MEMO_ID).is_none());
    }
}
