import { invoke } from '@tauri-apps/api/core';
import { format } from 'date-fns';
import type { AuthStatus, CalendarEvent, Note, OAuthConfig, Section, SyncResult } from '../types';
import {
  clearStoredWebToken,
  ensureFreshGoogleToken,
  getStoredWebSession,
  mergeByUpdatedAt,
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

let lastIssuedTimestampMs = 0;

/**
 * Generates a strictly monotonic ISO-8601 UTC timestamp guaranteed to be greater than
 * Date.now(), any previously issued local timestamp, and any existing item timestamps.
 * Prevents cross-device clock skew or same-millisecond edits from ever reverting content.
 */
export function nextUpdatedAt(...previousIsos: Array<string | null | undefined>): string {
  let candidate = Math.max(Date.now(), lastIssuedTimestampMs + 1);
  for (const iso of previousIsos) {
    if (!iso) continue;
    const parsed = Date.parse(iso);
    if (!Number.isNaN(parsed) && parsed >= candidate) {
      candidate = parsed + 1;
    }
  }
  lastIssuedTimestampMs = candidate;
  return new Date(candidate).toISOString();
}

export interface PurgedIdsStore {
  sections: string[];
  notes: string[];
}

function todayIso(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

const DEFAULT_SEED_EPOCH = '1970-01-01T00:00:00.000Z';

function getDefaultBrowserSeed(): { sections: Section[]; notes: Note[] } {
  const now = nextUpdatedAt();
  const today = todayIso();
  const sections: Section[] = [
    {
      id: 'giornata',
      name: 'Giornata',
      color: 'slate',
      isDefault: true,
      sortOrder: 0,
      createdAt: DEFAULT_SEED_EPOCH,
      updatedAt: DEFAULT_SEED_EPOCH,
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

/* ==================== AUTHORITATIVE WEB STORE ==================== */
let memHydrated = false;
let memSections: Section[] = [];
let memNotes: Note[] = [];
let memPurged: PurgedIdsStore = { sections: [], notes: [] };
let localRevision = 0;

const storageListeners = new Set<() => void>();

export function onExternalStorageChange(listener: () => void): () => void {
  storageListeners.add(listener);
  return () => {
    storageListeners.delete(listener);
  };
}

function parseJsonArray<T>(raw: string | null): T[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : null;
  } catch {
    return null;
  }
}

function parsePurgedStore(raw: string | null): PurgedIdsStore {
  if (!raw) return { sections: [], notes: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<PurgedIdsStore>;
    return {
      sections: Array.isArray(parsed.sections)
        ? parsed.sections.filter((id) => id !== 'giornata')
        : [],
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
    };
  } catch {
    return { sections: [], notes: [] };
  }
}

function ensureDefaultGiornata(sections: Section[]): Section[] {
  const hasGiornata = sections.some((s) => s.isDefault || s.id === 'giornata');
  if (hasGiornata) {
    return sections.map((s) =>
      s.isDefault || s.id === 'giornata'
        ? {
            ...s,
            color: s.color || 'slate',
            isDefault: true,
            deleted: false,
            deletedAt: null,
          }
        : s
    );
  }
  return [
    {
      id: 'giornata',
      name: 'Giornata',
      color: 'slate',
      isDefault: true,
      sortOrder: 0,
      createdAt: DEFAULT_SEED_EPOCH,
      updatedAt: DEFAULT_SEED_EPOCH,
    },
    ...sections,
  ];
}

function sortNotesStable(list: Note[]): Note[] {
  return [...list].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)
  );
}

function hydrateWebStoreIfNeeded(): void {
  if (memHydrated || typeof window === 'undefined' || isTauriRuntime()) return;
  memHydrated = true;

  memPurged = parsePurgedStore(localStorage.getItem(LS_PURGED));

  const storedSections = parseJsonArray<Section>(localStorage.getItem(LS_SECTIONS));
  const storedNotes = parseJsonArray<Note>(localStorage.getItem(LS_NOTES));

  if (storedSections === null && storedNotes === null) {
    const seed = getDefaultBrowserSeed();
    memSections = ensureDefaultGiornata(seed.sections);
    memNotes = sortNotesStable(seed.notes);
    localStorage.setItem(LS_SECTIONS, JSON.stringify(memSections));
    localStorage.setItem(LS_NOTES, JSON.stringify(memNotes));
  } else {
    memSections = ensureDefaultGiornata(storedSections || []);
    memNotes = sortNotesStable(storedNotes || []);
    if (storedSections === null) {
      localStorage.setItem(LS_SECTIONS, JSON.stringify(memSections));
    }
    if (storedNotes === null) {
      localStorage.setItem(LS_NOTES, JSON.stringify(memNotes));
    }
  }

  // Keep multiple tabs/windows seamlessly synchronized without clobbering edits
  window.addEventListener('storage', (ev) => {
    if (ev.key !== LS_SECTIONS && ev.key !== LS_NOTES && ev.key !== LS_PURGED) return;
    const incomingPurged = parsePurgedStore(localStorage.getItem(LS_PURGED));
    memPurged = {
      sections: Array.from(new Set([...memPurged.sections, ...incomingPurged.sections])),
      notes: Array.from(new Set([...memPurged.notes, ...incomingPurged.notes])),
    };
    const purgedSec = new Set(memPurged.sections);
    const purgedNotes = new Set(memPurged.notes);

    const extSecs = parseJsonArray<Section>(localStorage.getItem(LS_SECTIONS));
    if (extSecs) {
      memSections = ensureDefaultGiornata(
        mergeByUpdatedAt(memSections, extSecs).filter((s) => !purgedSec.has(s.id))
      );
    }
    const extNotes = parseJsonArray<Note>(localStorage.getItem(LS_NOTES));
    if (extNotes) {
      memNotes = sortNotesStable(
        mergeByUpdatedAt(memNotes, extNotes).filter(
          (n) => !purgedNotes.has(n.id) && !purgedSec.has(n.sectionId)
        )
      );
    }
    storageListeners.forEach((cb) => cb());
  });
}

function flushSectionsToStorage(): void {
  localRevision += 1;
  localStorage.setItem(LS_SECTIONS, JSON.stringify(memSections));
}

function flushNotesToStorage(): void {
  localRevision += 1;
  localStorage.setItem(LS_NOTES, JSON.stringify(memNotes));
}

function flushPurgedToStorage(): void {
  localRevision += 1;
  localStorage.setItem(LS_PURGED, JSON.stringify(memPurged));
}

function recordPurgedIds(sectionIds: string[], noteIds: string[]): void {
  const validSecs = sectionIds.filter((id) => id && id !== 'giornata');
  const validNotes = noteIds.filter(Boolean);
  if (validSecs.length === 0 && validNotes.length === 0) return;
  memPurged = {
    sections: Array.from(new Set([...memPurged.sections, ...validSecs])),
    notes: Array.from(new Set([...memPurged.notes, ...validNotes])),
  };
  flushPurgedToStorage();
}

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

function isExpiredTrashItem(item: {
  deleted?: boolean;
  deletedAt?: string | null;
  updatedAt: string;
}): boolean {
  if (!item.deleted) return false;
  const ts = Date.parse(item.deletedAt || item.updatedAt);
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts >= TRASH_RETENTION_MS;
}

export interface ExtendedSyncResult extends SyncResult {
  dirtyDuringUpload?: boolean;
}

export const backend = {
  getPurgedIds(): PurgedIdsStore {
    hydrateWebStoreIfNeeded();
    return {
      sections: [...memPurged.sections],
      notes: [...memPurged.notes],
    };
  },

  async purgeExpiredTrash(): Promise<boolean> {
    if (isTauriRuntime()) {
      try {
        return await invoke<boolean>('purge_expired_trash');
      } catch {
        return false;
      }
    }
    hydrateWebStoreIfNeeded();
    let changed = false;
    const purgedSecIds: string[] = [];
    const purgedNoteIds: string[] = [];

    const keptSecs: Section[] = [];
    for (const s of memSections) {
      if (!s.isDefault && s.id !== 'giornata' && isExpiredTrashItem(s)) {
        purgedSecIds.push(s.id);
      } else {
        keptSecs.push(s);
      }
    }
    if (keptSecs.length !== memSections.length) {
      memSections = ensureDefaultGiornata(keptSecs);
      flushSectionsToStorage();
      changed = true;
    }

    const keptNotes: Note[] = [];
    for (const n of memNotes) {
      if (isExpiredTrashItem(n)) {
        purgedNoteIds.push(n.id);
      } else {
        keptNotes.push(n);
      }
    }
    if (keptNotes.length !== memNotes.length) {
      memNotes = sortNotesStable(keptNotes);
      flushNotesToStorage();
      changed = true;
    }

    recordPurgedIds(purgedSecIds, purgedNoteIds);
    return changed;
  },

  async listAllSections(): Promise<Section[]> {
    if (isTauriRuntime()) {
      return invoke<Section[]>('list_sections');
    }
    hydrateWebStoreIfNeeded();
    return memSections.map((s) => ({ ...s }));
  },

  async listSections(): Promise<Section[]> {
    const all = await this.listAllSections();
    return all.filter((s) => !s.deleted);
  },

  async upsertSection(section: Section): Promise<Section> {
    if (isTauriRuntime()) {
      return invoke<Section>('upsert_section', { section });
    }
    hydrateWebStoreIfNeeded();
    const idx = memSections.findIndex((s) => s.id === section.id);
    const updated: Section = {
      ...section,
      updatedAt: nextUpdatedAt(idx >= 0 ? memSections[idx].updatedAt : undefined, section.updatedAt),
    };
    if (idx >= 0) {
      memSections = memSections.map((s, i) => (i === idx ? updated : s));
    } else {
      memSections = [...memSections, updated];
    }
    memSections = ensureDefaultGiornata(memSections);
    flushSectionsToStorage();
    return updated;
  },

  async saveSectionsOrder(orderedSections: Section[]): Promise<void> {
    if (isTauriRuntime()) {
      await Promise.all(
        orderedSections.map((section) => invoke<Section>('upsert_section', { section }))
      );
      return;
    }
    hydrateWebStoreIfNeeded();
    const updatedById = new Map(orderedSections.map((s) => [s.id, s]));
    memSections = ensureDefaultGiornata(
      memSections.map((s) => {
        const incoming = updatedById.get(s.id);
        if (!incoming) return s;
        return {
          ...incoming,
          updatedAt: nextUpdatedAt(s.updatedAt, incoming.updatedAt),
        };
      })
    );
    flushSectionsToStorage();
  },

  async deleteSection(sectionId: string): Promise<void> {
    if (sectionId === 'giornata') return;
    if (isTauriRuntime()) {
      return invoke<void>('delete_section', { sectionId });
    }
    hydrateWebStoreIfNeeded();
    const now = nextUpdatedAt();
    memSections = memSections.map((s) =>
      s.id === sectionId && !s.isDefault
        ? {
            ...s,
            deleted: true,
            deletedAt: now,
            updatedAt: nextUpdatedAt(s.updatedAt, now),
          }
        : s
    );
    memNotes = memNotes.map((n) =>
      n.sectionId === sectionId && !n.deleted
        ? {
            ...n,
            deleted: true,
            deletedAt: now,
            updatedAt: nextUpdatedAt(n.updatedAt, now),
          }
        : n
    );
    flushSectionsToStorage();
    flushNotesToStorage();
  },

  async restoreSection(sectionId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('restore_section', { sectionId });
    }
    hydrateWebStoreIfNeeded();
    const targetSec = memSections.find((s) => s.id === sectionId);
    const targetDeletedAt = targetSec?.deletedAt;
    const now = nextUpdatedAt(targetSec?.updatedAt);

    memSections = memSections.map((s) =>
      s.id === sectionId
        ? {
            ...s,
            deleted: false,
            deletedAt: null,
            updatedAt: nextUpdatedAt(s.updatedAt, now),
          }
        : s
    );
    memNotes = memNotes.map((n) =>
      n.sectionId === sectionId &&
      n.deleted &&
      (!targetDeletedAt || n.deletedAt === targetDeletedAt)
        ? {
            ...n,
            deleted: false,
            deletedAt: null,
            updatedAt: nextUpdatedAt(n.updatedAt, now),
          }
        : n
    );
    flushSectionsToStorage();
    flushNotesToStorage();
  },

  async permanentlyDeleteSection(sectionId: string): Promise<void> {
    if (sectionId === 'giornata') return;
    if (isTauriRuntime()) {
      return invoke<void>('permanently_delete_section', { sectionId });
    }
    hydrateWebStoreIfNeeded();
    const removedNoteIds = memNotes
      .filter((n) => n.sectionId === sectionId)
      .map((n) => n.id);
    memSections = ensureDefaultGiornata(memSections.filter((s) => s.id !== sectionId));
    memNotes = memNotes.filter((n) => n.sectionId !== sectionId);
    flushSectionsToStorage();
    flushNotesToStorage();
    recordPurgedIds([sectionId], removedNoteIds);
  },

  async listAllNotes(): Promise<Note[]> {
    if (isTauriRuntime()) {
      return invoke<Note[]>('list_all_notes');
    }
    hydrateWebStoreIfNeeded();
    return memNotes.map((n) => ({ ...n }));
  },

  async listNotes(): Promise<Note[]> {
    const all = await this.listAllNotes();
    return all.filter((n) => !n.deleted);
  },

  async upsertNote(note: Note): Promise<Note> {
    if (isTauriRuntime()) {
      const existingList = await this.listAllNotes();
      const prev = existingList.find((n) => n.id === note.id);
      const safeNote: Note = {
        ...note,
        updatedAt: nextUpdatedAt(prev?.updatedAt, note.updatedAt),
      };
      return invoke<Note>('upsert_note', { note: safeNote });
    }
    hydrateWebStoreIfNeeded();
    const idx = memNotes.findIndex((n) => n.id === note.id);
    const safeNote: Note = {
      ...note,
      updatedAt: nextUpdatedAt(idx >= 0 ? memNotes[idx].updatedAt : undefined, note.updatedAt),
    };
    if (idx >= 0) {
      memNotes = memNotes.map((n, i) => (i === idx ? safeNote : n));
    } else {
      memNotes = sortNotesStable([safeNote, ...memNotes]);
    }
    flushNotesToStorage();
    return safeNote;
  },

  /**
   * Atomically patches specific fields of a single note without ever overwriting
   * concurrent edits to other fields. If the note belongs to a syncGroupId and
   * title or contentHtml changes, all active copies in the group are kept aligned.
   */
  async patchNote(
    noteId: string,
    patch: Partial<Omit<Note, 'id' | 'createdAt'>>
  ): Promise<Note | null> {
    const mirroredContentPatch: Partial<Pick<Note, 'title' | 'contentHtml'>> = {};
    if (patch.title !== undefined) mirroredContentPatch.title = patch.title;
    if (patch.contentHtml !== undefined) mirroredContentPatch.contentHtml = patch.contentHtml;
    const hasMirroredChange =
      mirroredContentPatch.title !== undefined || mirroredContentPatch.contentHtml !== undefined;

    if (isTauriRuntime()) {
      const all = await this.listAllNotes();
      const target = all.find((n) => n.id === noteId);
      if (!target) return null;
      const merged: Note = {
        ...target,
        ...patch,
        updatedAt: nextUpdatedAt(target.updatedAt, patch.updatedAt),
      };
      await invoke<Note>('upsert_note', { note: merged });

      const groupId = merged.syncGroupId;
      if (groupId && hasMirroredChange) {
        const siblings = all.filter(
          (n) => !n.deleted && n.id !== noteId && n.syncGroupId === groupId
        );
        await Promise.all(
          siblings.map((sib) =>
            invoke<Note>('upsert_note', {
              note: {
                ...sib,
                ...mirroredContentPatch,
                updatedAt: nextUpdatedAt(sib.updatedAt, merged.updatedAt),
              },
            })
          )
        );
      }
      return merged;
    }

    hydrateWebStoreIfNeeded();
    const idx = memNotes.findIndex((n) => n.id === noteId);
    if (idx < 0) return null;
    const cur = memNotes[idx];
    const merged: Note = {
      ...cur,
      ...patch,
      updatedAt: nextUpdatedAt(cur.updatedAt, patch.updatedAt),
    };
    const groupId = merged.syncGroupId;

    memNotes = memNotes.map((n, i) => {
      if (i === idx) return merged;
      if (groupId && hasMirroredChange && !n.deleted && n.syncGroupId === groupId) {
        return {
          ...n,
          ...mirroredContentPatch,
          updatedAt: nextUpdatedAt(n.updatedAt, merged.updatedAt),
        };
      }
      return n;
    });
    flushNotesToStorage();
    return merged;
  },

  async saveNotesOrder(orderedNotes: Note[]): Promise<void> {
    if (isTauriRuntime()) {
      await Promise.all(orderedNotes.map((note) => invoke<Note>('upsert_note', { note })));
      return;
    }
    hydrateWebStoreIfNeeded();
    const updatedById = new Map(orderedNotes.map((n) => [n.id, n]));
    memNotes = memNotes.map((n) => {
      const incoming = updatedById.get(n.id);
      if (!incoming) return n;
      return {
        ...n,
        sortOrder: incoming.sortOrder,
        updatedAt: nextUpdatedAt(n.updatedAt, incoming.updatedAt),
      };
    });
    flushNotesToStorage();
  },

  async deleteNote(noteId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('delete_note', { noteId });
    }
    hydrateWebStoreIfNeeded();
    const now = nextUpdatedAt();
    memNotes = memNotes.map((n) =>
      n.id === noteId
        ? {
            ...n,
            deleted: true,
            deletedAt: now,
            updatedAt: nextUpdatedAt(n.updatedAt, now),
          }
        : n
    );
    flushNotesToStorage();
  },

  async restoreNote(noteId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('restore_note', { noteId });
    }
    hydrateWebStoreIfNeeded();
    const activeSecIds = new Set(memSections.filter((s) => !s.deleted).map((s) => s.id));
    const now = nextUpdatedAt();
    memNotes = memNotes.map((n) => {
      if (n.id !== noteId) return n;
      const targetSectionId = activeSecIds.has(n.sectionId) ? n.sectionId : 'giornata';
      return {
        ...n,
        sectionId: targetSectionId,
        deleted: false,
        deletedAt: null,
        updatedAt: nextUpdatedAt(n.updatedAt, now),
      };
    });
    flushNotesToStorage();
  },

  async permanentlyDeleteNote(noteId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('permanently_delete_note', { noteId });
    }
    hydrateWebStoreIfNeeded();
    memNotes = memNotes.filter((n) => n.id !== noteId);
    flushNotesToStorage();
    recordPurgedIds([], [noteId]);
  },

  async emptyTrash(): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('empty_trash');
    }
    hydrateWebStoreIfNeeded();
    const purgedSecIds: string[] = [];
    const purgedNoteIds: string[] = [];

    const keptSecs: Section[] = [];
    for (const s of memSections) {
      if (s.deleted && !s.isDefault && s.id !== 'giornata') {
        purgedSecIds.push(s.id);
      } else {
        keptSecs.push(s);
      }
    }
    const keptNotes: Note[] = [];
    for (const n of memNotes) {
      if (n.deleted) {
        purgedNoteIds.push(n.id);
      } else {
        keptNotes.push(n);
      }
    }
    memSections = ensureDefaultGiornata(keptSecs);
    memNotes = sortNotesStable(keptNotes);
    flushSectionsToStorage();
    flushNotesToStorage();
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
      try {
        const parsed = JSON.parse(raw) as OAuthConfig;
        return {
          ...parsed,
          googleClientId: parsed.googleClientId || defaultGoogleClientId,
        };
      } catch {
        // ignore invalid json
      }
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
    const gTok = getStoredWebSession('google');
    const mTok = getStoredWebSession('microsoft');
    return {
      google: gTok
        ? { connected: true, email: gTok.email, name: gTok.name, avatarUrl: gTok.avatarUrl }
        : { connected: false, email: null, name: null, avatarUrl: null },
      microsoft: mTok
        ? { connected: true, email: mTok.email, name: mTok.name, avatarUrl: mTok.avatarUrl }
        : { connected: false, email: null, name: null, avatarUrl: null },
    };
  },

  async refreshGoogleSessionIfNeeded(): Promise<boolean> {
    if (isTauriRuntime()) return true;
    const cfg = await this.getOAuthConfig();
    const tok = await ensureFreshGoogleToken(cfg.googleClientId, false);
    return Boolean(tok);
  },

  clearLocalAccountData(): void {
    memSections = ensureDefaultGiornata([]);
    memNotes = [];
    memPurged = { sections: [], notes: [] };
    memHydrated = true;
    localRevision += 1;
    try {
      localStorage.removeItem(LS_SECTIONS);
      localStorage.removeItem(LS_NOTES);
      localStorage.removeItem(LS_PURGED);
      localStorage.removeItem('giorno_event_title_overrides');
      localStorage.removeItem('giorno_event_time_overrides');
      localStorage.removeItem('giorno_offline_ok');
    } catch {
      // ignore storage errors
    }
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
    if (provider === 'google') {
      this.clearLocalAccountData();
    }
    return this.getAuthStatus();
  },

  async syncGoogleDrive(): Promise<ExtendedSyncResult> {
    if (isTauriRuntime()) {
      return invoke<SyncResult>('sync_google_drive');
    }
    hydrateWebStoreIfNeeded();
    const cfg = await this.getOAuthConfig();
    const readFresh = () => ({
      revision: localRevision,
      sections: memSections.map((s) => ({ ...s })),
      notes: memNotes.map((n) => ({ ...n })),
      purgedSectionIds: [...memPurged.sections],
      purgedNoteIds: [...memPurged.notes],
    });

    const outcome = await webSyncGoogleDrive(readFresh, cfg.googleClientId);

    // Merge directly into the live authoritative store so zero concurrent local edits can ever be lost
    memPurged = {
      sections: Array.from(
        new Set([...memPurged.sections, ...outcome.purgedSectionIds.filter((id) => id !== 'giornata')])
      ),
      notes: Array.from(new Set([...memPurged.notes, ...outcome.purgedNoteIds])),
    };
    const purgedSecSet = new Set(memPurged.sections);
    const purgedNoteSet = new Set(memPurged.notes);

    memSections = ensureDefaultGiornata(
      mergeByUpdatedAt(outcome.sections, memSections).filter((s) => !purgedSecSet.has(s.id))
    );
    memNotes = sortNotesStable(
      mergeByUpdatedAt(outcome.notes, memNotes).filter(
        (n) => !purgedNoteSet.has(n.id) && !purgedSecSet.has(n.sectionId)
      )
    );

    localStorage.setItem(LS_PURGED, JSON.stringify(memPurged));
    localStorage.setItem(LS_SECTIONS, JSON.stringify(memSections));
    localStorage.setItem(LS_NOTES, JSON.stringify(memNotes));

    return {
      ...outcome.result,
      dirtyDuringUpload: outcome.dirtyDuringUpload,
    };
  },

  async fetchCalendarEvents(startIso: string, endIso: string): Promise<CalendarEvent[]> {
    if (isTauriRuntime()) {
      return invoke<CalendarEvent[]>('fetch_calendar_events', { startIso, endIso });
    }
    const cfg = await this.getOAuthConfig();
    return webFetchCalendarEvents(startIso, endIso, cfg.googleClientId, cfg.microsoftClientId);
  },
};
