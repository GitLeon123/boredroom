use boredroom_core::{BoredError, UserSettings};

use crate::drive::VirtualDrive;

pub const SETTINGS_STORAGE_KEY: &str = "boredroom_settings_v2";
pub const DRIVE_STORAGE_KEY: &str = "boredroom_drive_v2";
pub const IDB_DATABASE_NAME: &str = "boredroom_idb_v2";
pub const IDB_STORE_NAME: &str = "kv_store";
pub const SYNC_CHANNEL_NAME: &str = "boredroom-sync";

#[cfg(target_arch = "wasm32")]
thread_local! {
    /// Unique per-tab identifier used to ignore self-echoed BroadcastChannel sync events.
    static TAB_ID: String = boredroom_core::new_id("tab");
    /// Coalesced pending JSON payload waiting for the serialized IndexedDB writer.
    static IDB_PENDING_PAYLOAD: std::cell::RefCell<Option<String>> = const { std::cell::RefCell::new(None) };
    /// Guard ensuring at most one IndexedDB write loop runs at a time per tab.
    static IDB_WRITE_IN_FLIGHT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[cfg(target_arch = "wasm32")]
fn current_tab_id() -> String {
    TAB_ID.with(|id| id.clone())
}

/// Format a tab-tagged cross-tab sync payload (`"<tab_id>|<kind>"`).
pub fn format_sync_message(sender_tab_id: &str, kind: &str) -> String {
    format!("{sender_tab_id}|{kind}")
}

/// Parse a cross-tab sync payload, returning `Some(kind)` ONLY when originated by a *different* tab.
pub fn parse_remote_sync_message<'a>(raw: &'a str, self_tab_id: &str) -> Option<&'a str> {
    let (sender, kind) = raw.split_once('|')?;
    if sender == self_tab_id || kind.is_empty() {
        return None;
    }
    Some(kind)
}

/// Load settings synchronously from `localStorage` (falls back to clean `UserSettings::default()`).
pub fn load_settings_sync() -> UserSettings {
    #[cfg(target_arch = "wasm32")]
    {
        if let Some(raw) = local_storage_get(SETTINGS_STORAGE_KEY) {
            if let Ok(parsed) = serde_json::from_str::<UserSettings>(&raw) {
                return parsed;
            }
        }
        UserSettings::default()
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        UserSettings::default()
    }
}

/// Save settings synchronously to `localStorage` and notify other open tabs.
pub fn save_settings_sync(settings: &UserSettings) -> Result<(), BoredError> {
    let json = serde_json::to_string(settings)
        .map_err(|e| BoredError::storage_failed(format!("Settings JSON error: {e}")))?;
    #[cfg(target_arch = "wasm32")]
    {
        local_storage_set(SETTINGS_STORAGE_KEY, &json)?;
        broadcast_sync_message("settings_updated");
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = json;
    }
    Ok(())
}

/// Load `VirtualDrive` synchronously from `localStorage` (falls back to clean BLANK workspace).
pub fn load_drive_sync() -> VirtualDrive {
    #[cfg(target_arch = "wasm32")]
    {
        if let Some(raw) = local_storage_get(DRIVE_STORAGE_KEY) {
            if let Ok(parsed) = serde_json::from_str::<VirtualDrive>(&raw) {
                return parsed;
            }
        }
        VirtualDrive::default_initial()
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        VirtualDrive::default_initial()
    }
}

/// Save `VirtualDrive` to `localStorage`, mirror via a serialized/coalesced IndexedDB write queue,
/// and notify other browser tabs (never self-echoing back to the writing tab).
pub fn save_drive_sync(drive: &VirtualDrive) -> Result<(), BoredError> {
    let json = serde_json::to_string(drive)
        .map_err(|e| BoredError::storage_failed(format!("Drive serialization error: {e}")))?;

    #[cfg(target_arch = "wasm32")]
    {
        // Best-effort instant mirror in localStorage (if under browser ~5MB quota).
        let _ = local_storage_set(DRIVE_STORAGE_KEY, &json);
        // Enqueue into the serialized/coalesced IDB writer so rapid typing never writes out-of-order.
        IDB_PENDING_PAYLOAD.with(|slot| {
            *slot.borrow_mut() = Some(json);
        });
        let should_spawn = IDB_WRITE_IN_FLIGHT.with(|flag| {
            if flag.get() {
                false
            } else {
                flag.set(true);
                true
            }
        });
        if should_spawn {
            wasm_bindgen_futures::spawn_local(async move {
                loop {
                    let next_payload = IDB_PENDING_PAYLOAD.with(|slot| slot.borrow_mut().take());
                    let Some(payload) = next_payload else {
                        IDB_WRITE_IN_FLIGHT.with(|flag| flag.set(false));
                        break;
                    };
                    let _ = idb_put_string(DRIVE_STORAGE_KEY, &payload).await;
                    let has_more = IDB_PENDING_PAYLOAD.with(|slot| slot.borrow().is_some());
                    if !has_more {
                        broadcast_sync_message("drive_updated");
                    }
                }
            });
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = json;
    }
    Ok(())
}

/// Asynchronously hydrate `VirtualDrive` from IndexedDB (including valid empty blank workspaces).
#[cfg(target_arch = "wasm32")]
pub async fn load_drive_from_idb() -> Result<Option<VirtualDrive>, BoredError> {
    if let Some(raw) = idb_get_string(DRIVE_STORAGE_KEY).await? {
        let drive: VirtualDrive = serde_json::from_str(&raw)
            .map_err(|e| BoredError::parse_failed(format!("IndexedDB drive decode error: {e}")))?;
        return Ok(Some(drive));
    }
    Ok(None)
}

#[cfg(not(target_arch = "wasm32"))]
pub async fn load_drive_from_idb() -> Result<Option<VirtualDrive>, BoredError> {
    Ok(None)
}

/// Clear all persisted workspace storage so a fresh blank workspace is created on reset.
pub fn clear_persisted_workspace() {
    #[cfg(target_arch = "wasm32")]
    {
        // Drop any coalesced unsaved payload so an in-flight write cannot resurrect cleared data.
        IDB_PENDING_PAYLOAD.with(|slot| {
            *slot.borrow_mut() = None;
        });
        if let Some(storage) = web_sys::window().and_then(|w| w.local_storage().ok().flatten()) {
            let _ = storage.remove_item(DRIVE_STORAGE_KEY);
        }
        wasm_bindgen_futures::spawn_local(async move {
            let _ = idb_delete_key(DRIVE_STORAGE_KEY).await;
            broadcast_sync_message("drive_updated");
        });
    }
}

/// Read the current `window.location.hash` (empty string on non-WASM targets).
pub fn read_window_hash() -> String {
    #[cfg(target_arch = "wasm32")]
    {
        web_sys::window()
            .and_then(|w| w.location().hash().ok())
            .unwrap_or_default()
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        String::new()
    }
}

/// Update `window.location.hash` if it differs from `target_hash`.
pub fn write_window_hash(target_hash: &str) {
    #[cfg(target_arch = "wasm32")]
    {
        if let Some(window) = web_sys::window() {
            let loc = window.location();
            let current = loc.hash().unwrap_or_default();
            if current != target_hash {
                let _ = loc.set_hash(target_hash);
            }
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = target_hash;
    }
}

/// Update the browser tab `document.title`.
pub fn set_document_title(title: &str) {
    #[cfg(target_arch = "wasm32")]
    {
        if let Some(doc) = web_sys::window().and_then(|w| w.document()) {
            doc.set_title(title);
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = title;
    }
}

/// Open a hash route (e.g. `#/typo`) in a fresh independent browser tab.
pub fn open_hash_in_new_tab(hash: &str) {
    #[cfg(target_arch = "wasm32")]
    {
        if let Some(window) = web_sys::window() {
            let _ = window.open_with_url_and_target(hash, "_blank");
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = hash;
    }
}

/// Subscribe to cross-tab synchronization via `BroadcastChannel("boredroom-sync")` and `storage` events.
/// Returns a cleanup closure that removes listeners and closes the channel.
#[cfg(target_arch = "wasm32")]
pub fn subscribe_cross_tab_sync(
    on_drive: impl Fn(VirtualDrive) + 'static,
    on_settings: impl Fn(UserSettings) + 'static,
) -> Box<dyn FnOnce()> {
    use std::rc::Rc;
    use wasm_bindgen::closure::Closure;
    use wasm_bindgen::JsCast;

    let on_drive = Rc::new(on_drive);
    let on_settings = Rc::new(on_settings);

    // 1. BroadcastChannel listener (ignores self-originated TAB_ID messages)
    let self_tab = current_tab_id();
    let bc_opt = web_sys::BroadcastChannel::new(SYNC_CHANNEL_NAME).ok();
    let bc_cb = if let Some(ref bc) = bc_opt {
        let on_drive_bc = Rc::clone(&on_drive);
        let on_settings_bc = Rc::clone(&on_settings);
        let self_tab_bc = self_tab.clone();
        let cb = Closure::<dyn FnMut(web_sys::MessageEvent)>::new(
            move |ev: web_sys::MessageEvent| {
                let raw = ev.data().as_string().unwrap_or_default();
                let Some(kind) = parse_remote_sync_message(&raw, &self_tab_bc) else {
                    return;
                };
                if kind == "drive_updated" {
                    let on_drive_async = Rc::clone(&on_drive_bc);
                    wasm_bindgen_futures::spawn_local(async move {
                        if let Ok(Some(remote)) = load_drive_from_idb().await {
                            on_drive_async(remote);
                        } else {
                            on_drive_async(load_drive_sync());
                        }
                    });
                } else if kind == "settings_updated" {
                    on_settings_bc(load_settings_sync());
                }
            },
        );
        bc.set_onmessage(Some(cb.as_ref().unchecked_ref()));
        Some(cb)
    } else {
        None
    };

    // 2. Fallback window "storage" event listener
    let storage_cb = web_sys::window().map(|win| {
        let on_drive_st = Rc::clone(&on_drive);
        let on_settings_st = Rc::clone(&on_settings);
        let cb = Closure::<dyn FnMut(web_sys::StorageEvent)>::new(
            move |ev: web_sys::StorageEvent| {
                let Some(key) = ev.key() else {
                    return;
                };
                if key == DRIVE_STORAGE_KEY {
                    if let Some(val) = ev.new_value() {
                        if let Ok(parsed) = serde_json::from_str::<VirtualDrive>(&val) {
                            on_drive_st(parsed);
                            return;
                        }
                    }
                    on_drive_st(load_drive_sync());
                } else if key == SETTINGS_STORAGE_KEY {
                    on_settings_st(load_settings_sync());
                }
            },
        );
        let _ = win.add_event_listener_with_callback("storage", cb.as_ref().unchecked_ref());
        (win, cb)
    });

    Box::new(move || {
        if let Some(bc) = bc_opt {
            bc.set_onmessage(None);
            bc.close();
        }
        drop(bc_cb);
        if let Some((win, cb)) = storage_cb {
            let _ =
                win.remove_event_listener_with_callback("storage", cb.as_ref().unchecked_ref());
            drop(cb);
        }
    })
}

#[cfg(not(target_arch = "wasm32"))]
pub fn subscribe_cross_tab_sync(
    _on_drive: impl Fn(VirtualDrive) + 'static,
    _on_settings: impl Fn(UserSettings) + 'static,
) -> Box<dyn FnOnce()> {
    Box::new(|| {})
}

#[cfg(target_arch = "wasm32")]
fn broadcast_sync_message(msg: &str) {
    if let Ok(bc) = web_sys::BroadcastChannel::new(SYNC_CHANNEL_NAME) {
        let tagged = format_sync_message(&current_tab_id(), msg);
        let _ = bc.post_message(&wasm_bindgen::JsValue::from_str(&tagged));
        bc.close();
    }
}

/// Trigger a clean browser file download from raw bytes.
pub fn trigger_download_bytes(
    filename: &str,
    mime_type: &str,
    bytes: &[u8],
) -> Result<(), BoredError> {
    #[cfg(target_arch = "wasm32")]
    {
        use wasm_bindgen::JsCast;
        let window = web_sys::window()
            .ok_or_else(|| BoredError::storage_failed("Browser window unavailable"))?;
        let document = window
            .document()
            .ok_or_else(|| BoredError::storage_failed("Document unavailable"))?;

        let uint8 = js_sys::Uint8Array::from(bytes);
        let parts = js_sys::Array::new();
        parts.push(&uint8.buffer());

        let opts = web_sys::BlobPropertyBag::new();
        opts.set_type(mime_type);
        let blob = web_sys::Blob::new_with_buffer_source_sequence_and_options(&parts, &opts)
            .map_err(|_| BoredError::storage_failed("Could not create Blob for download"))?;
        let url = web_sys::Url::create_object_url_with_blob(&blob)
            .map_err(|_| BoredError::storage_failed("Could not create Object URL"))?;

        let anchor: web_sys::HtmlAnchorElement = document
            .create_element("a")
            .map_err(|_| BoredError::storage_failed("Could not create anchor element"))?
            .dyn_into()
            .map_err(|_| BoredError::storage_failed("Anchor cast failed"))?;
        anchor.set_href(&url);
        anchor.set_download(filename);
        let _ = anchor.style().set_property("display", "none");

        if let Some(body) = document.body() {
            let _ = body.append_child(&anchor);
            anchor.click();
            let _ = body.remove_child(&anchor);
        }
        let _ = web_sys::Url::revoke_object_url(&url);
        Ok(())
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = (filename, mime_type, bytes);
        Ok(())
    }
}

/// Copy plain text into the browser clipboard if available.
pub fn copy_text_to_clipboard(text: &str) {
    #[cfg(target_arch = "wasm32")]
    {
        if let Some(window) = web_sys::window() {
            let clipboard = window.navigator().clipboard();
            let _ = clipboard.write_text(text);
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = text;
    }
}

// ============================================================================
// WASM localStorage & IndexedDB internals
// ============================================================================

#[cfg(target_arch = "wasm32")]
fn local_storage_get(key: &str) -> Option<String> {
    web_sys::window()?
        .local_storage()
        .ok()??
        .get_item(key)
        .ok()?
}

#[cfg(target_arch = "wasm32")]
fn local_storage_set(key: &str, val: &str) -> Result<(), BoredError> {
    let storage = web_sys::window()
        .and_then(|w| w.local_storage().ok().flatten())
        .ok_or_else(|| BoredError::storage_failed("localStorage is unavailable"))?;
    storage
        .set_item(key, val)
        .map_err(|_| BoredError::storage_failed("localStorage quota exceeded"))
}

#[cfg(target_arch = "wasm32")]
async fn open_idb() -> Result<web_sys::IdbDatabase, BoredError> {
    use wasm_bindgen::closure::Closure;
    use wasm_bindgen::JsCast;
    use wasm_bindgen_futures::JsFuture;

    let window = web_sys::window()
        .ok_or_else(|| BoredError::storage_failed("Window unavailable for IndexedDB"))?;
    let factory = window
        .indexed_db()
        .map_err(|_| BoredError::storage_failed("IndexedDB access denied"))?
        .ok_or_else(|| BoredError::storage_failed("IndexedDB not supported in this browser"))?;

    let open_req = factory
        .open_with_u32(IDB_DATABASE_NAME, 1)
        .map_err(|_| BoredError::storage_failed("Failed to initiate IndexedDB open"))?;

    let promise = js_sys::Promise::new(&mut |resolve, reject| {
        let on_upgrade = Closure::once(move |ev: web_sys::IdbVersionChangeEvent| {
            if let Some(target) = ev.target() {
                if let Ok(req) = target.dyn_into::<web_sys::IdbOpenDbRequest>() {
                    if let Ok(result) = req.result() {
                        if let Ok(db) = result.dyn_into::<web_sys::IdbDatabase>() {
                            if !db.object_store_names().contains(IDB_STORE_NAME) {
                                let _ = db.create_object_store(IDB_STORE_NAME);
                            }
                        }
                    }
                }
            }
        });
        open_req.set_onupgradeneeded(Some(on_upgrade.as_ref().unchecked_ref()));
        on_upgrade.forget();

        let req_ok = open_req.clone();
        let on_success = Closure::once(move |_ev: web_sys::Event| {
            if let Ok(res) = req_ok.result() {
                let _ = resolve.call1(&wasm_bindgen::JsValue::NULL, &res);
            }
        });
        open_req.set_onsuccess(Some(on_success.as_ref().unchecked_ref()));
        on_success.forget();

        let on_error = Closure::once(move |_ev: web_sys::Event| {
            let _ = reject.call1(
                &wasm_bindgen::JsValue::NULL,
                &wasm_bindgen::JsValue::from_str("IndexedDB open failed"),
            );
        });
        open_req.set_onerror(Some(on_error.as_ref().unchecked_ref()));
        on_error.forget();
    });

    let val = JsFuture::from(promise)
        .await
        .map_err(|_| BoredError::storage_failed("IndexedDB open promise rejected"))?;
    val.dyn_into::<web_sys::IdbDatabase>()
        .map_err(|_| BoredError::storage_failed("IndexedDB returned invalid database handle"))
}

#[cfg(target_arch = "wasm32")]
pub async fn idb_put_string(key: &str, value: &str) -> Result<(), BoredError> {
    use wasm_bindgen::closure::Closure;
    use wasm_bindgen::JsCast;
    use wasm_bindgen_futures::JsFuture;

    let db = open_idb().await?;
    let tx = db
        .transaction_with_str_and_mode(IDB_STORE_NAME, web_sys::IdbTransactionMode::Readwrite)
        .map_err(|_| BoredError::storage_failed("IndexedDB write transaction failed"))?;
    let store = tx
        .object_store(IDB_STORE_NAME)
        .map_err(|_| BoredError::storage_failed("IndexedDB object store missing"))?;

    let req = store
        .put_with_key(
            &wasm_bindgen::JsValue::from_str(value),
            &wasm_bindgen::JsValue::from_str(key),
        )
        .map_err(|_| BoredError::storage_failed("IndexedDB put failed"))?;

    let promise = js_sys::Promise::new(&mut |resolve, reject| {
        let on_ok = Closure::once(move |_ev: web_sys::Event| {
            let _ = resolve.call0(&wasm_bindgen::JsValue::NULL);
        });
        req.set_onsuccess(Some(on_ok.as_ref().unchecked_ref()));
        on_ok.forget();

        let on_err = Closure::once(move |_ev: web_sys::Event| {
            let _ = reject.call1(
                &wasm_bindgen::JsValue::NULL,
                &wasm_bindgen::JsValue::from_str("IndexedDB put rejected"),
            );
        });
        req.set_onerror(Some(on_err.as_ref().unchecked_ref()));
        on_err.forget();
    });

    let _ = JsFuture::from(promise)
        .await
        .map_err(|_| BoredError::storage_failed("IndexedDB put await failed"))?;
    db.close();
    Ok(())
}

#[cfg(target_arch = "wasm32")]
pub async fn idb_get_string(key: &str) -> Result<Option<String>, BoredError> {
    use wasm_bindgen::closure::Closure;
    use wasm_bindgen::JsCast;
    use wasm_bindgen_futures::JsFuture;

    let db = open_idb().await?;
    let tx = db
        .transaction_with_str_and_mode(IDB_STORE_NAME, web_sys::IdbTransactionMode::Readonly)
        .map_err(|_| BoredError::storage_failed("IndexedDB read transaction failed"))?;
    let store = tx
        .object_store(IDB_STORE_NAME)
        .map_err(|_| BoredError::storage_failed("IndexedDB object store missing"))?;

    let req = store
        .get(&wasm_bindgen::JsValue::from_str(key))
        .map_err(|_| BoredError::storage_failed("IndexedDB get failed"))?;

    let promise = js_sys::Promise::new(&mut |resolve, reject| {
        let req_ok = req.clone();
        let on_ok = Closure::once(move |_ev: web_sys::Event| {
            if let Ok(res) = req_ok.result() {
                let _ = resolve.call1(&wasm_bindgen::JsValue::NULL, &res);
            } else {
                let _ = resolve.call1(
                    &wasm_bindgen::JsValue::NULL,
                    &wasm_bindgen::JsValue::UNDEFINED,
                );
            }
        });
        req.set_onsuccess(Some(on_ok.as_ref().unchecked_ref()));
        on_ok.forget();

        let on_err = Closure::once(move |_ev: web_sys::Event| {
            let _ = reject.call1(
                &wasm_bindgen::JsValue::NULL,
                &wasm_bindgen::JsValue::from_str("IndexedDB get rejected"),
            );
        });
        req.set_onerror(Some(on_err.as_ref().unchecked_ref()));
        on_err.forget();
    });

    let val = JsFuture::from(promise)
        .await
        .map_err(|_| BoredError::storage_failed("IndexedDB get await failed"))?;
    db.close();
    Ok(val.as_string())
}

#[cfg(target_arch = "wasm32")]
pub async fn idb_delete_key(key: &str) -> Result<(), BoredError> {
    let db = open_idb().await?;
    let tx = db
        .transaction_with_str_and_mode(IDB_STORE_NAME, web_sys::IdbTransactionMode::Readwrite)
        .map_err(|_| BoredError::storage_failed("IndexedDB delete transaction failed"))?;
    let store = tx
        .object_store(IDB_STORE_NAME)
        .map_err(|_| BoredError::storage_failed("IndexedDB object store missing"))?;
    let _ = store.delete(&wasm_bindgen::JsValue::from_str(key));
    db.close();
    Ok(())
}
