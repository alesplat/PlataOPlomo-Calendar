use crate::models::{AuthStatus, CalendarEvent, Note, OAuthConfig, ProviderAccount, Section, StoredToken, SyncSnapshot};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::PathBuf;
use std::sync::Mutex;

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(db_path: PathBuf) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        db.seed_default_section()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS sections (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                color TEXT NOT NULL,
                is_default INTEGER NOT NULL DEFAULT 0,
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS notes (
                id TEXT PRIMARY KEY,
                section_id TEXT NOT NULL,
                date_iso TEXT NOT NULL,
                title TEXT NOT NULL,
                content_html TEXT NOT NULL,
                linked_event_json TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY(section_id) REFERENCES sections(id)
            );
            CREATE INDEX IF NOT EXISTS idx_notes_section_date ON notes(section_id, date_iso);

            CREATE TABLE IF NOT EXISTS oauth_tokens (
                provider TEXT PRIMARY KEY,
                access_token TEXT NOT NULL,
                refresh_token TEXT,
                expires_at INTEGER NOT NULL,
                user_email TEXT,
                user_name TEXT,
                user_avatar TEXT
            );

            CREATE TABLE IF NOT EXISTS oauth_config (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            ",
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    fn seed_default_section(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM sections", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        if count == 0 {
            let now = Utc::now().to_rfc3339();
            conn.execute(
                "INSERT INTO sections (id, name, color, is_default, sort_order, created_at, updated_at)
                 VALUES (?1, ?2, ?3, 1, 0, ?4, ?4)",
                params!["giornata", "Giornata", "sage", now],
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn list_sections(&self) -> Result<Vec<Section>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, color, is_default, sort_order, created_at, updated_at
                 FROM sections ORDER BY is_default DESC, sort_order ASC, created_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(Section {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    color: row.get(2)?,
                    is_default: row.get::<_, i64>(3)? != 0,
                    sort_order: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut sections = Vec::new();
        for r in rows {
            sections.push(r.map_err(|e| e.to_string())?);
        }
        Ok(sections)
    }

    pub fn upsert_section(&self, section: &Section) -> Result<Section, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO sections (id, name, color, is_default, sort_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               color = excluded.color,
               sort_order = excluded.sort_order,
               updated_at = excluded.updated_at",
            params![
                section.id,
                section.name,
                section.color,
                if section.is_default { 1 } else { 0 },
                section.sort_order,
                section.created_at,
                section.updated_at
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(section.clone())
    }

    pub fn delete_section(&self, section_id: &str) -> Result<(), String> {
        if section_id == "giornata" {
            return Err("Non è possibile eliminare la sezione predefinita Giornata".to_string());
        }
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE notes SET deleted = 1, updated_at = ?1 WHERE section_id = ?2",
            params![now, section_id],
        )
        .map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM sections WHERE id = ?1", params![section_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_notes(&self, include_deleted: bool) -> Result<Vec<Note>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let sql = if include_deleted {
            "SELECT id, section_id, date_iso, title, content_html, linked_event_json, created_at, updated_at, deleted
             FROM notes ORDER BY date_iso DESC, updated_at DESC"
        } else {
            "SELECT id, section_id, date_iso, title, content_html, linked_event_json, created_at, updated_at, deleted
             FROM notes WHERE deleted = 0 ORDER BY date_iso DESC, updated_at DESC"
        };
        let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                let linked_json: Option<String> = row.get(5)?;
                let linked_event: Option<CalendarEvent> = linked_json
                    .as_deref()
                    .and_then(|j| serde_json::from_str(j).ok());
                Ok(Note {
                    id: row.get(0)?,
                    section_id: row.get(1)?,
                    date_iso: row.get(2)?,
                    title: row.get(3)?,
                    content_html: row.get(4)?,
                    linked_event,
                    created_at: row.get(6)?,
                    updated_at: row.get(7)?,
                    deleted: row.get::<_, i64>(8)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut notes = Vec::new();
        for r in rows {
            notes.push(r.map_err(|e| e.to_string())?);
        }
        Ok(notes)
    }

    pub fn upsert_note(&self, note: &Note) -> Result<Note, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let linked_json = note
            .linked_event
            .as_ref()
            .and_then(|ev| serde_json::to_string(ev).ok());
        conn.execute(
            "INSERT INTO notes (id, section_id, date_iso, title, content_html, linked_event_json, created_at, updated_at, deleted)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
               section_id = excluded.section_id,
               date_iso = excluded.date_iso,
               title = excluded.title,
               content_html = excluded.content_html,
               linked_event_json = excluded.linked_event_json,
               updated_at = excluded.updated_at,
               deleted = excluded.deleted",
            params![
                note.id,
                note.section_id,
                note.date_iso,
                note.title,
                note.content_html,
                linked_json,
                note.created_at,
                note.updated_at,
                if note.deleted { 1 } else { 0 }
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(note.clone())
    }

    pub fn soft_delete_note(&self, note_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE notes SET deleted = 1, updated_at = ?1 WHERE id = ?2",
            params![now, note_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn save_oauth_config(&self, cfg: &OAuthConfig) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let pairs = [
            ("google_client_id", cfg.google_client_id.trim()),
            ("google_client_secret", cfg.google_client_secret.trim()),
            ("microsoft_client_id", cfg.microsoft_client_id.trim()),
        ];
        for (k, v) in pairs {
            conn.execute(
                "INSERT INTO oauth_config (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![k, v],
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn load_oauth_config(&self) -> Result<OAuthConfig, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut cfg = OAuthConfig::default();
        let mut stmt = conn
            .prepare("SELECT key, value FROM oauth_config")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for r in rows {
            let (k, v) = r.map_err(|e| e.to_string())?;
            match k.as_str() {
                "google_client_id" => cfg.google_client_id = v,
                "google_client_secret" => cfg.google_client_secret = v,
                "microsoft_client_id" => cfg.microsoft_client_id = v,
                _ => {}
            }
        }
        Ok(cfg)
    }

    pub fn save_token(&self, token: &StoredToken) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO oauth_tokens (provider, access_token, refresh_token, expires_at, user_email, user_name, user_avatar)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(provider) DO UPDATE SET
               access_token = excluded.access_token,
               refresh_token = COALESCE(excluded.refresh_token, oauth_tokens.refresh_token),
               expires_at = excluded.expires_at,
               user_email = COALESCE(excluded.user_email, oauth_tokens.user_email),
               user_name = COALESCE(excluded.user_name, oauth_tokens.user_name),
               user_avatar = COALESCE(excluded.user_avatar, oauth_tokens.user_avatar)",
            params![
                token.provider,
                token.access_token,
                token.refresh_token,
                token.expires_at,
                token.user_email,
                token.user_name,
                token.user_avatar
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_token(&self, provider: &str) -> Result<Option<StoredToken>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.query_row(
            "SELECT provider, access_token, refresh_token, expires_at, user_email, user_name, user_avatar
             FROM oauth_tokens WHERE provider = ?1",
            params![provider],
            |row| {
                Ok(StoredToken {
                    provider: row.get(0)?,
                    access_token: row.get(1)?,
                    refresh_token: row.get(2)?,
                    expires_at: row.get(3)?,
                    user_email: row.get(4)?,
                    user_name: row.get(5)?,
                    user_avatar: row.get(6)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())
    }

    pub fn delete_token(&self, provider: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM oauth_tokens WHERE provider = ?1", params![provider])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_auth_status(&self) -> Result<AuthStatus, String> {
        let google_tok = self.get_token("google")?;
        let ms_tok = self.get_token("microsoft")?;
        Ok(AuthStatus {
            google: match google_tok {
                Some(t) => ProviderAccount {
                    connected: true,
                    email: t.user_email,
                    name: t.user_name,
                    avatar_url: t.user_avatar,
                },
                None => ProviderAccount {
                    connected: false,
                    email: None,
                    name: None,
                    avatar_url: None,
                },
            },
            microsoft: match ms_tok {
                Some(t) => ProviderAccount {
                    connected: true,
                    email: t.user_email,
                    name: t.user_name,
                    avatar_url: t.user_avatar,
                },
                None => ProviderAccount {
                    connected: false,
                    email: None,
                    name: None,
                    avatar_url: None,
                },
            },
        })
    }

    pub fn build_snapshot(&self) -> Result<SyncSnapshot, String> {
        let sections = self.list_sections()?;
        let notes = self.list_notes(true)?;
        Ok(SyncSnapshot {
            version: 1,
            synced_at: Utc::now().to_rfc3339(),
            sections,
            notes,
        })
    }

    /// Merges a remote Google Drive snapshot into local SQLite using last-write-wins by updated_at.
    pub fn merge_remote_snapshot(&self, remote: &SyncSnapshot) -> Result<SyncSnapshot, String> {
        let local_sections = self.list_sections()?;
        let mut sec_map: std::collections::HashMap<String, Section> = local_sections
            .into_iter()
            .map(|s| (s.id.clone(), s))
            .collect();

        for r_sec in &remote.sections {
            match sec_map.get(&r_sec.id) {
                Some(l_sec) if l_sec.updated_at >= r_sec.updated_at => {}
                _ => {
                    self.upsert_section(r_sec)?;
                    sec_map.insert(r_sec.id.clone(), r_sec.clone());
                }
            }
        }

        let local_notes = self.list_notes(true)?;
        let mut note_map: std::collections::HashMap<String, Note> = local_notes
            .into_iter()
            .map(|n| (n.id.clone(), n))
            .collect();

        for r_note in &remote.notes {
            match note_map.get(&r_note.id) {
                Some(l_note) if l_note.updated_at >= r_note.updated_at => {}
                _ => {
                    self.upsert_note(r_note)?;
                    note_map.insert(r_note.id.clone(), r_note.clone());
                }
            }
        }

        self.build_snapshot()
    }
}
