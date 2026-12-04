use leptos::prelude::*;

pub fn icon_zap() -> impl IntoView {
    view! {
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
        </svg>
    }
}

pub fn icon_terminal() -> impl IntoView {
    view! {
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="4 17 10 11 4 5"/>
            <line x1="12" y1="19" x2="20" y2="19"/>
        </svg>
    }
}

/// Clean monochrome Windows 4-pane SVG icon.
pub fn icon_windows() -> impl IntoView {
    view! {
        <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <rect x="1.5" y="1.5" width="5.8" height="5.8" rx="0.6"/>
            <rect x="8.7" y="1.5" width="5.8" height="5.8" rx="0.6"/>
            <rect x="1.5" y="8.7" width="5.8" height="5.8" rx="0.6"/>
            <rect x="8.7" y="8.7" width="5.8" height="5.8" rx="0.6"/>
        </svg>
    }
}

/// Clean monochrome Linux / Terminal window SVG icon.
pub fn icon_linux() -> impl IntoView {
    view! {
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2.5"/>
            <path d="m7.5 9.5 3 2.5-3 2.5"/>
            <line x1="12.5" y1="14.5" x2="16.5" y2="14.5"/>
        </svg>
    }
}

/// Clean monochrome Download tray SVG icon.
pub fn icon_download() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
    }
}
