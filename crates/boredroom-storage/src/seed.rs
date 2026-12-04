use base64::Engine;
use boredroom_core::{
    now_iso, AppId, BlockKind, CalendarEvent, CalendarWorkspace, CellAlign, CellData, CellStyle,
    CellmateWorkbook, ChartKind, DocBlock, DocComment, EmailAttachment, EmailMessage, EmailThread,
    EventCategory, FileRecord, FileVersionSnapshot, FormQuestion, FormSubmission, FormWorkspace,
    MailFolder, MailRuleConfig, MailWorkspace, NapkinNote, NapkinWorkspace, NoteCheckItem,
    NumberFormat, PdfAnnotation, PdfAnnotationKind, QuestionKind, RedTapeForm, SheetChart, Slide,
    SlideDeck, SlideLayout, SlideTheme, SpreadsheetSheet, SquintWorkspace, TypoDoc,
};
use std::collections::BTreeMap;

use crate::drive::VirtualDrive;

pub const SAMPLE_TYPO_FILE_ID: &str = "typo_q4_plan";
pub const SAMPLE_TYPO_MEMO_ID: &str = "typo_fun_charter";
pub const SAMPLE_CELLMATE_FILE_ID: &str = "cell_q4_budget";
pub const SAMPLE_SLIDEWAYS_FILE_ID: &str = "deck_q4_synergy";
pub const SAMPLE_MAIL_FILE_ID: &str = "mail_workspace";
pub const SAMPLE_CALENDAR_FILE_ID: &str = "cal_workspace";
pub const SAMPLE_NAPKIN_FILE_ID: &str = "napkin_workspace";
pub const SAMPLE_FORMS_FILE_ID: &str = "forms_workspace";
pub const SAMPLE_PDF_FILE_ID: &str = "pdf_handbook_q4";
pub const SAMPLE_SQUINT_FILE_ID: &str = "squint_workspace";

/// Construct the full pre-seeded Boredroom VirtualDrive with starter content for all 9 apps.
pub fn build_seeded_drive() -> VirtualDrive {
    let mut drive = VirtualDrive::new();
    let ts = now_iso();

    // 1. Typo starter doc #1
    let typo_doc = sample_typo_doc(&ts);
    let typo_json = serde_json::to_string_pretty(&typo_doc).unwrap_or_default();
    let typo_prev_json = typo_json.replace("60 frames per second", "30 frames per second (legacy)");
    drive.upsert_file(FileRecord {
        id: SAMPLE_TYPO_FILE_ID.into(),
        name: "Q4 Master Plan (Final_v3_ACTUALLY_FINAL).typo.json".into(),
        folder_path: "/Documents".into(),
        app: AppId::Typo,
        mime_type: AppId::Typo.mime_type().into(),
        size_bytes: typo_json.len(),
        content: typo_json,
        is_base64: false,
        starred: true,
        trashed: false,
        tags: vec!["q4".into(), "strategy".into(), "final".into()],
        created_at: ts.clone(),
        updated_at: ts.clone(),
        versions: vec![FileVersionSnapshot {
            id: "ver_typo_1".into(),
            label: "v1 — Pre-coffee rough draft".into(),
            timestamp: "2026-11-28T09:15:00Z".into(),
            size_bytes: typo_prev_json.len(),
            content: typo_prev_json,
            is_base64: false,
        }],
    });

    // 1b. Typo starter doc #2
    let memo_doc = sample_typo_memo(&ts);
    let memo_json = serde_json::to_string_pretty(&memo_doc).unwrap_or_default();
    drive.upsert_file(FileRecord {
        id: SAMPLE_TYPO_MEMO_ID.into(),
        name: "Mandatory Fun Committee Charter.typo.json".into(),
        folder_path: "/Documents".into(),
        app: AppId::Typo,
        mime_type: AppId::Typo.mime_type().into(),
        size_bytes: memo_json.len(),
        content: memo_json,
        is_base64: false,
        starred: false,
        trashed: false,
        tags: vec!["culture".into(), "hr".into()],
        created_at: ts.clone(),
        updated_at: ts.clone(),
        versions: Vec::new(),
    });

    // 2. Cellmate starter workbook
    let workbook = sample_cellmate_workbook();
    let wb_json = serde_json::to_string_pretty(&workbook).unwrap_or_default();
    drive.upsert_file(FileRecord {
        id: SAMPLE_CELLMATE_FILE_ID.into(),
        name: "Q4 Department Budget & Coffee KPIs.cell.json".into(),
        folder_path: "/Spreadsheets".into(),
        app: AppId::Cellmate,
        mime_type: AppId::Cellmate.mime_type().into(),
        size_bytes: wb_json.len(),
        content: wb_json,
        is_base64: false,
        starred: true,
        trashed: false,
        tags: vec!["budget".into(), "kpi".into(), "coffee".into()],
        created_at: ts.clone(),
        updated_at: ts.clone(),
        versions: Vec::new(),
    });

    // 3. Slideways starter deck
    let deck = sample_slide_deck();
    let deck_json = serde_json::to_string_pretty(&deck).unwrap_or_default();
    drive.upsert_file(FileRecord {
        id: SAMPLE_SLIDEWAYS_FILE_ID.into(),
        name: "Q4 Synergy Pitch Deck.deck.json".into(),
        folder_path: "/Decks".into(),
        app: AppId::Slideways,
        mime_type: AppId::Slideways.mime_type().into(),
        size_bytes: deck_json.len(),
        content: deck_json,
        is_base64: false,
        starred: true,
        trashed: false,
        tags: vec!["pitch".into(), "q4".into(), "slides".into()],
        created_at: ts.clone(),
        updated_at: ts.clone(),
        versions: Vec::new(),
    });

    // 4. ReplyAll workspace
    let mail = sample_mail_workspace();
    let mail_json = serde_json::to_string_pretty(&mail).unwrap_or_default();
    drive.upsert_file(FileRecord {
        id: SAMPLE_MAIL_FILE_ID.into(),
        name: "ReplyAll Mailbox.mail.json".into(),
        folder_path: "/Workspace".into(),
        app: AppId::ReplyAll,
        mime_type: AppId::ReplyAll.mime_type().into(),
        size_bytes: mail_json.len(),
        content: mail_json,
        is_base64: false,
        starred: false,
        trashed: false,
        tags: vec!["email".into(), "inbox".into()],
        created_at: ts.clone(),
        updated_at: ts.clone(),
        versions: Vec::new(),
    });

    // 5. Overbook workspace
    let cal = sample_calendar_workspace();
    let cal_json = serde_json::to_string_pretty(&cal).unwrap_or_default();
    drive.upsert_file(FileRecord {
        id: SAMPLE_CALENDAR_FILE_ID.into(),
        name: "Overbook Schedule.cal.json".into(),
        folder_path: "/Workspace".into(),
        app: AppId::Overbook,
        mime_type: AppId::Overbook.mime_type().into(),
        size_bytes: cal_json.len(),
        content: cal_json,
        is_base64: false,
        starred: false,
        trashed: false,
        tags: vec!["calendar".into(), "meetings".into()],
        created_at: ts.clone(),
        updated_at: ts.clone(),
        versions: Vec::new(),
    });

    // 6. Napkin workspace
    let napkin = sample_napkin_workspace(&ts);
    let napkin_json = serde_json::to_string_pretty(&napkin).unwrap_or_default();
    drive.upsert_file(FileRecord {
        id: SAMPLE_NAPKIN_FILE_ID.into(),
        name: "Napkin Notebooks.napkin.json".into(),
        folder_path: "/Workspace".into(),
        app: AppId::Napkin,
        mime_type: AppId::Napkin.mime_type().into(),
        size_bytes: napkin_json.len(),
        content: napkin_json,
        is_base64: false,
        starred: false,
        trashed: false,
        tags: vec!["notes".into(), "ideas".into()],
        created_at: ts.clone(),
        updated_at: ts.clone(),
        versions: Vec::new(),
    });

    // 7. RedTape forms workspace
    let forms = sample_forms_workspace(&ts);
    let forms_json = serde_json::to_string_pretty(&forms).unwrap_or_default();
    drive.upsert_file(FileRecord {
        id: SAMPLE_FORMS_FILE_ID.into(),
        name: "RedTape Surveys.form.json".into(),
        folder_path: "/Workspace".into(),
        app: AppId::RedTape,
        mime_type: AppId::RedTape.mime_type().into(),
        size_bytes: forms_json.len(),
        content: forms_json,
        is_base64: false,
        starred: false,
        trashed: false,
        tags: vec!["forms".into(), "surveys".into()],
        created_at: ts.clone(),
        updated_at: ts.clone(),
        versions: Vec::new(),
    });

    // 8. Squint sample real PDF + annotations store
    let pdf_bytes = generate_minimal_starter_pdf();
    drive.ensure_sample_pdf(&pdf_bytes);

    let squint = SquintWorkspace {
        recent_file_id: Some(SAMPLE_PDF_FILE_ID.into()),
        annotations: vec![
            PdfAnnotation {
                id: "ann_1".into(),
                file_id: SAMPLE_PDF_FILE_ID.into(),
                page: 0,
                kind: PdfAnnotationKind::Highlight,
                x: 68.0,
                y: 165.0,
                w: 360.0,
                h: 22.0,
                color: "#fde047".into(),
                text: "Key policy: meetings under 15 minutes qualify as emails.".into(),
                created_at: ts.clone(),
            },
            PdfAnnotation {
                id: "ann_2".into(),
                file_id: SAMPLE_PDF_FILE_ID.into(),
                page: 1,
                kind: PdfAnnotationKind::StickyNote,
                x: 410.0,
                y: 220.0,
                w: 24.0,
                h: 24.0,
                color: "#60a5fa".into(),
                text: "Ask Finance if espresso counts as 'cloud infrastructure'.".into(),
                created_at: ts.clone(),
            },
        ],
    };
    let squint_json = serde_json::to_string_pretty(&squint).unwrap_or_default();
    drive.upsert_file(FileRecord {
        id: SAMPLE_SQUINT_FILE_ID.into(),
        name: "Squint Annotations.squint.json".into(),
        folder_path: "/Workspace".into(),
        app: AppId::Squint,
        mime_type: "application/vnd.boredroom.squint+json".into(),
        size_bytes: squint_json.len(),
        content: squint_json,
        is_base64: false,
        starred: false,
        trashed: false,
        tags: vec!["annotations".into(), "pdf".into()],
        created_at: ts.clone(),
        updated_at: ts,
        versions: Vec::new(),
    });

    drive
}

fn sample_typo_doc(ts: &str) -> TypoDoc {
    TypoDoc {
        title: "Q4 Master Plan (Definitely Final)".into(),
        subtitle: "How we will look wildly productive at 60 frames per second while reducing unnecessary meetings by 38%.".into(),
        icon: "doc".into(),
        updated_at: ts.into(),
        blocks: vec![
            DocBlock {
                id: "blk_1".into(),
                kind: BlockKind::Heading1,
                text: "Executive Summary".into(),
                ..Default::default()
            },
            DocBlock {
                id: "blk_2".into(),
                kind: BlockKind::Paragraph,
                text: "This quarter we are replacing three separate legacy SaaS subscriptions with Boredroom — a calm, local-first Rust/WASM office suite that opens instantaneously and never asks you to 'sign in again to continue thinking.'".into(),
                ..Default::default()
            },
            DocBlock {
                id: "blk_3".into(),
                kind: BlockKind::Callout,
                text: "Pro Tip: Type '/' on any block to switch styles, export to a real PDF in Squint, or press Ctrl+K to teleport anywhere in Boredroom.".into(),
                callout_icon: Some("bulb".into()),
                ..Default::default()
            },
            DocBlock {
                id: "blk_4".into(),
                kind: BlockKind::Heading2,
                text: "Q4 Launch Checklist".into(),
                ..Default::default()
            },
            DocBlock {
                id: "blk_5".into(),
                kind: BlockKind::Checklist,
                text: "Ship Cellmate formula engine with circular-reference snark".into(),
                checked: true,
                ..Default::default()
            },
            DocBlock {
                id: "blk_6".into(),
                kind: BlockKind::Checklist,
                text: "Audit the Tuesday 2 PM triple-booked calendar anomaly in Overbook".into(),
                checked: false,
                ..Default::default()
            },
            DocBlock {
                id: "blk_7".into(),
                kind: BlockKind::Checklist,
                text: "Finalize office snack ballot in RedTape before Engineering mutinies".into(),
                checked: false,
                ..Default::default()
            },
            DocBlock {
                id: "blk_8".into(),
                kind: BlockKind::Heading2,
                text: "Resource Allocation Snapshot".into(),
                ..Default::default()
            },
            DocBlock {
                id: "blk_9".into(),
                kind: BlockKind::Table,
                table_rows: vec![
                    vec!["Initiative".into(), "Owner".into(), "Status".into()],
                    vec!["Zero-Lag Docs".into(), "Alex M.".into(), "On Track".into()],
                    vec!["Espresso Telemetry".into(), "Priya K.".into(), "Critical".into()],
                    vec!["Meeting Detox".into(), "Jordan R.".into(), "In Review".into()],
                ],
                ..Default::default()
            },
            DocBlock {
                id: "blk_10".into(),
                kind: BlockKind::Quote,
                text: "\"If a meeting has no agenda, it is legally a podcast.\" — Boredroom Handbook, Section 4.2".into(),
                ..Default::default()
            },
        ],
        comments: vec![DocComment {
            id: "cmt_1".into(),
            block_id: "blk_6".into(),
            author: "Priya Kapoor".into(),
            body: "Can we make Tuesday 2 PM a quadruple-booking for symmetry?".into(),
            created_at: "2026-12-03T10:20:00Z".into(),
            resolved: false,
        }],
        page_mode: true,
        font_family: "sans".into(),
    }
}

fn sample_typo_memo(ts: &str) -> TypoDoc {
    TypoDoc {
        title: "Mandatory Fun Committee Charter".into(),
        subtitle: "Guidelines for voluntary enthusiasm that is nonetheless tracked in a spreadsheet.".into(),
        icon: "sparkles".into(),
        updated_at: ts.into(),
        blocks: vec![
            DocBlock {
                id: "m_1".into(),
                kind: BlockKind::Heading1,
                text: "Article I — Icebreakers".into(),
                ..Default::default()
            },
            DocBlock {
                id: "m_2".into(),
                kind: BlockKind::BulletList,
                text: "Two Truths and a Lie is permanently retired pending HR review.".into(),
                ..Default::default()
            },
            DocBlock {
                id: "m_3".into(),
                kind: BlockKind::BulletList,
                text: "All team offsites must include at least one person silently checking Cellmate.".into(),
                ..Default::default()
            },
        ],
        comments: Vec::new(),
        page_mode: true,
        font_family: "sans".into(),
    }
}

fn sample_cellmate_workbook() -> CellmateWorkbook {
    let mut cells = BTreeMap::new();
    let header_style = CellStyle {
        bold: true,
        align: CellAlign::Left,
        bg_color: Some("#f1f5f9".into()),
        ..Default::default()
    };
    let currency_style = CellStyle {
        align: CellAlign::Right,
        number_format: NumberFormat::Currency,
        ..Default::default()
    };
    let bold_currency = CellStyle {
        bold: true,
        align: CellAlign::Right,
        number_format: NumberFormat::Currency,
        bg_color: Some("#eef2ff".into()),
        ..Default::default()
    };

    for (col, label) in [
        ("A1", "Category"),
        ("B1", "Q4 Budget"),
        ("C1", "Q4 Actual"),
        ("D1", "Variance"),
        ("E1", "Status"),
    ] {
        cells.insert(
            col.into(),
            CellData {
                raw: label.into(),
                style: header_style.clone(),
            },
        );
    }

    let rows = [
        ("Specialty Coffee & Oat Milk", "4200", "5180"),
        ("Cloud & WASM Compute", "12500", "11400"),
        ("Ergonomic Standing Desks", "6800", "6200"),
        ("Offsite Catering (Bagels)", "3100", "3450"),
        ("Sticky Notes & Whiteboards", "950", "820"),
    ];

    for (idx, (cat, budget, actual)) in rows.iter().enumerate() {
        let r = idx + 2;
        cells.insert(
            format!("A{r}"),
            CellData {
                raw: (*cat).into(),
                style: CellStyle::default(),
            },
        );
        cells.insert(
            format!("B{r}"),
            CellData {
                raw: (*budget).into(),
                style: currency_style.clone(),
            },
        );
        cells.insert(
            format!("C{r}"),
            CellData {
                raw: (*actual).into(),
                style: currency_style.clone(),
            },
        );
        cells.insert(
            format!("D{r}"),
            CellData {
                raw: format!("=B{r}-C{r}"),
                style: currency_style.clone(),
            },
        );
        cells.insert(
            format!("E{r}"),
            CellData {
                raw: format!("=IF(D{r}<0,\"Over Budget\",\"On Track\")"),
                style: CellStyle {
                    align: CellAlign::Center,
                    ..Default::default()
                },
            },
        );
    }

    // Totals & KPIs
    cells.insert(
        "A7".into(),
        CellData {
            raw: "Total".into(),
            style: CellStyle {
                bold: true,
                bg_color: Some("#eef2ff".into()),
                ..Default::default()
            },
        },
    );
    cells.insert(
        "B7".into(),
        CellData {
            raw: "=SUM(B2:B6)".into(),
            style: bold_currency.clone(),
        },
    );
    cells.insert(
        "C7".into(),
        CellData {
            raw: "=SUM(C2:C6)".into(),
            style: bold_currency.clone(),
        },
    );
    cells.insert(
        "D7".into(),
        CellData {
            raw: "=SUM(D2:D6)".into(),
            style: bold_currency.clone(),
        },
    );
    cells.insert(
        "E7".into(),
        CellData {
            raw: "=IF(D7>=0,\"Healthy\",\"Call Finance\")".into(),
            style: CellStyle {
                bold: true,
                align: CellAlign::Center,
                bg_color: Some("#eef2ff".into()),
                ..Default::default()
            },
        },
    );

    // Fun KPI footer
    cells.insert(
        "A9".into(),
        CellData {
            raw: "Average Spend".into(),
            style: CellStyle { bold: true, ..Default::default() },
        },
    );
    cells.insert(
        "B9".into(),
        CellData {
            raw: "=AVERAGE(C2:C6)".into(),
            style: currency_style.clone(),
        },
    );
    cells.insert(
        "A10".into(),
        CellData {
            raw: "Daily Coffee Required (8h)".into(),
            style: CellStyle { bold: true, ..Default::default() },
        },
    );
    cells.insert(
        "B10".into(),
        CellData {
            raw: "=COFFEENEEDED(8)".into(),
            style: CellStyle { align: CellAlign::Right, ..Default::default() },
        },
    );
    cells.insert(
        "A11".into(),
        CellData {
            raw: "Q4 Strategic Buzzword".into(),
            style: CellStyle { bold: true, ..Default::default() },
        },
    );
    cells.insert(
        "B11".into(),
        CellData {
            raw: "=SYNERGY()".into(),
            style: CellStyle::default(),
        },
    );

    let sheet1 = SpreadsheetSheet {
        name: "Q4 Budget".into(),
        rows: 30,
        cols: 10,
        cells,
        col_widths: BTreeMap::from([(0, 230), (1, 115), (2, 115), (3, 115), (4, 130)]),
        charts: vec![SheetChart {
            id: "chart_q4_spend".into(),
            title: "Q4 Actual Spend by Category".into(),
            kind: ChartKind::Bar,
            label_range: "A2:A6".into(),
            value_range: "C2:C6".into(),
        }],
    };

    let mut headcount_cells = BTreeMap::new();
    for (k, v) in [
        ("A1", "Team"),
        ("B1", "Headcount"),
        ("C1", "Meetings/Wk"),
        ("D1", "Focus Score"),
        ("A2", "Platform Rust"),
        ("B2", "12"),
        ("C2", "5"),
        ("D2", "=100-C2*6"),
        ("A3", "Design Systems"),
        ("B3", "6"),
        ("C3", "7"),
        ("D3", "=100-C3*6"),
        ("A4", "Product Ops"),
        ("B4", "8"),
        ("C4", "14"),
        ("D4", "=100-C4*6"),
        ("A5", "Total / Avg"),
        ("B5", "=SUM(B2:B4)"),
        ("C5", "=AVERAGE(C2:C4)"),
        ("D5", "=AVERAGE(D2:D4)"),
    ] {
        headcount_cells.insert(
            k.into(),
            CellData {
                raw: v.into(),
                style: CellStyle::default(),
            },
        );
    }

    let sheet2 = SpreadsheetSheet {
        name: "Team Focus".into(),
        rows: 20,
        cols: 8,
        cells: headcount_cells,
        col_widths: BTreeMap::from([(0, 160)]),
        charts: Vec::new(),
    };

    CellmateWorkbook {
        title: "Q4 Department Budget & Coffee KPIs".into(),
        active_sheet: 0,
        sheets: vec![sheet1, sheet2],
    }
}

fn sample_slide_deck() -> SlideDeck {
    SlideDeck {
        title: "Q4 Synergy Pitch Deck".into(),
        theme: SlideTheme::MinimalLight,
        slides: vec![
            Slide {
                id: "sl_1".into(),
                layout: SlideLayout::TitleSlide,
                title: "Q4 Operational Excellence".into(),
                subtitle: "Turning three bullet points into a 45-minute epic — Boredroom Suite".into(),
                bullets: Vec::new(),
                elements: Vec::new(),
                speaker_notes: "Pause 3 seconds for dramatic effect. Ask if everyone can see your screen.".into(),
                accent_override: None,
            },
            Slide {
                id: "sl_2".into(),
                layout: SlideLayout::TitleBullets,
                title: "Why Legacy Office Suites Hurt".into(),
                subtitle: "A deeply scientific diagnosis".into(),
                bullets: vec![
                    "14 toolbars stacked on top of a single paragraph of text".into(),
                    "Spinning cloud-sync icons during live executive demos".into(),
                    "Replying All to 1,400 coworkers with 'Thanks!'".into(),
                    "Waiting 9 seconds just to open a 2-page PDF".into(),
                ],
                elements: Vec::new(),
                speaker_notes: "Nod empathetically while everyone checks their email.".into(),
                accent_override: None,
            },
            Slide {
                id: "sl_3".into(),
                layout: SlideLayout::BigNumber,
                title: "60 FPS".into(),
                subtitle: "Native Rust compiled to WebAssembly. Zero spinners. Maximum calm.".into(),
                bullets: vec!["100% local-first privacy in your browser".into()],
                elements: Vec::new(),
                speaker_notes: "Mention Rust twice; engineers in the back will immediately approve the budget.".into(),
                accent_override: Some("#2563eb".into()),
            },
            Slide {
                id: "sl_4".into(),
                layout: SlideLayout::TwoColumn,
                title: "Q4 Priorities vs. Distractions".into(),
                subtitle: "Radical focus".into(),
                bullets: vec![
                    "Ship calm block editor in Typo".into(),
                    "Automate weekly rollups in Cellmate".into(),
                    "Cancel recurring status meetings with no agenda".into(),
                    "Protect Tuesday 2 PM from triple-bookings".into(),
                ],
                elements: Vec::new(),
                speaker_notes: "Left column is what we're shipping; right column is what we're politely declining.".into(),
                accent_override: None,
            },
            Slide {
                id: "sl_5".into(),
                layout: SlideLayout::Quote,
                title: "\"The best meeting is the one that became a two-line Napkin note.\"".into(),
                subtitle: "Questions? (Please say no, lunch just arrived.)".into(),
                bullets: Vec::new(),
                elements: Vec::new(),
                speaker_notes: "Advance quickly to Q&A and trigger confetti if anyone claps.".into(),
                accent_override: None,
            },
        ],
    }
}

fn sample_mail_workspace() -> MailWorkspace {
    MailWorkspace {
        threads: vec![
            EmailThread {
                id: "thr_1".into(),
                subject: "URGENT: Please remove me from this distribution list".into(),
                snippet: "Please also remove me from the thread asking people to stop replying all...".into(),
                folder: MailFolder::Inbox,
                labels: vec!["All-Hands".into(), "Chaos".into()],
                unread: true,
                starred: true,
                snoozed_until: None,
                attachments: Vec::new(),
                updated_at: "10:42 AM".into(),
                messages: vec![
                    EmailMessage {
                        id: "msg_1a".into(),
                        from_name: "Greg from Facilities".into(),
                        from_email: "greg@boredroom.local".into(),
                        to: vec!["everyone@boredroom.local".into()],
                        cc: Vec::new(),
                        timestamp: "10:31 AM".into(),
                        body: "Hi all,\n\nA silver hatchback in row C left its lights on. That is all.\n\nBest,\nGreg".into(),
                        is_outgoing: false,
                    },
                    EmailMessage {
                        id: "msg_1b".into(),
                        from_name: "Derek Vance".into(),
                        from_email: "derek@boredroom.local".into(),
                        to: vec!["everyone@boredroom.local".into()],
                        cc: Vec::new(),
                        timestamp: "10:36 AM".into(),
                        body: "I work remotely in Denver. Please remove me from this list immediately.".into(),
                        is_outgoing: false,
                    },
                    EmailMessage {
                        id: "msg_1c".into(),
                        from_name: "Priya Kapoor".into(),
                        from_email: "priya@boredroom.local".into(),
                        to: vec!["everyone@boredroom.local".into()],
                        cc: Vec::new(),
                        timestamp: "10:42 AM".into(),
                        body: "EVERYONE PLEASE STOP HITTING REPLY ALL.\n\n(Sent via Reply All to 1,412 recipients)".into(),
                        is_outgoing: false,
                    },
                ],
            },
            EmailThread {
                id: "thr_2".into(),
                subject: "Q4 Budget Review — Pre-read & Coffee Line Item".into(),
                snippet: "Quick question on why Oat Milk is up 23% QoQ. Let's schedule 30 mins Tuesday...".into(),
                folder: MailFolder::Inbox,
                labels: vec!["Finance".into(), "Q4".into()],
                unread: true,
                starred: false,
                snoozed_until: None,
                attachments: vec![EmailAttachment {
                    name: "Q4 Department Budget & Coffee KPIs.cell.json".into(),
                    size_label: "4.2 KB".into(),
                    file_id: Some(SAMPLE_CELLMATE_FILE_ID.into()),
                }],
                updated_at: "9:55 AM".into(),
                messages: vec![EmailMessage {
                    id: "msg_2a".into(),
                    from_name: "Morgan Chen (CFO)".into(),
                    from_email: "morgan@boredroom.local".into(),
                    to: vec!["alex@boredroom.local".into()],
                    cc: vec!["finance@boredroom.local".into()],
                    timestamp: "9:55 AM".into(),
                    body: "Hey Alex,\n\nLoved the clean Cellmate workbook! Quick question: specialty coffee spend is $980 over budget, though Engineering velocity is also up 31%.\n\nCan we schedule a 30-minute sync Tuesday at 2 PM to discuss?\n\n— Morgan".into(),
                    is_outgoing: false,
                }],
            },
            EmailThread {
                id: "thr_3".into(),
                subject: "Free bagels in Kitchen B (Update)".into(),
                snippet: "Update: All everything and sesame bagels are gone. Three cinnamon raisin remain.".into(),
                folder: MailFolder::Inbox,
                labels: vec!["Snacks".into()],
                unread: false,
                starred: false,
                snoozed_until: None,
                attachments: Vec::new(),
                updated_at: "9:12 AM".into(),
                messages: vec![EmailMessage {
                    id: "msg_3a".into(),
                    from_name: "Office Pantry Bot".into(),
                    from_email: "pantry@boredroom.local".into(),
                    to: vec!["hq@boredroom.local".into()],
                    cc: Vec::new(),
                    timestamp: "9:12 AM".into(),
                    body: "Fresh bagels arrived 4 minutes ago. Only cinnamon raisin and one suspiciously heavy plain bagel remain. Godspeed.".into(),
                    is_outgoing: false,
                }],
            },
            EmailThread {
                id: "thr_4".into(),
                subject: "Updated Employee Handbook PDF ready for Squint".into(),
                snippet: "Attached is the Q4 Handbook. Please pretend you read page 47 before Friday.".into(),
                folder: MailFolder::Inbox,
                labels: vec!["HR".into()],
                unread: false,
                starred: true,
                snoozed_until: None,
                attachments: vec![EmailAttachment {
                    name: "Boredroom_Employee_Handbook_Q4.pdf".into(),
                    size_label: "3.8 KB".into(),
                    file_id: Some(SAMPLE_PDF_FILE_ID.into()),
                }],
                updated_at: "Yesterday".into(),
                messages: vec![EmailMessage {
                    id: "msg_4a".into(),
                    from_name: "Samira Patel (People Ops)".into(),
                    from_email: "samira@boredroom.local".into(),
                    to: vec!["alex@boredroom.local".into()],
                    cc: Vec::new(),
                    timestamp: "Yesterday".into(),
                    body: "Hi Alex,\n\nWe published the refreshed Q4 Employee Handbook PDF. Open it in Squint to review the new 'Meeting Under 15 Minutes = Email' policy!\n\nThanks,\nSamira".into(),
                    is_outgoing: false,
                }],
            },
            EmailThread {
                id: "thr_5".into(),
                subject: "Re: Q4 Master Plan Draft".into(),
                snippet: "Sent you the latest version — named Final_v3_ACTUALLY_FINAL for clarity.".into(),
                folder: MailFolder::Sent,
                labels: vec!["Q4".into()],
                unread: false,
                starred: false,
                snoozed_until: None,
                attachments: vec![EmailAttachment {
                    name: "Q4 Master Plan (Final_v3_ACTUALLY_FINAL).typo.json".into(),
                    size_label: "2.9 KB".into(),
                    file_id: Some(SAMPLE_TYPO_FILE_ID.into()),
                }],
                updated_at: "Yesterday".into(),
                messages: vec![EmailMessage {
                    id: "msg_5a".into(),
                    from_name: "Alex Mercer".into(),
                    from_email: "alex@boredroom.local".into(),
                    to: vec!["leadership@boredroom.local".into()],
                    cc: Vec::new(),
                    timestamp: "Yesterday".into(),
                    body: "Team,\n\nAttached is the latest Q4 plan written in Typo. Please leave inline comments instead of emailing back a renamed copy.\n\nBest,\nAlex".into(),
                    is_outgoing: true,
                }],
            },
        ],
        rules: vec![
            MailRuleConfig {
                id: "rule_1".into(),
                name: "Auto-tag URGENT threads".into(),
                enabled: true,
                match_field: "subject".into(),
                match_contains: "URGENT".into(),
                action_kind: "label".into(),
                action_value: "Triage".into(),
            },
            MailRuleConfig {
                id: "rule_2".into(),
                name: "Star snack alerts".into(),
                enabled: true,
                match_field: "subject".into(),
                match_contains: "bagels".into(),
                action_kind: "star".into(),
                action_value: "true".into(),
            },
        ],
    }
}

fn sample_calendar_workspace() -> CalendarWorkspace {
    // Use current week anchored around 2026-12-01 (Tuesday) .. 2026-12-05 (Saturday)
    let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
    // Compute Monday of current week so events always show right in the active week view!
    let now_date = chrono::Utc::now().date_naive();
    let weekday_from_mon = chrono::Datelike::weekday(&now_date).num_days_from_monday() as i64;
    let monday = now_date - chrono::Duration::days(weekday_from_mon);
    let day = |offset: i64| (monday + chrono::Duration::days(offset)).format("%Y-%m-%d").to_string();

    let mon = day(0);
    let tue = day(1);
    let wed = day(2);
    let thu = day(3);
    let fri = day(4);

    CalendarWorkspace {
        selected_date: today,
        events: vec![
            CalendarEvent {
                id: "evt_mon_1".into(),
                title: "Deep Focus: Rust Architecture".into(),
                date: mon.clone(),
                start_hour: 9,
                start_min: 30,
                duration_mins: 90,
                location: "Noise-Canceling Headphones".into(),
                attendees: vec!["alex@boredroom.local".into()],
                notes: "Do not accept meetings during this sacred block.".into(),
                category: EventCategory::Focus,
                color: EventCategory::Focus.color().into(),
                recurring: Some("Weekly".into()),
            },
            CalendarEvent {
                id: "evt_mon_2".into(),
                title: "Weekly Standup (Sitting Down)".into(),
                date: mon,
                start_hour: 11,
                start_min: 30,
                duration_mins: 30,
                location: "Room 4B / Meet".into(),
                attendees: vec!["priya@boredroom.local".into(), "jordan@boredroom.local".into()],
                notes: "Keep it under 12 minutes so we beat last week's record.".into(),
                category: EventCategory::Meeting,
                color: EventCategory::Meeting.color().into(),
                recurring: Some("Weekly".into()),
            },
            // The legendary Tuesday 2:00 PM triple-booking!
            CalendarEvent {
                id: "evt_tue_1".into(),
                title: "Sync About the Sync".into(),
                date: tue.clone(),
                start_hour: 14,
                start_min: 0,
                duration_mins: 60,
                location: "Boardroom A".into(),
                attendees: vec!["morgan@boredroom.local".into(), "alex@boredroom.local".into()],
                notes: "Pre-aligning on what we will align on Thursday.".into(),
                category: EventCategory::Meeting,
                color: EventCategory::Meeting.color().into(),
                recurring: None,
            },
            CalendarEvent {
                id: "evt_tue_2".into(),
                title: "Q4 Coffee Budget Deep Dive".into(),
                date: tue.clone(),
                start_hour: 14,
                start_min: 0,
                duration_mins: 45,
                location: "Finance War Room".into(),
                attendees: vec!["morgan@boredroom.local".into(), "priya@boredroom.local".into()],
                notes: "Defend the oat milk forecast with Cellmate charts.".into(),
                category: EventCategory::Deadline,
                color: EventCategory::Deadline.color().into(),
                recurring: None,
            },
            CalendarEvent {
                id: "evt_tue_3".into(),
                title: "Mandatory Morale Workshop".into(),
                date: tue,
                start_hour: 14,
                start_min: 15,
                duration_mins: 45,
                location: "Atrium Lounge".into(),
                attendees: vec!["samira@boredroom.local".into(), "everyone@boredroom.local".into()],
                notes: "Attendance is strongly encouraged (i.e., required).".into(),
                category: EventCategory::MandatoryFun,
                color: EventCategory::MandatoryFun.color().into(),
                recurring: None,
            },
            CalendarEvent {
                id: "evt_wed_1".into(),
                title: "Design Critique: Calm UI".into(),
                date: wed.clone(),
                start_hour: 10,
                start_min: 0,
                duration_mins: 60,
                location: "Studio 2".into(),
                attendees: vec!["jordan@boredroom.local".into()],
                notes: "Review border radii and dark mode contrast.".into(),
                category: EventCategory::Meeting,
                color: EventCategory::Meeting.color().into(),
                recurring: None,
            },
            CalendarEvent {
                id: "evt_wed_2".into(),
                title: "Lunch: Actually Leave Your Desk".into(),
                date: wed,
                start_hour: 12,
                start_min: 30,
                duration_mins: 60,
                location: "Ramen Spot Downstairs".into(),
                attendees: vec!["priya@boredroom.local".into()],
                notes: "No laptops allowed.".into(),
                category: EventCategory::Social,
                color: EventCategory::Social.color().into(),
                recurring: None,
            },
            CalendarEvent {
                id: "evt_thu_1".into(),
                title: "Executive Pitch Rehearsal".into(),
                date: thu,
                start_hour: 15,
                start_min: 0,
                duration_mins: 45,
                location: "Slideways Presenter Mode".into(),
                attendees: vec!["alex@boredroom.local".into(), "morgan@boredroom.local".into()],
                notes: "Trim Slideways deck down to 5 razor-sharp slides.".into(),
                category: EventCategory::Meeting,
                color: EventCategory::Meeting.color().into(),
                recurring: None,
            },
            CalendarEvent {
                id: "evt_fri_1".into(),
                title: "Friday Demo & Confetti Hour".into(),
                date: fri,
                start_hour: 16,
                start_min: 0,
                duration_mins: 45,
                location: "All-Hands Stage".into(),
                attendees: vec!["everyone@boredroom.local".into()],
                notes: "Show off Boredroom running at 60 FPS in WebAssembly!".into(),
                category: EventCategory::Social,
                color: EventCategory::Social.color().into(),
                recurring: Some("Weekly".into()),
            },
        ],
    }
}

fn sample_napkin_workspace(ts: &str) -> NapkinWorkspace {
    NapkinWorkspace {
        notebooks: vec![
            "Quick Ideas".into(),
            "Meetings".into(),
            "Personal".into(),
            "Engineering".into(),
        ],
        notes: vec![
            NapkinNote {
                id: "note_1".into(),
                title: "Startup Idea: Uber for Calendar Excuses".into(),
                body: "Press one button and a believable, polite calendar conflict appears 3 minutes before any 4 PM Friday meeting.\n\nMonetization: Freemium, $9/mo for 'Executive-grade plumbing emergency' tier.".into(),
                notebook: "Quick Ideas".into(),
                tags: vec!["genius".into(), "lunch".into()],
                pinned: true,
                color_tint: Some("#fef9c3".into()),
                checklist: vec![
                    NoteCheckItem { id: "nc_1".into(), text: "Check if domain is taken".into(), done: true },
                    NoteCheckItem { id: "nc_2".into(), text: "Pitch in Slideways".into(), done: false },
                ],
                updated_at: ts.into(),
            },
            NapkinNote {
                id: "note_2".into(),
                title: "1:1 Notes with Morgan".into(),
                body: "Topics to cover:\n- Cellmate formula engine shipped ahead of schedule\n- Need approval for better espresso beans (ROI backed by Q4 Budget sheet)\n- Ask about Q1 headcount for WASM team".into(),
                notebook: "Meetings".into(),
                tags: vec!["1on1".into(), "q4".into()],
                pinned: true,
                color_tint: Some("#dbeafe".into()),
                checklist: vec![
                    NoteCheckItem { id: "nc_3".into(), text: "Share Q4 Master Plan link".into(), done: true },
                    NoteCheckItem { id: "nc_4".into(), text: "Export budget sheet as PDF".into(), done: false },
                ],
                updated_at: ts.into(),
            },
            NapkinNote {
                id: "note_3".into(),
                title: "Boredroom Shortcuts to Memorize".into(),
                body: "Ctrl+K -> Command Palette\nCtrl+Shift+L -> Light / Dark mode\nCtrl+Shift+B -> Boss is coming! Panic ledger\nAlt+1..9 -> Instant app switching\n? -> Full shortcut sheet".into(),
                notebook: "Engineering".into(),
                tags: vec!["productivity".into(), "tips".into()],
                pinned: false,
                color_tint: Some("#dcfce7".into()),
                checklist: Vec::new(),
                updated_at: ts.into(),
            },
            NapkinNote {
                id: "note_4".into(),
                title: "Office Lunch Spot Tier List".into(),
                body: "S-Tier: Tonkotsu Ramen downstairs, Wood-fired Focaccia\nA-Tier: Tacos on 4th, Mediterranean bowls\nC-Tier: Sad airport-priced lobby salad".into(),
                notebook: "Personal".into(),
                tags: vec!["food".into()],
                pinned: false,
                color_tint: Some("#fce7f3".into()),
                checklist: Vec::new(),
                updated_at: ts.into(),
            },
        ],
    }
}

fn sample_forms_workspace(ts: &str) -> FormWorkspace {
    FormWorkspace {
        forms: vec![
            RedTapeForm {
                id: "form_snacks".into(),
                title: "Mandatory Q4 Office Snack & Vibe Audit".into(),
                description: "Please complete this 60-second questionnaire so Facilities can stop ordering exclusively unflavored rice cakes.".into(),
                accent_color: "#ec4899".into(),
                published: true,
                updated_at: ts.into(),
                questions: vec![
                    FormQuestion {
                        id: "q_1".into(),
                        prompt: "Which kitchen upgrade would most improve morale?".into(),
                        kind: QuestionKind::SingleChoice,
                        required: true,
                        options: vec![
                            "Proper Espresso Machine".into(),
                            "Sparkling Water on Tap".into(),
                            "Warm Pretzel Warmer".into(),
                            "Replacing Cinnamon Raisin Bagels".into(),
                        ],
                        helper_text: "Choose wisely; Q4 budget is watching.".into(),
                    },
                    FormQuestion {
                        id: "q_2".into(),
                        prompt: "Rate the current meeting-to-work ratio (1 = Help, 5 = Zen)".into(),
                        kind: QuestionKind::Rating,
                        required: true,
                        options: vec!["1".into(), "2".into(), "3".into(), "4".into(), "5".into()],
                        helper_text: "Responses are anonymous unless you write your name below.".into(),
                    },
                    FormQuestion {
                        id: "q_3".into(),
                        prompt: "Should meetings without an agenda auto-cancel after 5 minutes?".into(),
                        kind: QuestionKind::YesNo,
                        required: true,
                        options: vec!["Yes".into(), "No".into()],
                        helper_text: "".into(),
                    },
                    FormQuestion {
                        id: "q_4".into(),
                        prompt: "Any bold snack requests for Q1?".into(),
                        kind: QuestionKind::ShortText,
                        required: false,
                        options: Vec::new(),
                        helper_text: "No durian. Facilities was very clear last time.".into(),
                    },
                ],
                submissions: vec![
                    FormSubmission {
                        id: "sub_1".into(),
                        submitted_at: "2026-12-01T14:12:00Z".into(),
                        respondent: "Priya K.".into(),
                        answers: BTreeMap::from([
                            ("q_1".into(), vec!["Proper Espresso Machine".into()]),
                            ("q_2".into(), vec!["4".into()]),
                            ("q_3".into(), vec!["Yes".into()]),
                            ("q_4".into(), vec!["Dark chocolate almonds".into()]),
                        ]),
                    },
                    FormSubmission {
                        id: "sub_2".into(),
                        submitted_at: "2026-12-02T09:44:00Z".into(),
                        respondent: "Jordan R.".into(),
                        answers: BTreeMap::from([
                            ("q_1".into(), vec!["Proper Espresso Machine".into()]),
                            ("q_2".into(), vec!["3".into()]),
                            ("q_3".into(), vec!["Yes".into()]),
                            ("q_4".into(), vec!["Matcha kit-kats".into()]),
                        ]),
                    },
                    FormSubmission {
                        id: "sub_3".into(),
                        submitted_at: "2026-12-02T16:05:00Z".into(),
                        respondent: "Morgan C.".into(),
                        answers: BTreeMap::from([
                            ("q_1".into(), vec!["Sparkling Water on Tap".into()]),
                            ("q_2".into(), vec!["5".into()]),
                            ("q_3".into(), vec!["Yes".into()]),
                            ("q_4".into(), vec!["Pistachios (pre-shelled for velocity)".into()]),
                        ]),
                    },
                    FormSubmission {
                        id: "sub_4".into(),
                        submitted_at: "2026-12-03T11:18:00Z".into(),
                        respondent: "Samira P.".into(),
                        answers: BTreeMap::from([
                            ("q_1".into(), vec!["Warm Pretzel Warmer".into()]),
                            ("q_2".into(), vec!["4".into()]),
                            ("q_3".into(), vec!["Yes".into()]),
                            ("q_4".into(), vec!["Chili mango slices".into()]),
                        ]),
                    },
                ],
            },
            RedTapeForm {
                id: "form_meeting_cert".into(),
                title: "Meeting Necessity Certification".into(),
                description: "Required before booking more than 4 people for over 30 minutes.".into(),
                accent_color: "#2563eb".into(),
                published: false,
                updated_at: ts.into(),
                questions: vec![
                    FormQuestion {
                        id: "mq_1".into(),
                        prompt: "Could this have been a Napkin note or ReplyAll email?".into(),
                        kind: QuestionKind::YesNo,
                        required: true,
                        options: vec!["Yes".into(), "No".into()],
                        helper_text: "Be honest with yourself.".into(),
                    },
                    FormQuestion {
                        id: "mq_2".into(),
                        prompt: "What concrete decision will be made by the end?".into(),
                        kind: QuestionKind::LongText,
                        required: true,
                        options: Vec::new(),
                        helper_text: "'Alignment' is not a concrete decision.".into(),
                    },
                ],
                submissions: Vec::new(),
            },
        ],
    }
}

/// Generate a genuine, spec-compliant 2-page PDF 1.4 starter file in pure Rust
/// so Squint & Hoard work out-of-the-box even before `boredroom-pdf` upgrades it.
pub fn generate_minimal_starter_pdf() -> Vec<u8> {
    let page1_stream = "\
BT\n\
/F2 22 Tf\n\
54 730 Td\n\
(Boredroom Employee Handbook - Q4 Edition) Tj\n\
/F1 11 Tf\n\
0 -26 Td\n\
(Look wildly productive at 60 frames per second.) Tj\n\
0 -32 Td\n\
/F2 14 Tf\n\
(Section 1: The Golden Rules of Calm Work) Tj\n\
/F1 11 Tf\n\
0 -22 Td\n\
(1. Any meeting under 15 minutes legally qualifies as an email.) Tj\n\
0 -18 Td\n\
(2. Never name a file Final_v3_REAL_FINAL when Hoard has version history.) Tj\n\
0 -18 Td\n\
(3. Triple-booking Tuesday at 2 PM is considered an extreme sport.) Tj\n\
0 -18 Td\n\
(4. Press Ctrl+Shift+B if someone leans over your shoulder unannounced.) Tj\n\
0 -34 Td\n\
/F2 14 Tf\n\
(Section 2: Approved Office Suite Roster) Tj\n\
/F1 11 Tf\n\
0 -20 Td\n\
(- Typo: Draft first, apologize later.) Tj\n\
0 -16 Td\n\
(- Cellmate: You are doing time with these cells anyway.) Tj\n\
0 -16 Td\n\
(- Slideways: Turn three bullet points into a 45-minute epic.) Tj\n\
0 -16 Td\n\
(- Squint: Pinch, zoom, and pretend you read page 47.) Tj\n\
ET\n";

    let page2_stream = "\
BT\n\
/F2 18 Tf\n\
54 730 Td\n\
(Page 2: Quarterly Synergy & Coffee Policy) Tj\n\
/F1 11 Tf\n\
0 -28 Td\n\
(Engineering velocity correlates 0.94 with specialty espresso availability.) Tj\n\
0 -20 Td\n\
(Finance has tentatively approved oat milk under Cloud Infrastructure.) Tj\n\
0 -28 Td\n\
/F2 13 Tf\n\
(Appendix: Emergency Shortcuts) Tj\n\
/F1 11 Tf\n\
0 -20 Td\n\
(Ctrl+K : Command Palette | ? : Shortcuts | Alt+1..9 : Switch Apps) Tj\n\
0 -18 Td\n\
(Thank you for pretending to read to the end of this handbook.) Tj\n\
ET\n";

    build_two_page_pdf(page1_stream, page2_stream)
}

fn build_two_page_pdf(stream1: &str, stream2: &str) -> Vec<u8> {
    let mut pdf = Vec::new();
    pdf.extend_from_slice(b"%PDF-1.4\n");

    let objects: Vec<String> = vec![
        "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n".into(),
        "2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n".into(),
        "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 7 0 R >>\nendobj\n".into(),
        "4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 8 0 R >>\nendobj\n".into(),
        "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n".into(),
        "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n".into(),
        format!("7 0 obj\n<< /Length {} >>\nstream\n{}endstream\nendobj\n", stream1.len(), stream1),
        format!("8 0 obj\n<< /Length {} >>\nstream\n{}endstream\nendobj\n", stream2.len(), stream2),
    ];

    let mut offsets = vec![0usize];
    for obj in &objects {
        offsets.push(pdf.len());
        pdf.extend_from_slice(obj.as_bytes());
    }

    let xref_offset = pdf.len();
    pdf.extend_from_slice(format!("xref\n0 {}\n", objects.len() + 1).as_bytes());
    pdf.extend_from_slice(b"0000000000 65535 f \n");
    for off in offsets.iter().skip(1) {
        pdf.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    pdf.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
            objects.len() + 1,
            xref_offset
        )
        .as_bytes(),
    );
    pdf
}

/// Helper for converting base64 PDF content back to raw bytes.
pub fn decode_base64_bytes(b64: &str) -> Result<Vec<u8>, boredroom_core::BoredError> {
    base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| boredroom_core::BoredError::parse_failed(format!("Invalid base64 payload: {e}")))
}
