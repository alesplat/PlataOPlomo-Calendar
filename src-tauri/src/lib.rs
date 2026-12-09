mod db;
mod models;
mod oauth;
mod sync;

use db::Database;
use models::{
    AuthStatus, CalendarEvent, GoogleCalendarInfo, Note, OAuthConfig, Section,
    SelectedGoogleCalendar, SyncResult,
};
use std::sync::Arc;
use tauri::{Manager, State};

struct AppState {
    db: Arc<Database>,
}

#[tauri::command]
fn list_sections(state: State<'_, AppState>) -> Result<Vec<Section>, String> {
    state.db.list_sections()
}

#[tauri::command]
fn list_all_sections(state: State<'_, AppState>) -> Result<Vec<Section>, String> {
    state.db.list_sections()
}

#[tauri::command]
fn upsert_section(state: State<'_, AppState>, section: Section) -> Result<Section, String> {
    state.db.upsert_section(&section)
}

#[tauri::command]
fn delete_section(state: State<'_, AppState>, section_id: String) -> Result<(), String> {
    state.db.delete_section(&section_id)
}

#[tauri::command]
fn restore_section(state: State<'_, AppState>, section_id: String) -> Result<(), String> {
    state.db.restore_section(&section_id)
}

#[tauri::command]
fn permanently_delete_section(state: State<'_, AppState>, section_id: String) -> Result<(), String> {
    state.db.permanently_delete_section(&section_id)
}

#[tauri::command]
fn list_notes(state: State<'_, AppState>) -> Result<Vec<Note>, String> {
    state.db.list_notes(false)
}

#[tauri::command]
fn list_all_notes(state: State<'_, AppState>) -> Result<Vec<Note>, String> {
    state.db.list_notes(true)
}

#[tauri::command]
fn upsert_note(state: State<'_, AppState>, note: Note) -> Result<Note, String> {
    state.db.upsert_note(&note)
}

#[tauri::command]
fn delete_note(state: State<'_, AppState>, note_id: String) -> Result<(), String> {
    state.db.soft_delete_note(&note_id)
}

#[tauri::command]
fn restore_note(state: State<'_, AppState>, note_id: String) -> Result<(), String> {
    state.db.restore_note(&note_id)
}

#[tauri::command]
fn permanently_delete_note(state: State<'_, AppState>, note_id: String) -> Result<(), String> {
    state.db.permanently_delete_note(&note_id)
}

#[tauri::command]
fn empty_trash(state: State<'_, AppState>) -> Result<(), String> {
    state.db.empty_trash()
}

#[tauri::command]
fn purge_expired_trash(state: State<'_, AppState>) -> Result<bool, String> {
    state.db.purge_expired_trash()
}

#[tauri::command]
fn get_oauth_config(state: State<'_, AppState>) -> Result<OAuthConfig, String> {
    state.db.load_oauth_config()
}

#[tauri::command]
fn save_oauth_config(state: State<'_, AppState>, config: OAuthConfig) -> Result<(), String> {
    state.db.save_oauth_config(&config)
}

#[tauri::command]
fn get_ui_settings(state: State<'_, AppState>) -> Result<Option<serde_json::Value>, String> {
    state.db.load_ui_settings()
}

#[tauri::command]
fn save_ui_settings(state: State<'_, AppState>, settings: serde_json::Value) -> Result<(), String> {
    state.db.save_ui_settings(&settings)
}

#[tauri::command]
fn get_auth_status(state: State<'_, AppState>) -> Result<AuthStatus, String> {
    state.db.get_auth_status()
}

#[tauri::command]
async fn login_google(state: State<'_, AppState>) -> Result<AuthStatus, String> {
    oauth::login_google(&state.db).await?;
    state.db.get_auth_status()
}

#[tauri::command]
async fn login_microsoft(state: State<'_, AppState>) -> Result<AuthStatus, String> {
    oauth::login_microsoft(&state.db).await?;
    state.db.get_auth_status()
}

#[tauri::command]
fn logout_provider(state: State<'_, AppState>, provider: String) -> Result<AuthStatus, String> {
    state.db.delete_token(&provider)?;
    state.db.get_auth_status()
}

#[tauri::command]
async fn check_remote_drive_modified_time(
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    sync::check_remote_drive_modified_time(&state.db).await
}

#[tauri::command]
async fn sync_google_drive(
    state: State<'_, AppState>,
    mode: Option<String>,
) -> Result<SyncResult, String> {
    let m = mode.as_deref().unwrap_or("normal");
    sync::sync_with_google_drive(&state.db, m).await
}

#[tauri::command]
async fn list_google_calendars(
    state: State<'_, AppState>,
) -> Result<Vec<GoogleCalendarInfo>, String> {
    sync::list_google_calendars(&state.db).await
}

#[tauri::command]
async fn fetch_calendar_events(
    state: State<'_, AppState>,
    start_iso: String,
    end_iso: String,
    selected_google_calendars: Option<Vec<SelectedGoogleCalendar>>,
    include_teams: Option<bool>,
) -> Result<Vec<CalendarEvent>, String> {
    let mut all_events = Vec::new();
    let g_events =
        sync::fetch_google_calendar_events(&state.db, &start_iso, &end_iso, selected_google_calendars)
            .await?;
    all_events.extend(g_events);
    if include_teams.unwrap_or(true) {
        let m_events = sync::fetch_microsoft_teams_events(&state.db, &start_iso, &end_iso).await?;
        all_events.extend(m_events);
    }
    all_events.sort_by(|a, b| {
        a.date_iso
            .cmp(&b.date_iso)
            .then_with(|| a.start_time.cmp(&b.start_time))
    });
    Ok(all_events)
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("URL non valido.".to_string());
    }
    opener::open(trimmed).map_err(|e| format!("Impossibile aprire il link nel browser: {e}"))
}

#[tauri::command]
async fn ollama_request(
    url: String,
    method: String,
    body: Option<String>,
) -> Result<String, String> {
    let trimmed = url.trim();
    let is_local = trimmed.starts_with("http://localhost:")
        || trimmed.starts_with("http://127.0.0.1:")
        || trimmed.starts_with("http://localhost/")
        || trimmed.starts_with("http://127.0.0.1/");
    if !is_local {
        return Err("Ollama locale supporta solo indirizzi http://localhost o http://127.0.0.1.".to_string());
    }
    let client = reqwest::Client::new();
    let req = if method.eq_ignore_ascii_case("POST") {
        let mut r = client.post(trimmed).header("Content-Type", "application/json");
        if let Some(b) = body {
            r = r.body(b);
        }
        r
    } else {
        client.get(trimmed)
    };
    let res = req
        .send()
        .await
        .map_err(|e| format!("Impossibile connettersi a Ollama locale ({trimmed}): {e}"))?;
    let status = res.status();
    let text = res.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("Ollama HTTP {}: {}", status.as_u16(), text));
    }
    Ok(text)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let app_data = app
                .path()
                .app_data_dir()
                .expect("Impossibile determinare la cartella dati dell'applicazione");
            let db_path = app_data.join("giorno.sqlite");
            let db = Database::open(db_path).expect("Impossibile aprire il database SQLite");
            app.manage(AppState { db: Arc::new(db) });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_sections,
            list_all_sections,
            upsert_section,
            delete_section,
            restore_section,
            permanently_delete_section,
            list_notes,
            list_all_notes,
            upsert_note,
            delete_note,
            restore_note,
            permanently_delete_note,
            empty_trash,
            purge_expired_trash,
            get_oauth_config,
            save_oauth_config,
            get_ui_settings,
            save_ui_settings,
            get_auth_status,
            login_google,
            login_microsoft,
            logout_provider,
            check_remote_drive_modified_time,
            sync_google_drive,
            list_google_calendars,
            fetch_calendar_events,
            open_external_url,
            ollama_request
        ])
        .run(tauri::generate_context!())
        .expect("Errore durante l'avvio di Giorno");
}
