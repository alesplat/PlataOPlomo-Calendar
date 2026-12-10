use crate::db::Database;
use crate::models::{
    CalendarEvent, GoogleCalendarInfo, SelectedGoogleCalendar, SyncResult, SyncSnapshot,
};
use crate::oauth::ensure_valid_access_token;
use chrono::{DateTime, Local};
use reqwest::Client;
use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;

const DRIVE_SYNC_FILENAME: &str = "giorno-sync.json";
const OFFICIAL_TEAMS_COLOR: &str = "#6264A7";

#[derive(Deserialize)]
struct DriveFileList {
    files: Vec<DriveFileEntry>,
}

#[derive(Deserialize)]
struct DriveFileEntry {
    id: String,
    #[serde(rename = "modifiedTime")]
    modified_time: Option<String>,
}

pub async fn check_remote_drive_modified_time(db: &Database) -> Result<Option<String>, String> {
    let access_token = match ensure_valid_access_token(db, "google").await {
        Ok(t) => t,
        Err(_) => return Ok(None),
    };
    let client = Client::new();
    let list_res = client
        .get("https://www.googleapis.com/drive/v3/files")
        .bearer_auth(&access_token)
        .query(&[
            ("spaces", "appDataFolder"),
            ("orderBy", "modifiedTime desc"),
            ("pageSize", "5"),
            ("fields", "files(id, modifiedTime)"),
            ("q", &format!("name = '{DRIVE_SYNC_FILENAME}' and trashed = false")),
        ])
        .send()
        .await
        .map_err(|e| format!("Errore controllo modifiche Google Drive: {e}"))?;

    if !list_res.status().is_success() {
        return Ok(None);
    }

    let list: DriveFileList = list_res.json().await.map_err(|e| e.to_string())?;
    Ok(list.files.first().and_then(|f| f.modified_time.clone()))
}

/// Syncs local SQLite sections & notes with Google Drive (`appDataFolder/giorno-sync.json`).
/// Supports `mode`: `"normal"` (merge), `"force-push"` (local wins), `"force-pull"` (remote wins).
pub async fn sync_with_google_drive(db: &Database, mode: &str) -> Result<SyncResult, String> {
    let access_token = ensure_valid_access_token(db, "google").await?;
    let client = Client::new();

    // 1. Search for existing sync file(s) in appDataFolder ordered newest first
    let list_res = client
        .get("https://www.googleapis.com/drive/v3/files")
        .bearer_auth(&access_token)
        .query(&[
            ("spaces", "appDataFolder"),
            ("orderBy", "modifiedTime desc"),
            ("fields", "files(id, name, modifiedTime)"),
            ("q", &format!("name = '{DRIVE_SYNC_FILENAME}' and trashed = false")),
        ])
        .send()
        .await
        .map_err(|e| format!("Errore connessione Google Drive: {e}"))?;

    if !list_res.status().is_success() {
        let status = list_res.status();
        let err = list_res.text().await.unwrap_or_default();
        if status.as_u16() == 403
            && (err.contains("ACCESS_TOKEN_SCOPE_INSUFFICIENT")
                || err.contains("insufficientPermissions"))
        {
            return Err("GIORNO_AUTH_EXPIRED: Permessi Google Drive mancanti: riconnetti Google e assicurati di spuntare tutte le caselle dei permessi (Google Drive e Google Calendar) nella schermata di consenso.".to_string());
        }
        return Err(format!("Errore ricerca file su Google Drive: {err}"));
    }

    let list: DriveFileList = list_res.json().await.map_err(|e| e.to_string())?;
    let existing_id = list.files.first().map(|f| f.id.clone());
    let duplicate_ids: Vec<String> = list.files.iter().skip(1).map(|f| f.id.clone()).collect();

    if mode == "force-pull" {
        if let Some(ref primary_id) = existing_id {
            let dl_res = client
                .get(format!(
                    "https://www.googleapis.com/drive/v3/files/{primary_id}?alt=media"
                ))
                .bearer_auth(&access_token)
                .send()
                .await
                .map_err(|e| format!("Errore download snapshot Google Drive: {e}"))?;
            if dl_res.status().is_success() {
                if let Ok(remote_snapshot) = dl_res.json::<SyncSnapshot>().await {
                    db.replace_with_remote_snapshot(&remote_snapshot)?;
                }
            }
        }
        let current = db.build_snapshot()?;
        return Ok(SyncResult {
            synced_at: current.synced_at,
            sections_count: current.sections.iter().filter(|s| !s.deleted).count(),
            notes_count: current.notes.iter().filter(|n| !n.deleted).count(),
            drive_file_id: existing_id.unwrap_or_default(),
        });
    }

    // 2. Download and merge all existing remote sync files into local SQLite (unless force-push)
    if mode != "force-push" {
        for entry in &list.files {
            let dl_res = client
                .get(format!(
                    "https://www.googleapis.com/drive/v3/files/{}?alt=media",
                    entry.id
                ))
                .bearer_auth(&access_token)
                .send()
                .await;

            if let Ok(resp) = dl_res {
                if resp.status().is_success() {
                    if let Ok(remote_snapshot) = resp.json::<SyncSnapshot>().await {
                        let _ = db.merge_remote_snapshot(&remote_snapshot);
                    }
                }
            }
        }
    }

    let merged_snapshot = db.build_snapshot()?;
    let payload_bytes = serde_json::to_vec(&merged_snapshot).map_err(|e| e.to_string())?;

    // 3. Upload merged snapshot back to Google Drive
    let drive_file_id = if let Some(file_id) = existing_id {
        let up_res = client
            .patch(format!(
                "https://www.googleapis.com/upload/drive/v3/files/{file_id}?uploadType=media"
            ))
            .bearer_auth(&access_token)
            .header("Content-Type", "application/json")
            .body(payload_bytes)
            .send()
            .await
            .map_err(|e| format!("Errore aggiornamento file su Google Drive: {e}"))?;

        if !up_res.status().is_success() {
            let err = up_res.text().await.unwrap_or_default();
            return Err(format!("Aggiornamento Google Drive fallito: {err}"));
        }
        file_id
    } else {
        // Create file metadata in appDataFolder, then upload content
        let meta_res = client
            .post("https://www.googleapis.com/drive/v3/files")
            .bearer_auth(&access_token)
            .json(&json!({
                "name": DRIVE_SYNC_FILENAME,
                "parents": ["appDataFolder"],
                "mimeType": "application/json"
            }))
            .send()
            .await
            .map_err(|e| format!("Errore creazione file su Google Drive: {e}"))?;

        if !meta_res.status().is_success() {
            let err = meta_res.text().await.unwrap_or_default();
            return Err(format!("Creazione file Google Drive fallita: {err}"));
        }
        let created: DriveFileEntry = meta_res.json().await.map_err(|e| e.to_string())?;

        let up_res = client
            .patch(format!(
                "https://www.googleapis.com/upload/drive/v3/files/{}?uploadType=media",
                created.id
            ))
            .bearer_auth(&access_token)
            .header("Content-Type", "application/json")
            .body(payload_bytes)
            .send()
            .await
            .map_err(|e| format!("Errore caricamento dati su Google Drive: {e}"))?;

        if !up_res.status().is_success() {
            let err = up_res.text().await.unwrap_or_default();
            return Err(format!("Caricamento dati Google Drive fallito: {err}"));
        }
        created.id
    };

    // Best-effort cleanup of any historical duplicate sync files
    for dup_id in duplicate_ids {
        let _ = client
            .delete(format!("https://www.googleapis.com/drive/v3/files/{dup_id}"))
            .bearer_auth(&access_token)
            .send()
            .await;
    }

    Ok(SyncResult {
        synced_at: merged_snapshot.synced_at,
        sections_count: merged_snapshot.sections.iter().filter(|s| !s.deleted).count(),
        notes_count: merged_snapshot.notes.iter().filter(|n| !n.deleted).count(),
        drive_file_id,
    })
}

#[derive(Deserialize)]
struct GCalListResponse {
    items: Option<Vec<GCalListItem>>,
}

#[derive(Deserialize)]
struct GCalListItem {
    id: Option<String>,
    summary: Option<String>,
    #[serde(rename = "summaryOverride")]
    summary_override: Option<String>,
    primary: Option<bool>,
    deleted: Option<bool>,
    #[serde(rename = "backgroundColor")]
    background_color: Option<String>,
}

pub async fn list_google_calendars(db: &Database) -> Result<Vec<GoogleCalendarInfo>, String> {
    let access_token = match ensure_valid_access_token(db, "google").await {
        Ok(t) => t,
        Err(_) => return Ok(Vec::new()),
    };

    let client = Client::new();
    let res = client
        .get("https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader")
        .bearer_auth(&access_token)
        .send()
        .await
        .map_err(|e| format!("Errore lettura elenco calendari Google: {e}"))?;

    if !res.status().is_success() {
        return Ok(Vec::new());
    }

    let parsed: GCalListResponse = res.json().await.map_err(|e| e.to_string())?;
    let mut list: Vec<GoogleCalendarInfo> = Vec::new();
    for item in parsed.items.unwrap_or_default() {
        if item.deleted.unwrap_or(false) {
            continue;
        }
        let Some(raw_id) = item.id else { continue };
        if raw_id.trim().is_empty() {
            continue;
        }
        let is_primary = item.primary.unwrap_or(false);
        let id = if is_primary {
            "primary".to_string()
        } else {
            raw_id.clone()
        };
        let summary = item
            .summary_override
            .filter(|s| !s.trim().is_empty())
            .or_else(|| item.summary.filter(|s| !s.trim().is_empty()))
            .unwrap_or(raw_id);
        list.push(GoogleCalendarInfo {
            id,
            summary,
            primary: is_primary,
            background_color: item.background_color,
        });
    }

    list.sort_by(|a, b| {
        b.primary
            .cmp(&a.primary)
            .then_with(|| a.summary.to_lowercase().cmp(&b.summary.to_lowercase()))
    });
    Ok(list)
}

#[derive(Deserialize)]
struct GCalResponse {
    summary: Option<String>,
    #[serde(rename = "nextPageToken")]
    next_page_token: Option<String>,
    items: Option<Vec<GCalItem>>,
}

#[derive(Deserialize)]
struct GCalItem {
    id: String,
    status: Option<String>,
    summary: Option<String>,
    description: Option<String>,
    start: Option<GCalDateTime>,
    end: Option<GCalDateTime>,
    #[serde(rename = "hangoutLink")]
    hangout_link: Option<String>,
    organizer: Option<GCalAttendee>,
    attendees: Option<Vec<GCalAttendee>>,
}

#[derive(Deserialize)]
struct GCalDateTime {
    #[serde(rename = "dateTime")]
    date_time: Option<String>,
    date: Option<String>,
}

#[derive(Deserialize)]
struct GCalAttendee {
    email: Option<String>,
    #[serde(rename = "displayName")]
    display_name: Option<String>,
    optional: Option<bool>,
}

fn extract_date_and_time_local(dt: Option<&GCalDateTime>) -> (String, String, bool) {
    if let Some(d) = dt {
        if let Some(ref iso) = d.date_time {
            if let Ok(parsed) = DateTime::parse_from_rfc3339(iso) {
                let local_dt = parsed.with_timezone(&Local);
                return (
                    local_dt.format("%Y-%m-%d").to_string(),
                    local_dt.format("%H:%M").to_string(),
                    false,
                );
            }
            let date_part = iso.get(0..10).unwrap_or("").to_string();
            let time_part = iso.get(11..16).unwrap_or("09:00").to_string();
            return (date_part, time_part, false);
        }
        if let Some(ref date_only) = d.date {
            return (date_only.clone(), "Tutto il giorno".to_string(), true);
        }
    }
    (String::new(), "09:00".to_string(), false)
}

pub async fn fetch_google_calendar_events(
    db: &Database,
    start_iso: &str,
    end_iso: &str,
    selected_calendars: Option<Vec<SelectedGoogleCalendar>>,
) -> Result<Vec<CalendarEvent>, String> {
    let calendars_to_fetch: Vec<SelectedGoogleCalendar> = match selected_calendars {
        Some(list) => list,
        None => vec![SelectedGoogleCalendar {
            id: "primary".to_string(),
            provider: "google".to_string(),
        }],
    };
    if calendars_to_fetch.is_empty() {
        return Ok(Vec::new());
    }

    let access_token = match ensure_valid_access_token(db, "google").await {
        Ok(t) => t,
        Err(_) => return Ok(Vec::new()),
    };

    let cal_meta_list = list_google_calendars(db).await.unwrap_or_default();
    let cal_meta_map: HashMap<String, GoogleCalendarInfo> = cal_meta_list
        .into_iter()
        .map(|c| (c.id.clone(), c))
        .collect();

    let client = Client::new();
    let time_min = format!("{start_iso}T00:00:00Z");
    let time_max = format!("{end_iso}T23:59:59Z");
    let mut events = Vec::new();

    for cal in calendars_to_fetch {
        let cal_meta = cal_meta_map.get(&cal.id);
        let encoded_cal_id: String =
            url::form_urlencoded::byte_serialize(cal.id.as_bytes()).collect();
        let endpoint = format!(
            "https://www.googleapis.com/calendar/v3/calendars/{encoded_cal_id}/events"
        );

        let mut page_token: Option<String> = None;
        let mut page_count: u8 = 0;

        loop {
            let mut query_params: Vec<(&str, String)> = vec![
                ("timeMin", time_min.clone()),
                ("timeMax", time_max.clone()),
                ("singleEvents", "true".to_string()),
                ("orderBy", "startTime".to_string()),
                ("maxResults", "2500".to_string()),
            ];
            if let Some(ref pt) = page_token {
                query_params.push(("pageToken", pt.clone()));
            }

            let res = client
                .get(&endpoint)
                .bearer_auth(&access_token)
                .query(&query_params)
                .send()
                .await
                .map_err(|e| format!("Errore lettura Google Calendar: {e}"))?;

            if !res.status().is_success() {
                break;
            }

            let parsed: GCalResponse = match res.json().await {
                Ok(p) => p,
                Err(_) => break,
            };

            let resolved_cal_name = cal_meta
                .map(|m| m.summary.clone())
                .or_else(|| parsed.summary.filter(|s| !s.trim().is_empty()))
                .unwrap_or_else(|| {
                    if cal.id == "primary" {
                        "Calendario principale".to_string()
                    } else {
                        cal.id.clone()
                    }
                });
            let resolved_cal_color = cal_meta.and_then(|m| m.background_color.clone());
            let cal_prefix: String = cal.id.chars().take(10).collect();

            for item in parsed.items.unwrap_or_default() {
                if item.status.as_deref() == Some("cancelled") {
                    continue;
                }
                let (date_iso, start_time, is_all_day) =
                    extract_date_and_time_local(item.start.as_ref());
                let (_, raw_end_time, _) = extract_date_and_time_local(item.end.as_ref());
                if date_iso.is_empty() {
                    continue;
                }
                let end_time = if is_all_day {
                    String::new()
                } else {
                    raw_end_time
                };
                let event_id = if cal.id == "primary" {
                    format!("gcal_{}", item.id)
                } else {
                    format!("gcal_{}_{}", cal_prefix, item.id)
                };

                let native_org = item.organizer.and_then(|o| o.display_name.or(o.email));
                let mut desc_org: Option<String> = None;
                let mut desc_attendees: Vec<String> = Vec::new();
                let mut desc_optional: Vec<String> = Vec::new();
                if let Some(ref raw_desc) = item.description {
                    for line in raw_desc
                        .replace("<br>", "\n")
                        .replace("<br/>", "\n")
                        .replace("<br />", "\n")
                        .lines()
                    {
                        let trimmed = line.trim();
                        let lower = trimmed.to_lowercase();
                        if lower.starts_with("organizzatore:") || lower.starts_with("organizer:") {
                            if let Some((_, val)) = trimmed.split_once(':') {
                                let v = val.trim().trim_end_matches(&[';', ','][..]).trim();
                                if !v.is_empty() && desc_org.is_none() {
                                    desc_org = Some(v.to_string());
                                }
                            }
                        } else if lower.starts_with("opzionali:")
                            || lower.starts_with("facoltativi:")
                            || lower.starts_with("invitati opzionali:")
                            || lower.starts_with("invitati facoltativi:")
                            || lower.starts_with("optional attendees:")
                        {
                            if let Some((_, val)) = trimmed.split_once(':') {
                                for part in val.split(&[';', ','][..]) {
                                    let p = part.trim();
                                    if !p.is_empty() {
                                        desc_optional.push(p.to_string());
                                    }
                                }
                            }
                        } else if lower.starts_with("invitati:")
                            || lower.starts_with("invitati obbligatori:")
                            || lower.starts_with("partecipanti:")
                            || lower.starts_with("attendees:")
                            || lower.starts_with("required attendees:")
                        {
                            if let Some((_, val)) = trimmed.split_once(':') {
                                for part in val.split(&[';', ','][..]) {
                                    let p = part.trim();
                                    if !p.is_empty() {
                                        desc_attendees.push(p.to_string());
                                    }
                                }
                            }
                        }
                    }
                }
                let mut attendees: Vec<String> = Vec::new();
                let mut optional_attendees: Vec<String> = Vec::new();
                for a in item.attendees.unwrap_or_default() {
                    let is_opt = a.optional.unwrap_or(false);
                    if let Some(label) = a.display_name.or(a.email) {
                        if is_opt {
                            optional_attendees.push(label);
                        } else {
                            attendees.push(label);
                        }
                    }
                }
                for a in desc_attendees {
                    if !attendees.iter().any(|x| x.eq_ignore_ascii_case(&a)) {
                        attendees.push(a);
                    }
                }
                for a in desc_optional {
                    if !attendees.iter().any(|x| x.eq_ignore_ascii_case(&a))
                        && !optional_attendees.iter().any(|x| x.eq_ignore_ascii_case(&a))
                    {
                        optional_attendees.push(a);
                    }
                }
                events.push(CalendarEvent {
                    id: event_id,
                    provider: if cal.provider == "teams" {
                        "teams".to_string()
                    } else {
                        "google".to_string()
                    },
                    title: item.summary.unwrap_or_else(|| "(Senza titolo)".to_string()),
                    date_iso,
                    start_time,
                    end_time,
                    join_url: item.hangout_link,
                    organizer: desc_org.or(native_org),
                    attendees,
                    optional_attendees,
                    calendar_id: Some(cal.id.clone()),
                    calendar_name: Some(resolved_cal_name.clone()),
                    calendar_color: resolved_cal_color.clone(),
                });
            }

            page_token = parsed.next_page_token.filter(|s| !s.is_empty());
            page_count += 1;
            if page_token.is_none() || page_count >= 20 {
                break;
            }
        }
    }

    Ok(events)
}

#[derive(Deserialize)]
struct MsCalendarResponse {
    value: Option<Vec<MsEventItem>>,
    #[serde(rename = "@odata.nextLink")]
    next_link: Option<String>,
}

#[derive(Deserialize)]
struct MsEventItem {
    id: String,
    subject: Option<String>,
    #[serde(rename = "isCancelled")]
    is_cancelled: Option<bool>,
    start: Option<MsDateTime>,
    end: Option<MsDateTime>,
    #[serde(rename = "onlineMeeting")]
    online_meeting: Option<MsOnlineMeeting>,
    organizer: Option<MsAttendee>,
    attendees: Option<Vec<MsAttendee>>,
}

#[derive(Deserialize)]
struct MsDateTime {
    #[serde(rename = "dateTime")]
    date_time: Option<String>,
}

#[derive(Deserialize)]
struct MsOnlineMeeting {
    #[serde(rename = "joinUrl")]
    join_url: Option<String>,
}

#[derive(Deserialize)]
struct MsAttendee {
    #[serde(rename = "type")]
    attendee_type: Option<String>,
    #[serde(rename = "emailAddress")]
    email_address: Option<MsEmailAddress>,
}

#[derive(Deserialize)]
struct MsEmailAddress {
    name: Option<String>,
    address: Option<String>,
}

pub async fn fetch_microsoft_teams_events(
    db: &Database,
    start_iso: &str,
    end_iso: &str,
) -> Result<Vec<CalendarEvent>, String> {
    let access_token = match ensure_valid_access_token(db, "microsoft").await {
        Ok(t) => t,
        Err(_) => return Ok(Vec::new()),
    };

    let client = Client::new();
    let start_dt = format!("{start_iso}T00:00:00Z");
    let end_dt = format!("{end_iso}T23:59:59Z");
    let initial_url = format!(
        "https://graph.microsoft.com/v1.0/me/calendarView?startDateTime={}&endDateTime={}&$top=250&$orderby=start/dateTime",
        url::form_urlencoded::byte_serialize(start_dt.as_bytes()).collect::<String>(),
        url::form_urlencoded::byte_serialize(end_dt.as_bytes()).collect::<String>()
    );

    let mut events = Vec::new();
    let mut next_url: Option<String> = Some(initial_url);
    let mut page_count: u8 = 0;

    while let Some(url) = next_url {
        let res = client
            .get(&url)
            .bearer_auth(&access_token)
            .header("Prefer", "outlook.timezone=\"Europe/Rome\"")
            .send()
            .await
            .map_err(|e| format!("Errore lettura Microsoft Teams Calendar: {e}"))?;

        if !res.status().is_success() {
            break;
        }

        let parsed: MsCalendarResponse = match res.json().await {
            Ok(p) => p,
            Err(_) => break,
        };
        for item in parsed.value.unwrap_or_default() {
            if item.is_cancelled == Some(true) {
                continue;
            }
            let start_str = item
                .start
                .as_ref()
                .and_then(|s| s.date_time.as_deref())
                .unwrap_or("");
            let end_str = item
                .end
                .as_ref()
                .and_then(|e| e.date_time.as_deref())
                .unwrap_or("");
            let date_iso = start_str.get(0..10).unwrap_or("").to_string();
            if date_iso.is_empty() {
                continue;
            }
            let start_time = start_str.get(11..16).unwrap_or("09:00").to_string();
            let end_time = end_str.get(11..16).unwrap_or("10:00").to_string();
            let mut attendees = Vec::new();
            let mut optional_attendees = Vec::new();
            for a in item.attendees.unwrap_or_default() {
                let is_opt = a.attendee_type.as_deref() == Some("optional");
                if let Some(label) = a.email_address.and_then(|ea| ea.name.or(ea.address)) {
                    if is_opt {
                        optional_attendees.push(label);
                    } else {
                        attendees.push(label);
                    }
                }
            }

            let ms_org = item
                .organizer
                .and_then(|o| o.email_address)
                .and_then(|ea| ea.name.or(ea.address));
            events.push(CalendarEvent {
                id: format!("teams_{}", item.id),
                provider: "teams".to_string(),
                title: item.subject.unwrap_or_else(|| "(Senza titolo)".to_string()),
                date_iso,
                start_time,
                end_time,
                join_url: item.online_meeting.and_then(|m| m.join_url),
                organizer: ms_org,
                attendees,
                optional_attendees,
                calendar_id: Some("ms_teams".to_string()),
                calendar_name: Some("Microsoft Teams".to_string()),
                calendar_color: Some(OFFICIAL_TEAMS_COLOR.to_string()),
            });
        }

        next_url = parsed.next_link.filter(|s| !s.is_empty());
        page_count += 1;
        if page_count >= 20 {
            break;
        }
    }

    Ok(events)
}
