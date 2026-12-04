mod automation;
mod confetti;
mod download;
mod icons;
mod launchpad;
mod overlays;
mod shell;

use leptos::prelude::*;
use shell::BoredroomShell;

#[component]
fn App() -> impl IntoView {
    view! {
        <BoredroomShell />
    }
}

fn main() {
    console_error_panic_hook::set_once();
    leptos::mount::mount_to_body(App);
}
