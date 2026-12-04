//! ReplyAll — Calm, keyboard-first Email client for the Boredroom suite.
//! Features dramatic Reply All Safeguard, Hoard attachments, Inbox Rules via `boredroom-macros`,
//! hilarious mail simulation, Overbook handoff, and real RFC 5322 `.eml` import & export.

pub mod eml;
pub mod icons;
pub mod rules;
pub mod styles;
pub mod ui;

pub use ui::ReplyAllApp;
