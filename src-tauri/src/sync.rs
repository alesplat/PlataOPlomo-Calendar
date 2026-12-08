use crate::db::Database;
use crate::models::{CalendarEvent, SyncResult, SyncSnapshot};
use crate::oauth::ensure_valid_access_token;
use reqwest::Client;
use serde::Deserialize;
use serde_json::json;

const DRIVE_SYNC_FILENAME: &str = "giorno-sync.json";

#[derive(Deserialize)]
struct DriveFileList {
    files: Vec<DriveFileEntry>,
}

#[derive(Deserialize)]
struct DriveFileEntry {
    id: String,
}

/// Syncs local SQLite sections & notes with Google Drive (`appDataFolder/giorno-sync.json`).
pub async fn sync_with_google_drive(db: &Database) -> Result<SyncResult, String> {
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
        let err = list_res.text().await.unwrap_or_default();
        return Err(format!("Errore ricerca file su Google Drive: {err}"));
    }

    let list: DriveFileList = list_res.json().await.map_err(|e| e.to_string())?;
    let existing_id = list.files.first().map(|f| f.id.clone());
    let duplicate_ids: Vec<String> = list.files.iter().skip(1).map(|f| f.id.clone()).collect();

    // 2. Download and merge all existing remote sync files into local SQLite so zero data is lost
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
struct GCalResponse {
    items: Option<Vec<GCalItem>>,
}

#[derive(Deserialize)]
struct GCalItem {
    id: String,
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

fn extract_date_and_time(dt: Option<&GCalDateTime>) -> (String, String) {
    if let Some(d) = dt {
        if let Some(ref iso) = d.date_time {
            let date_part = iso.get(0..10).unwrap_or("").to_string();
            let time_part = iso.get(11..16).unwrap_or("09:00").to_string();
            return (date_part, time_part);
        }
        if let Some(ref date_only) = d.date {
            return (date_only.clone(), "Tutto il giorno".to_string());
        }
    }
    (String::new(), "09:00".to_string())
}

pub async fn fetch_google_calendar_events(
    db: &Database,
    start_iso: &str,
    end_iso: &str,
) -> Result<Vec<CalendarEvent>, String> {
    let access_token = match ensure_valid_access_token(db, "google").await {
        Ok(t) => t,
        Err(_) => return Ok(Vec::new()),
    };

    let client = Client::new();
    let time_min = format!("{start_iso}T00:00:00Z");
    let time_max = format!("{end_iso}T23:59:59Z");

    let res = client
        .get("https://www.googleapis.com/calendar/v3/calendars/primary/events")
        .bearer_auth(&access_token)
        .query(&[
            ("timeMin", time_min.as_str()),
            ("timeMax", time_max.as_str()),
            ("singleEvents", "true"),
            ("orderBy", "startTime"),
            ("maxResults", "250"),
        ])
        .send()
        .await
        .map_err(|e| format!("Errore lettura Google Calendar: {e}"))?;

    if !res.status().is_success() {
        let err = res.text().await.unwrap_or_default();
        return Err(format!("Errore API Google Calendar: {err}"));
    }

    let parsed: GCalResponse = res.json().await.map_err(|e| e.to_string())?;
    let mut events = Vec::new();
    for item in parsed.items.unwrap_or_default() {
        let (date_iso, start_time) = extract_date_and_time(item.start.as_ref());
        let (_, end_time) = extract_date_and_time(item.end.as_ref());
        if date_iso.is_empty() {
            continue;
        }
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
            id: format!("gcal_{}", item.id),
            provider: "google".to_string(),
            title: item.summary.unwrap_or_else(|| "(Senza titolo)".to_string()),
            date_iso,
            start_time,
            end_time,
            join_url: item.hangout_link,
            organizer: desc_org.or(native_org),
            attendees,
            optional_attendees,
        });
    }
    Ok(events)
}

#[derive(Deserialize)]
struct MsCalendarResponse {
    value: Option<Vec<MsEventItem>>,
}

#[derive(Deserialize)]
struct MsEventItem {
    id: String,
    subject: Option<String>,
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

    let res = client
        .get("https://graph.microsoft.com/v1.0/me/calendarView")
        .bearer_auth(&access_token)
        .header("Prefer", "outlook.timezone=\"Europe/Rome\"")
        .query(&[
            ("startDateTime", start_dt.as_str()),
            ("endDateTime", end_dt.as_str()),
            ("$top", "250"),
            ("$orderby", "start/dateTime"),
        ])
        .send()
        .await
        .map_err(|e| format!("Errore lettura Microsoft Teams Calendar: {e}"))?;

    if !res.status().is_success() {
        let err = res.text().await.unwrap_or_default();
        return Err(format!("Errore API Microsoft Graph: {err}"));
    }

    let parsed: MsCalendarResponse = res.json().await.map_err(|e| e.to_string())?;
    let mut events = Vec::new();
    for item in parsed.value.unwrap_or_default() {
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
        });
    }

    Ok(events)
}
