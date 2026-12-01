import { invoke } from '@tauri-apps/api/core';
import { format } from 'date-fns';
import type { AuthStatus, CalendarEvent, Note, OAuthConfig, Section, SyncResult } from '../types';
import {
  clearStoredWebToken,
  getStoredWebToken,
  webFetchCalendarEvents,
  webLoginGoogle,
  webLoginMicrosoft,
  webSyncGoogleDrive,
} from './webOAuth';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const LS_SECTIONS = 'giorno_sections_v1';
const LS_NOTES = 'giorno_notes_v1';
const LS_OAUTH_CFG = 'giorno_oauth_cfg_v1';
const LS_PURGED = 'giorno_purged_ids_v1';

interface PurgedIdsStore {
  sections: string[];
  notes: string[];
}

function readPurgedIds(): PurgedIdsStore {
  try {
    const raw = localStorage.getItem(LS_PURGED);
    if (!raw) return { sections: [], notes: [] };
    const parsed = JSON.parse(raw) as Partial<PurgedIdsStore>;
    return {
      sections: Array.isArray(parsed.sections) ? parsed.sections : [],
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
    };
  } catch {
    return { sections: [], notes: [] };
  }
}

function writePurgedIds(store: PurgedIdsStore): void {
  localStorage.setItem(LS_PURGED, JSON.stringify(store));
}

function recordPurgedIds(sectionIds: string[], noteIds: string[]): void {
  if (sectionIds.length === 0 && noteIds.length === 0) return;
  const cur = readPurgedIds();
  const next: PurgedIdsStore = {
    sections: Array.from(new Set([...cur.sections, ...sectionIds])),
    notes: Array.from(new Set([...cur.notes, ...noteIds])),
  };
  writePurgedIds(next);
}

function todayIso(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

function getDefaultBrowserSeed(): { sections: Section[]; notes: Note[] } {
  const now = new Date().toISOString();
  const today = todayIso();
  const sections: Section[] = [
    {
      id: 'giornata',
      name: 'Giornata',
      color: 'sage',
      isDefault: true,
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'progetto-alpha',
      name: 'Progetto Alpha',
      color: 'blue',
      isDefault: false,
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'clienti',
      name: 'Clienti',
      color: 'terracotta',
      isDefault: false,
      sortOrder: 2,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const notes: Note[] = [
    {
      id: 'note-welcome-teams',
      sectionId: 'giornata',
      dateIso: today,
      title: 'Benvenuto in Giorno',
      contentHtml:
        '<p><strong>La tua giornata lavorativa in ordine</strong></p><p>Usa la barra qui sopra per formattare il testo in <strong>grassetto</strong>, <em>corsivo</em>, <u>sottolineato</u> o <s>barrato</s>.</p><p><strong>Primi passi</strong></p><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked="checked"><span></span></label><div><p>Installa Giorno come app desktop da Edge o Chrome</p></div></li><li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>Collega Google Drive &amp; Calendar dalle Impostazioni</p></div></li><li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>Crea la tua prima sezione personalizzata</p></div></li></ul>',
      linkedEvent: null,
      createdAt: now,
      updatedAt: now,
    },
  ];
  return { sections, notes };
}

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

function isExpiredTrashItem(item: { deleted?: boolean; deletedAt?: string | null; updatedAt: string }): boolean {
  if (!item.deleted) return false;
  const ts = Date.parse(item.deletedAt || item.updatedAt);
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts >= TRASH_RETENTION_MS;
}

export const backend = {
  getPurgedIds(): PurgedIdsStore {
    return readPurgedIds();
  },

  async purgeExpiredTrash(): Promise<boolean> {
    if (isTauriRuntime()) return false;
    let changed = false;
    const purgedSecIds: string[] = [];
    const purgedNoteIds: string[] = [];

    const rawSec = localStorage.getItem(LS_SECTIONS);
    if (rawSec) {
      const secs = JSON.parse(rawSec) as Section[];
      const kept: Section[] = [];
      for (const s of secs) {
        if (isExpiredTrashItem(s)) purgedSecIds.push(s.id);
        else kept.push(s);
      }
      if (kept.length !== secs.length) {
        localStorage.setItem(LS_SECTIONS, JSON.stringify(kept));
        changed = true;
      }
    }

    const rawNotes = localStorage.getItem(LS_NOTES);
    if (rawNotes) {
      const notes = JSON.parse(rawNotes) as Note[];
      const kept: Note[] = [];
      for (const n of notes) {
        if (isExpiredTrashItem(n)) purgedNoteIds.push(n.id);
        else kept.push(n);
      }
      if (kept.length !== notes.length) {
        localStorage.setItem(LS_NOTES, JSON.stringify(kept));
        changed = true;
      }
    }
    recordPurgedIds(purgedSecIds, purgedNoteIds);
    return changed;
  },

  async listAllSections(): Promise<Section[]> {
    if (isTauriRuntime()) {
      return invoke<Section[]>('list_sections');
    }
    const raw = localStorage.getItem(LS_SECTIONS);
    if (raw) {
      return JSON.parse(raw) as Section[];
    }
    const seed = getDefaultBrowserSeed();
    localStorage.setItem(LS_SECTIONS, JSON.stringify(seed.sections));
    if (!localStorage.getItem(LS_NOTES)) {
      localStorage.setItem(LS_NOTES, JSON.stringify(seed.notes));
    }
    return seed.sections;
  },

  async listSections(): Promise<Section[]> {
    const all = await this.listAllSections();
    return all.filter((s) => !s.deleted);
  },

  async upsertSection(section: Section): Promise<Section> {
    if (isTauriRuntime()) {
      return invoke<Section>('upsert_section', { section });
    }
    const raw = localStorage.getItem(LS_SECTIONS);
    const list: Section[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex((s) => s.id === section.id);
    if (idx >= 0) list[idx] = section;
    else list.push(section);
    localStorage.setItem(LS_SECTIONS, JSON.stringify(list));
    return section;
  },

  async saveSectionsOrder(orderedSections: Section[]): Promise<void> {
    if (isTauriRuntime()) {
      await Promise.all(
        orderedSections.map((section) => invoke<Section>('upsert_section', { section }))
      );
      return;
    }
    const raw = localStorage.getItem(LS_SECTIONS);
    const list: Section[] = raw ? JSON.parse(raw) : [];
    const updatedById = new Map(orderedSections.map((s) => [s.id, s]));
    const nextList = list.map((s) => updatedById.get(s.id) || s);
    localStorage.setItem(LS_SECTIONS, JSON.stringify(nextList));
  },

  async deleteSection(sectionId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('delete_section', { sectionId });
    }
    const now = new Date().toISOString();
    const rawSec = localStorage.getItem(LS_SECTIONS);
    const secList: Section[] = rawSec ? JSON.parse(rawSec) : [];
    const updatedSec = secList.map((s) =>
      s.id === sectionId ? { ...s, deleted: true, deletedAt: now, updatedAt: now } : s
    );
    localStorage.setItem(LS_SECTIONS, JSON.stringify(updatedSec));

    const rawNotes = localStorage.getItem(LS_NOTES);
    const noteList: Note[] = rawNotes ? JSON.parse(rawNotes) : [];
    const updatedNotes = noteList.map((n) =>
      n.sectionId === sectionId && !n.deleted
        ? { ...n, deleted: true, deletedAt: now, updatedAt: now }
        : n
    );
    localStorage.setItem(LS_NOTES, JSON.stringify(updatedNotes));
  },

  async restoreSection(sectionId: string): Promise<void> {
    const now = new Date().toISOString();
    if (isTauriRuntime()) {
      const all = await this.listAllSections();
      const target = all.find((s) => s.id === sectionId);
      if (target) {
        await invoke('upsert_section', {
          section: { ...target, deleted: false, deletedAt: null, updatedAt: now },
        });
      }
      return;
    }
    const rawSec = localStorage.getItem(LS_SECTIONS);
    const secList: Section[] = rawSec ? JSON.parse(rawSec) : [];
    const targetSec = secList.find((s) => s.id === sectionId);
    const targetDeletedAt = targetSec?.deletedAt;

    const updatedSec = secList.map((s) =>
      s.id === sectionId ? { ...s, deleted: false, deletedAt: null, updatedAt: now } : s
    );
    localStorage.setItem(LS_SECTIONS, JSON.stringify(updatedSec));

    // Also restore notes that were trashed together with this section
    const rawNotes = localStorage.getItem(LS_NOTES);
    const noteList: Note[] = rawNotes ? JSON.parse(rawNotes) : [];
    const updatedNotes = noteList.map((n) =>
      n.sectionId === sectionId && n.deleted && (!targetDeletedAt || n.deletedAt === targetDeletedAt)
        ? { ...n, deleted: false, deletedAt: null, updatedAt: now }
        : n
    );
    localStorage.setItem(LS_NOTES, JSON.stringify(updatedNotes));
  },

  async permanentlyDeleteSection(sectionId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('delete_section', { sectionId });
    }
    const rawSec = localStorage.getItem(LS_SECTIONS);
    const secList: Section[] = rawSec ? JSON.parse(rawSec) : [];
    localStorage.setItem(
      LS_SECTIONS,
      JSON.stringify(secList.filter((s) => s.id !== sectionId))
    );
    const rawNotes = localStorage.getItem(LS_NOTES);
    const noteList: Note[] = rawNotes ? JSON.parse(rawNotes) : [];
    const removedNoteIds = noteList.filter((n) => n.sectionId === sectionId).map((n) => n.id);
    localStorage.setItem(
      LS_NOTES,
      JSON.stringify(noteList.filter((n) => n.sectionId !== sectionId))
    );
    recordPurgedIds([sectionId], removedNoteIds);
  },

  async listAllNotes(): Promise<Note[]> {
    if (isTauriRuntime()) {
      return invoke<Note[]>('list_notes');
    }
    const raw = localStorage.getItem(LS_NOTES);
    if (raw) {
      return JSON.parse(raw) as Note[];
    }
    const seed = getDefaultBrowserSeed();
    localStorage.setItem(LS_NOTES, JSON.stringify(seed.notes));
    return seed.notes;
  },

  async listNotes(): Promise<Note[]> {
    const all = await this.listAllNotes();
    return all.filter((n) => !n.deleted);
  },

  async upsertNote(note: Note): Promise<Note> {
    if (isTauriRuntime()) {
      return invoke<Note>('upsert_note', { note });
    }
    const raw = localStorage.getItem(LS_NOTES);
    const list: Note[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex((n) => n.id === note.id);
    if (idx >= 0) list[idx] = note;
    else list.unshift(note);
    localStorage.setItem(LS_NOTES, JSON.stringify(list));
    return note;
  },

  async deleteNote(noteId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('delete_note', { noteId });
    }
    const raw = localStorage.getItem(LS_NOTES);
    const list: Note[] = raw ? JSON.parse(raw) : [];
    const now = new Date().toISOString();
    const updated = list.map((n) =>
      n.id === noteId ? { ...n, deleted: true, deletedAt: now, updatedAt: now } : n
    );
    localStorage.setItem(LS_NOTES, JSON.stringify(updated));
  },

  async restoreNote(noteId: string): Promise<void> {
    const now = new Date().toISOString();
    if (isTauriRuntime()) return;
    const rawSec = localStorage.getItem(LS_SECTIONS);
    const activeSecIds = new Set(
      (rawSec ? (JSON.parse(rawSec) as Section[]) : [])
        .filter((s) => !s.deleted)
        .map((s) => s.id)
    );
    const rawNotes = localStorage.getItem(LS_NOTES);
    const list: Note[] = rawNotes ? JSON.parse(rawNotes) : [];
    const updated = list.map((n) => {
      if (n.id !== noteId) return n;
      const targetSectionId = activeSecIds.has(n.sectionId) ? n.sectionId : 'giornata';
      return {
        ...n,
        sectionId: targetSectionId,
        deleted: false,
        deletedAt: null,
        updatedAt: now,
      };
    });
    localStorage.setItem(LS_NOTES, JSON.stringify(updated));
  },

  async permanentlyDeleteNote(noteId: string): Promise<void> {
    if (isTauriRuntime()) return;
    const rawNotes = localStorage.getItem(LS_NOTES);
    const list: Note[] = rawNotes ? JSON.parse(rawNotes) : [];
    localStorage.setItem(LS_NOTES, JSON.stringify(list.filter((n) => n.id !== noteId)));
    recordPurgedIds([], [noteId]);
  },

  async emptyTrash(): Promise<void> {
    if (isTauriRuntime()) return;
    const purgedSecIds: string[] = [];
    const purgedNoteIds: string[] = [];

    const rawSec = localStorage.getItem(LS_SECTIONS);
    if (rawSec) {
      const secs = JSON.parse(rawSec) as Section[];
      const kept: Section[] = [];
      for (const s of secs) {
        if (s.deleted) purgedSecIds.push(s.id);
        else kept.push(s);
      }
      localStorage.setItem(LS_SECTIONS, JSON.stringify(kept));
    }
    const rawNotes = localStorage.getItem(LS_NOTES);
    if (rawNotes) {
      const notes = JSON.parse(rawNotes) as Note[];
      const kept: Note[] = [];
      for (const n of notes) {
        if (n.deleted) purgedNoteIds.push(n.id);
        else kept.push(n);
      }
      localStorage.setItem(LS_NOTES, JSON.stringify(kept));
    }
    recordPurgedIds(purgedSecIds, purgedNoteIds);
  },

  async getOAuthConfig(): Promise<OAuthConfig> {
    const defaultGoogleClientId =
      '852899967093-mkg8e8c9cghp464gi7jf1uavuvqq2eh6.apps.googleusercontent.com';
    if (isTauriRuntime()) {
      const cfg = await invoke<OAuthConfig>('get_oauth_config');
      return {
        ...cfg,
        googleClientId: cfg.googleClientId || defaultGoogleClientId,
      };
    }
    const raw = localStorage.getItem(LS_OAUTH_CFG);
    if (raw) {
      const parsed = JSON.parse(raw) as OAuthConfig;
      return {
        ...parsed,
        googleClientId: parsed.googleClientId || defaultGoogleClientId,
      };
    }
    return {
      googleClientId: defaultGoogleClientId,
      googleClientSecret: '',
      microsoftClientId: '',
    };
  },

  async saveOAuthConfig(config: OAuthConfig): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('save_oauth_config', { config });
    }
    localStorage.setItem(LS_OAUTH_CFG, JSON.stringify(config));
  },

  async getAuthStatus(): Promise<AuthStatus> {
    if (isTauriRuntime()) {
      return invoke<AuthStatus>('get_auth_status');
    }
    const gTok = getStoredWebToken('google');
    const mTok = getStoredWebToken('microsoft');
    return {
      google: gTok
        ? { connected: true, email: gTok.email, name: gTok.name, avatarUrl: gTok.avatarUrl }
        : { connected: false, email: null, name: null, avatarUrl: null },
      microsoft: mTok
        ? { connected: true, email: mTok.email, name: mTok.name, avatarUrl: mTok.avatarUrl }
        : { connected: false, email: null, name: null, avatarUrl: null },
    };
  },

  async loginGoogle(): Promise<AuthStatus> {
    if (isTauriRuntime()) {
      return invoke<AuthStatus>('login_google');
    }
    const cfg = await this.getOAuthConfig();
    await webLoginGoogle(cfg.googleClientId);
    return this.getAuthStatus();
  },

  async loginMicrosoft(): Promise<AuthStatus> {
    if (isTauriRuntime()) {
      return invoke<AuthStatus>('login_microsoft');
    }
    const cfg = await this.getOAuthConfig();
    await webLoginMicrosoft(cfg.microsoftClientId);
    return this.getAuthStatus();
  },

  async logoutProvider(provider: 'google' | 'microsoft'): Promise<AuthStatus> {
    if (isTauriRuntime()) {
      return invoke<AuthStatus>('logout_provider', { provider });
    }
    clearStoredWebToken(provider);
    return this.getAuthStatus();
  },

  async syncGoogleDrive(): Promise<SyncResult> {
    if (isTauriRuntime()) {
      return invoke<SyncResult>('sync_google_drive');
    }
    const readFresh = () => {
      const rawSec = localStorage.getItem(LS_SECTIONS);
      const rawNotes = localStorage.getItem(LS_NOTES);
      const purged = readPurgedIds();
      return {
        sections: rawSec ? (JSON.parse(rawSec) as Section[]) : [],
        notes: rawNotes ? (JSON.parse(rawNotes) as Note[]) : [],
        purgedSectionIds: purged.sections,
        purgedNoteIds: purged.notes,
      };
    };
    const {
      result,
      sections: mergedSec,
      notes: mergedNotes,
      purgedSectionIds,
      purgedNoteIds,
    } = await webSyncGoogleDrive(readFresh);
    localStorage.setItem(LS_SECTIONS, JSON.stringify(mergedSec));
    localStorage.setItem(LS_NOTES, JSON.stringify(mergedNotes));
    writePurgedIds({ sections: purgedSectionIds, notes: purgedNoteIds });
    return result;
  },

  async fetchCalendarEvents(startIso: string, endIso: string): Promise<CalendarEvent[]> {
    if (isTauriRuntime()) {
      return invoke<CalendarEvent[]>('fetch_calendar_events', { startIso, endIso });
    }
    return webFetchCalendarEvents(startIso, endIso);
  },
};
