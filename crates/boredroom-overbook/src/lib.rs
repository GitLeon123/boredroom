//! Overbook — Calm Apple Calendar + Notion Calendar application for Boredroom.
//! Supports Day/Week/Month views, Mini-Month & Agenda sidebar, real-time conflict detection
//! with witty banner and "Find Next Free Slot" resolver, recurrence, ReplyAll handoff,
//! and pure-Rust RFC 5545 `.ics` import & export.

pub mod calendar;
pub mod conflicts;
pub mod icons;
pub mod ics;
pub mod styles;
pub mod ui;

pub use ui::OverbookApp;
