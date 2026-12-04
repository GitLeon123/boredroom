//! Clear-first, funny-second PDF errors for Boredroom.

use serde::{Deserialize, Serialize};
use std::fmt;

/// Structured PDF processing error with a clear technical explanation first
/// and a dry Boredroom quip second.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum PdfError {
    /// Input bytes do not start with a valid `%PDF-` header.
    NotAPdf { clear: String, quip: String },
    /// The PDF has an `/Encrypt` dictionary (password or DRM protection).
    Encrypted { clear: String, quip: String },
    /// A stream uses a compression filter not supported by the pure-Rust engine.
    UnsupportedCompression {
        filter: String,
        clear: String,
        quip: String,
    },
    /// Structural corruption prevented parsing the PDF.
    CorruptStructure {
        detail: String,
        clear: String,
        quip: String,
    },
    /// The PDF parsed structurally, but contains zero renderable pages.
    NoPages { clear: String, quip: String },
    /// Base64 decoding failed before parsing.
    InvalidBase64 {
        detail: String,
        clear: String,
        quip: String,
    },
}

impl PdfError {
    pub fn not_a_pdf() -> Self {
        Self::NotAPdf {
            clear: "This file does not appear to be a valid PDF document (missing %PDF- header)."
                .to_string(),
            quip: "Squint checked the label twice. Whatever this is, it's definitely not wearing a PDF badge.".to_string(),
        }
    }

    pub fn encrypted() -> Self {
        Self::Encrypted {
            clear: "This PDF is password-encrypted and cannot be decoded directly.".to_string(),
            quip: "Even Squint refuses to squint through encryption. Use the browser-native viewer fallback to unlock it.".to_string(),
        }
    }

    pub fn unsupported_compression(filter: impl Into<String>) -> Self {
        let filter = filter.into();
        Self::UnsupportedCompression {
            clear: format!(
                "This PDF uses an unsupported stream filter ({filter}) that cannot be decoded natively."
            ),
            quip: "Someone zipped this document with an artisanal 1996 algorithm. Try the browser viewer fallback.".to_string(),
            filter,
        }
    }

    pub fn corrupt_structure(detail: impl Into<String>) -> Self {
        let detail = detail.into();
        Self::CorruptStructure {
            clear: format!("Could not parse the PDF document structure: {detail}."),
            quip: "The cross-reference table appears to have taken an unapproved sabbatical.".to_string(),
            detail,
        }
    }

    pub fn no_pages() -> Self {
        Self::NoPages {
            clear: "This PDF document contains no readable pages.".to_string(),
            quip: "Finally, a report you can honestly claim to have read cover-to-cover.".to_string(),
        }
    }

    pub fn invalid_base64(detail: impl Into<String>) -> Self {
        let detail = detail.into();
        Self::InvalidBase64 {
            clear: format!("Could not decode base64 PDF payload: {detail}."),
            quip: "The alphabet soup spilled on the way out of storage.".to_string(),
            detail,
        }
    }

    /// Returns the clear, user-actionable technical error message.
    pub fn clear_message(&self) -> &str {
        match self {
            Self::NotAPdf { clear, .. }
            | Self::Encrypted { clear, .. }
            | Self::UnsupportedCompression { clear, .. }
            | Self::CorruptStructure { clear, .. }
            | Self::NoPages { clear, .. }
            | Self::InvalidBase64 { clear, .. } => clear,
        }
    }

    /// Returns the secondary dry-humor quip.
    pub fn quip(&self) -> &str {
        match self {
            Self::NotAPdf { quip, .. }
            | Self::Encrypted { quip, .. }
            | Self::UnsupportedCompression { quip, .. }
            | Self::CorruptStructure { quip, .. }
            | Self::NoPages { quip, .. }
            | Self::InvalidBase64 { quip, .. } => quip,
        }
    }

    /// Returns `true` if this PDF is encrypted / DRM-protected.
    pub fn is_encrypted(&self) -> bool {
        matches!(self, Self::Encrypted { .. })
    }

    /// Returns `true` when the Squint UI should offer the browser-native `<iframe/embed>`
    /// PDF viewer fallback (e.g., encrypted PDFs or exotic compression filters).
    pub fn suggest_native_fallback(&self) -> bool {
        matches!(
            self,
            Self::Encrypted { .. }
                | Self::UnsupportedCompression { .. }
                | Self::CorruptStructure { .. }
        )
    }
}

impl fmt::Display for PdfError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} ({})", self.clear_message(), self.quip())
    }
}

impl std::error::Error for PdfError {}
