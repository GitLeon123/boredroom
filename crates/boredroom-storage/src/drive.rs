use base64::Engine;
use boredroom_core::{
    new_id, now_iso, AppId, BoredError, FileRecord, FileVersionSnapshot,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

use crate::seed;
use crate::zip::{read_zip, write_zip, ZipEntry};

pub const DRIVE_SCHEMA_VERSION: u32 = 1;
const MAX_VERSIONS_PER_FILE: usize = 25;

/// In-memory & persisted virtual file system powering Hoard and all Boredroom apps.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct VirtualDrive {
    pub schema_version: u32,
    pub folders: Vec<String>,
    pub files: Vec<FileRecord>,
}

impl Default for VirtualDrive {
    fn default() -> Self {
        Self::new()
    }
}

impl VirtualDrive {
    pub fn new() -> Self {
        Self::blank()
    }

    /// Build a clean, 100% blank workspace with default folders and zero pre-loaded files.
    pub fn blank() -> Self {
        Self {
            schema_version: DRIVE_SCHEMA_VERSION,
            folders: vec![
                "/".into(),
                "/Documents".into(),
                "/Forms".into(),
                "/Notes".into(),
                "/PDFs".into(),
                "/Presentations".into(),
                "/Spreadsheets".into(),
                "/Uploads".into(),
            ],
            files: Vec::new(),
        }
    }

    /// Default initial workspace on first boot: completely clean and blank.
    pub fn default_initial() -> Self {
        Self::blank()
    }

    /// Build a pre-seeded demo workspace filled with starter files for all 9 apps (opt-in & tests).
    pub fn seeded() -> Self {
        seed::build_seeded_drive()
    }

    /// Merge optional sample/demo files into the current workspace without deleting user files.
    pub fn load_demo_data(&mut self) {
        let demo = seed::build_seeded_drive();
        for folder in demo.folders {
            self.create_folder(&folder);
        }
        for file in demo.files {
            if self.get_file(&file.id).is_none() {
                self.upsert_file(file);
            }
        }
    }

    /// Insert the optional sample file(s) for a specific app and return its primary `FileRecord`.
    pub fn create_sample_for_app(&mut self, app: AppId) -> FileRecord {
        let demo = seed::build_seeded_drive();
        let primary_id = match app {
            AppId::Typo => Some(seed::SAMPLE_TYPO_FILE_ID),
            AppId::Cellmate => Some(seed::SAMPLE_CELLMATE_FILE_ID),
            AppId::Slideways => Some(seed::SAMPLE_SLIDEWAYS_FILE_ID),
            AppId::ReplyAll => Some(seed::SAMPLE_MAIL_FILE_ID),
            AppId::Overbook => Some(seed::SAMPLE_CALENDAR_FILE_ID),
            AppId::Napkin => Some(seed::SAMPLE_NAPKIN_FILE_ID),
            AppId::RedTape => Some(seed::SAMPLE_FORMS_FILE_ID),
            AppId::Squint => Some(seed::SAMPLE_PDF_FILE_ID),
            AppId::Hoard => None,
        };

        if app == AppId::Hoard {
            self.load_demo_data();
            return self
                .get_file(seed::SAMPLE_TYPO_FILE_ID)
                .cloned()
                .unwrap_or_else(|| self.files.first().cloned().unwrap_or_default());
        }

        // For Squint, also include its annotations store alongside the sample PDF.
        if app == AppId::Squint {
            for f in demo.files.iter().filter(|f| f.app == AppId::Squint) {
                self.upsert_file(f.clone());
            }
        }

        if let Some(pid) = primary_id {
            if let Some(sample) = demo.get_file(pid).cloned() {
                self.upsert_file(sample.clone());
                return sample;
            }
        }

        // Fallback: first demo file matching the app.
        if let Some(sample) = demo.files.into_iter().find(|f| f.app == app) {
            self.upsert_file(sample.clone());
            return sample;
        }

        self.create_file(app.blank_file_title(), app.default_folder(), app, "{}".into(), false)
    }

    /// Reset this drive to a completely blank workspace.
    pub fn clear_to_blank(&mut self) {
        *self = Self::blank();
    }

    /// Return recent non-trashed user-visible files sorted by `updated_at` descending.
    pub fn recent_user_files(&self, limit: usize) -> Vec<&FileRecord> {
        let mut items: Vec<&FileRecord> = self
            .files
            .iter()
            .filter(|f| {
                !f.trashed
                    && f.id != seed::SAMPLE_SQUINT_FILE_ID
                    && !f.name.to_ascii_lowercase().ends_with(".squint.json")
            })
            .collect();
        items.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        items.truncate(limit);
        items
    }

    /// Compute a clean unique file name in a folder (e.g. "Untitled document", "Untitled document 2").
    pub fn unique_name_in_folder(&self, base_title: &str, folder: &str) -> String {
        let norm = Self::normalize_folder(folder);
        let base = base_title.trim();
        let base = if base.is_empty() { "Untitled" } else { base };
        let exists = |candidate: &str| {
            self.files.iter().any(|f| {
                !f.trashed
                    && f.folder_path == norm
                    && f.display_name().eq_ignore_ascii_case(candidate)
            })
        };
        if !exists(base) {
            return base.to_string();
        }
        let mut idx = 2usize;
        loop {
            let candidate = format!("{base} {idx}");
            if !exists(&candidate) {
                return candidate;
            }
            idx += 1;
        }
    }

    pub fn normalize_folder(path: &str) -> String {
        let trimmed = path.trim();
        if trimmed.is_empty() || trimmed == "/" {
            return "/".into();
        }
        let cleaned = trimmed.trim_matches('/');
        format!("/{cleaned}")
    }

    pub fn create_folder(&mut self, path: &str) -> String {
        let norm = Self::normalize_folder(path);
        if !self.folders.iter().any(|f| f == &norm) {
            self.folders.push(norm.clone());
            self.folders.sort();
        }
        norm
    }

    pub fn list_files(&self, include_trashed: bool) -> Vec<&FileRecord> {
        self.files
            .iter()
            .filter(|f| include_trashed || !f.trashed)
            .collect()
    }

    pub fn files_in_folder(&self, folder: &str) -> Vec<&FileRecord> {
        let norm = Self::normalize_folder(folder);
        self.files
            .iter()
            .filter(|f| !f.trashed && (norm == "/" || f.folder_path == norm))
            .collect()
    }

    pub fn files_for_app(&self, app: AppId) -> Vec<&FileRecord> {
        self.files
            .iter()
            .filter(|f| !f.trashed && f.app == app)
            .collect()
    }

    pub fn starred_files(&self) -> Vec<&FileRecord> {
        self.files
            .iter()
            .filter(|f| !f.trashed && f.starred)
            .collect()
    }

    pub fn trashed_files(&self) -> Vec<&FileRecord> {
        self.files.iter().filter(|f| f.trashed).collect()
    }

    pub fn get_file(&self, id: &str) -> Option<&FileRecord> {
        self.files.iter().find(|f| f.id == id)
    }

    pub fn get_file_mut(&mut self, id: &str) -> Option<&mut FileRecord> {
        self.files.iter_mut().find(|f| f.id == id)
    }

    pub fn search(&self, query: &str) -> Vec<&FileRecord> {
        let q = query.trim().to_ascii_lowercase();
        if q.is_empty() {
            return self.list_files(false);
        }
        self.files
            .iter()
            .filter(|f| {
                if f.trashed {
                    return false;
                }
                if f.name.to_ascii_lowercase().contains(&q)
                    || f.folder_path.to_ascii_lowercase().contains(&q)
                    || f.app.name().to_ascii_lowercase().contains(&q)
                    || f.tags.iter().any(|t| t.to_ascii_lowercase().contains(&q))
                {
                    return true;
                }
                !f.is_base64 && f.content.to_ascii_lowercase().contains(&q)
            })
            .collect()
    }

    pub fn upsert_file(&mut self, mut file: FileRecord) {
        file.folder_path = Self::normalize_folder(&file.folder_path);
        self.create_folder(&file.folder_path);
        if file.size_bytes == 0 {
            file.size_bytes = compute_size_bytes(&file.content, file.is_base64);
        }
        if let Some(existing) = self.files.iter_mut().find(|f| f.id == file.id) {
            *existing = file;
        } else {
            self.files.push(file);
        }
    }

    pub fn create_file(
        &mut self,
        name: impl Into<String>,
        folder_path: impl Into<String>,
        app: AppId,
        content: String,
        is_base64: bool,
    ) -> FileRecord {
        let ts = now_iso();
        let folder = Self::normalize_folder(&folder_path.into());
        self.create_folder(&folder);
        let size_bytes = compute_size_bytes(&content, is_base64);
        let rec = FileRecord {
            id: new_id(app.id()),
            name: name.into(),
            folder_path: folder,
            app,
            mime_type: app.mime_type().to_string(),
            content,
            is_base64,
            size_bytes,
            starred: false,
            trashed: false,
            tags: vec![app.name().to_lowercase()],
            created_at: ts.clone(),
            updated_at: ts,
            versions: Vec::new(),
        };
        self.files.push(rec.clone());
        rec
    }

    /// Update file content and optionally store the previous content as a version snapshot.
    pub fn save_content(
        &mut self,
        id: &str,
        new_content: String,
        snapshot_label: Option<&str>,
    ) -> Result<(), BoredError> {
        let file = self
            .get_file_mut(id)
            .ok_or_else(|| BoredError::not_found(id))?;
        let ts = now_iso();
        if let Some(label) = snapshot_label {
            if file.content != new_content {
                file.versions.push(FileVersionSnapshot {
                    id: new_id("ver"),
                    label: label.to_string(),
                    timestamp: file.updated_at.clone(),
                    content: file.content.clone(),
                    is_base64: file.is_base64,
                    size_bytes: file.size_bytes,
                });
                if file.versions.len() > MAX_VERSIONS_PER_FILE {
                    let drop_n = file.versions.len() - MAX_VERSIONS_PER_FILE;
                    file.versions.drain(0..drop_n);
                }
            }
        }
        file.size_bytes = compute_size_bytes(&new_content, file.is_base64);
        file.content = new_content;
        file.updated_at = ts;
        Ok(())
    }

    /// Create an explicit named snapshot of the current file state.
    pub fn create_snapshot(&mut self, id: &str, label: impl Into<String>) -> Result<FileVersionSnapshot, BoredError> {
        let file = self
            .get_file_mut(id)
            .ok_or_else(|| BoredError::not_found(id))?;
        let snap = FileVersionSnapshot {
            id: new_id("ver"),
            label: label.into(),
            timestamp: now_iso(),
            content: file.content.clone(),
            is_base64: file.is_base64,
            size_bytes: file.size_bytes,
        };
        file.versions.push(snap.clone());
        if file.versions.len() > MAX_VERSIONS_PER_FILE {
            let drop_n = file.versions.len() - MAX_VERSIONS_PER_FILE;
            file.versions.drain(0..drop_n);
        }
        Ok(snap)
    }

    /// Restore an earlier snapshot while backing up current state first.
    pub fn restore_version(&mut self, file_id: &str, version_id: &str) -> Result<(), BoredError> {
        let file = self
            .get_file_mut(file_id)
            .ok_or_else(|| BoredError::not_found(file_id))?;
        let target = file
            .versions
            .iter()
            .find(|v| v.id == version_id)
            .cloned()
            .ok_or_else(|| BoredError::not_found(version_id))?;

        file.versions.push(FileVersionSnapshot {
            id: new_id("ver"),
            label: "Auto-backup before restore".into(),
            timestamp: now_iso(),
            content: file.content.clone(),
            is_base64: file.is_base64,
            size_bytes: file.size_bytes,
        });
        file.content = target.content;
        file.is_base64 = target.is_base64;
        file.size_bytes = target.size_bytes;
        file.updated_at = now_iso();
        Ok(())
    }

    pub fn rename_file(&mut self, id: &str, new_name: &str) -> Result<(), BoredError> {
        let trimmed = new_name.trim();
        if trimmed.is_empty() {
            return Err(BoredError::invalid_input("File name cannot be empty."));
        }
        let file = self
            .get_file_mut(id)
            .ok_or_else(|| BoredError::not_found(id))?;
        file.name = trimmed.to_string();
        file.updated_at = now_iso();
        Ok(())
    }

    pub fn move_file(&mut self, id: &str, new_folder: &str) -> Result<(), BoredError> {
        let norm = Self::normalize_folder(new_folder);
        self.create_folder(&norm);
        let file = self
            .get_file_mut(id)
            .ok_or_else(|| BoredError::not_found(id))?;
        file.folder_path = norm;
        file.updated_at = now_iso();
        Ok(())
    }

    pub fn toggle_star(&mut self, id: &str) -> Result<bool, BoredError> {
        let file = self
            .get_file_mut(id)
            .ok_or_else(|| BoredError::not_found(id))?;
        file.starred = !file.starred;
        Ok(file.starred)
    }

    pub fn set_trashed(&mut self, id: &str, trashed: bool) -> Result<(), BoredError> {
        let file = self
            .get_file_mut(id)
            .ok_or_else(|| BoredError::not_found(id))?;
        file.trashed = trashed;
        file.updated_at = now_iso();
        Ok(())
    }

    pub fn delete_permanently(&mut self, id: &str) -> Result<(), BoredError> {
        let before = self.files.len();
        self.files.retain(|f| f.id != id);
        if self.files.len() == before {
            return Err(BoredError::not_found(id));
        }
        Ok(())
    }

    pub fn empty_trash(&mut self) -> usize {
        let before = self.files.len();
        self.files.retain(|f| !f.trashed);
        before - self.files.len()
    }

    pub fn total_bytes(&self) -> usize {
        self.files.iter().map(|f| f.size_bytes).sum()
    }

    /// Helper to deserialize any JSON file in the drive.
    pub fn load_json_file<T: for<'de> Deserialize<'de>>(&self, id: &str) -> Option<T> {
        let f = self.get_file(id)?;
        if f.is_base64 {
            return None;
        }
        serde_json::from_str(&f.content).ok()
    }

    /// Helper to serialize and save any JSON file in the drive.
    pub fn save_json_file<T: Serialize>(
        &mut self,
        id: &str,
        value: &T,
        snapshot_label: Option<&str>,
    ) -> Result<(), BoredError> {
        let json = serde_json::to_string_pretty(value)
            .map_err(|e| BoredError::parse_failed(e.to_string()))?;
        self.save_content(id, json, snapshot_label)
    }

    /// Upgrade or insert the sample PDF handbook (e.g. from `boredroom-pdf`).
    pub fn ensure_sample_pdf(&mut self, pdf_bytes: &[u8]) {
        let b64 = base64::engine::general_purpose::STANDARD.encode(pdf_bytes);
        if let Some(f) = self.get_file_mut(seed::SAMPLE_PDF_FILE_ID) {
            f.content = b64;
            f.is_base64 = true;
            f.size_bytes = pdf_bytes.len();
            f.updated_at = now_iso();
        } else {
            let ts = now_iso();
            self.upsert_file(FileRecord {
                id: seed::SAMPLE_PDF_FILE_ID.into(),
                name: "Boredroom_Employee_Handbook_Q4.pdf".into(),
                folder_path: "/Reports".into(),
                app: AppId::Squint,
                mime_type: "application/pdf".into(),
                content: b64,
                is_base64: true,
                size_bytes: pdf_bytes.len(),
                starred: true,
                trashed: false,
                tags: vec!["handbook".into(), "pdf".into(), "q4".into()],
                created_at: ts.clone(),
                updated_at: ts,
                versions: Vec::new(),
            });
        }
    }

    /// Export the full workspace (manifest + every file) as a standard portable ZIP archive.
    pub fn export_zip(&self) -> Result<Vec<u8>, BoredError> {
        let mut entries = Vec::new();
        let manifest_json = serde_json::to_vec_pretty(self)
            .map_err(|e| BoredError::storage_failed(format!("Manifest serialization failed: {e}")))?;
        entries.push(ZipEntry::new("boredroom_manifest.json", manifest_json));

        let mut used_paths = BTreeSet::new();
        used_paths.insert("boredroom_manifest.json".to_string());

        for f in &self.files {
            if f.trashed {
                continue;
            }
            let folder = f.folder_path.trim_start_matches('/');
            let mut rel = if folder.is_empty() {
                format!("files/{}", f.name)
            } else {
                format!("files/{folder}/{}", f.name)
            };
            if used_paths.contains(&rel) {
                rel = format!("files/{}_{}", f.id, f.name);
            }
            used_paths.insert(rel.clone());

            let bytes = if f.is_base64 {
                base64::engine::general_purpose::STANDARD
                    .decode(&f.content)
                    .unwrap_or_else(|_| f.content.as_bytes().to_vec())
            } else {
                f.content.as_bytes().to_vec()
            };
            entries.push(ZipEntry::new(rel, bytes));
        }

        write_zip(&entries)
    }

    /// Restore a full Boredroom workspace from a ZIP backup, or import raw ZIP entries into `/Imported`.
    pub fn import_zip(zip_bytes: &[u8]) -> Result<VirtualDrive, BoredError> {
        let entries = read_zip(zip_bytes)?;
        if let Some(manifest) = entries.iter().find(|e| e.path == "boredroom_manifest.json") {
            let drive: VirtualDrive = serde_json::from_slice(&manifest.data)
                .map_err(|e| BoredError::import_failed(format!("Invalid manifest JSON: {e}")))?;
            return Ok(drive);
        }

        let mut drive = VirtualDrive::new();
        drive.create_folder("/Imported");
        for entry in entries {
            let file_name = entry
                .path
                .rsplit('/')
                .next()
                .unwrap_or(&entry.path)
                .to_string();
            let lower = file_name.to_ascii_lowercase();
            let (app, is_b64) = if lower.ends_with(".pdf") {
                (AppId::Squint, true)
            } else if lower.ends_with(".typo.json") || lower.ends_with(".md") || lower.ends_with(".txt") {
                (AppId::Typo, false)
            } else if lower.ends_with(".cell.json") || lower.ends_with(".csv") {
                (AppId::Cellmate, false)
            } else if lower.ends_with(".deck.json") {
                (AppId::Slideways, false)
            } else {
                (AppId::Hoard, std::str::from_utf8(&entry.data).is_err())
            };

            let content = if is_b64 {
                base64::engine::general_purpose::STANDARD.encode(&entry.data)
            } else {
                String::from_utf8_lossy(&entry.data).to_string()
            };
            drive.create_file(file_name, "/Imported", app, content, is_b64);
        }
        Ok(drive)
    }
}

pub fn compute_size_bytes(content: &str, is_base64: bool) -> usize {
    if is_base64 {
        (content.len() * 3) / 4
    } else {
        content.len()
    }
}

pub fn format_bytes(bytes: usize) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{:.2} MB", bytes as f64 / (1024.0 * 1024.0))
    }
}
