import type { CalendarEvent, Note, Section, SyncResult } from '../types';

const LS_GOOGLE_TOKEN = 'giorno_web_google_token_v1';
const LS_MS_TOKEN = 'giorno_web_ms_token_v1';
const DRIVE_SYNC_FILENAME = 'giorno-sync.json';

export interface WebToken {
  accessToken: string;
  expiresAt: number; // unix ms
  email?: string | null;
  name?: string | null;
  avatarUrl?: string | null;
}

export function getWebRedirectUri(): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  return url.toString();
}

/**
 * Call once on app startup: if this window is an OAuth popup callback,
 * forward the token/code to window.opener and close immediately.
 */
export function handleOAuthPopupCallbackIfPresent(): boolean {
  if (typeof window === 'undefined' || !window.opener) return false;
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const queryParams = new URLSearchParams(window.location.search);

  if (hashParams.has('access_token') || hashParams.has('error')) {
    window.opener.postMessage(
      {
        type: 'GIORNO_OAUTH_CALLBACK',
        provider: 'google',
        accessToken: hashParams.get('access_token'),
        expiresIn: Number(hashParams.get('expires_in') || '3600'),
        state: hashParams.get('state'),
        error: hashParams.get('error'),
      },
      window.location.origin
    );
    window.close();
    return true;
  }

  if (queryParams.has('code') || queryParams.has('error')) {
    window.opener.postMessage(
      {
        type: 'GIORNO_OAUTH_CALLBACK',
        provider: 'microsoft',
        code: queryParams.get('code'),
        state: queryParams.get('state'),
        error: queryParams.get('error_description') || queryParams.get('error'),
      },
      window.location.origin
    );
    window.close();
    return true;
  }

  return false;
}

function randomBase64Url(bytesLen = 32): string {
  const arr = new Uint8Array(bytesLen);
  crypto.getRandomValues(arr);
  return btoa(String.fromCharCode(...arr))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function sha256Base64Url(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function openCenteredPopup(url: string, title: string): Window {
  const w = 520;
  const h = 640;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
  const popup = window.open(
    url,
    title,
    `width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,status=no`
  );
  if (!popup) {
    throw new Error(
      'Il browser ha bloccato la finestra di accesso. Consenti i popup per questo sito e riprova.'
    );
  }
  return popup;
}

export function getStoredWebToken(provider: 'google' | 'microsoft'): WebToken | null {
  const raw = localStorage.getItem(provider === 'google' ? LS_GOOGLE_TOKEN : LS_MS_TOKEN);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as WebToken;
    if (Date.now() >= parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearStoredWebToken(provider: 'google' | 'microsoft'): void {
  localStorage.removeItem(provider === 'google' ? LS_GOOGLE_TOKEN : LS_MS_TOKEN);
}

export async function webLoginGoogle(clientId: string): Promise<WebToken> {
  if (!clientId.trim()) {
    throw new Error(
      'Inserisci il tuo Google OAuth Client ID (tipo Applicazione Web) nelle Impostazioni OAuth.'
    );
  }
  const state = randomBase64Url(16);
  const redirectUri = getWebRedirectUri();
  const params = new URLSearchParams({
    client_id: clientId.trim(),
    redirect_uri: redirectUri,
    response_type: 'token',
    scope:
      'openid email profile https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/calendar.readonly',
    prompt: 'consent select_account',
    state,
  });

  const popup = openCenteredPopup(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    'Accedi con Google — Giorno'
  );

  const callbackData = await new Promise<{ accessToken: string; expiresIn: number }>(
    (resolve, reject) => {
      const timer = window.setInterval(() => {
        if (popup.closed) {
          cleanup();
          reject(new Error('Finestra di accesso Google chiusa prima del completamento.'));
        }
      }, 500);

      const onMsg = (ev: MessageEvent) => {
        if (ev.origin !== window.location.origin) return;
        if (ev.data?.type !== 'GIORNO_OAUTH_CALLBACK' || ev.data?.provider !== 'google') return;
        cleanup();
        if (ev.data.error) return reject(new Error(`Accesso Google negato: ${ev.data.error}`));
        if (ev.data.state !== state) return reject(new Error('Verifica di sicurezza state fallita.'));
        if (!ev.data.accessToken) return reject(new Error('Nessun token ricevuto da Google.'));
        resolve({ accessToken: ev.data.accessToken, expiresIn: ev.data.expiresIn || 3600 });
      };

      const cleanup = () => {
        window.clearInterval(timer);
        window.removeEventListener('message', onMsg);
      };
      window.addEventListener('message', onMsg);
    }
  );

  let profile: { email?: string; name?: string; picture?: string } = {};
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${callbackData.accessToken}` },
    });
    if (res.ok) profile = await res.json();
  } catch {
    // non-fatal
  }

  const token: WebToken = {
    accessToken: callbackData.accessToken,
    expiresAt: Date.now() + (callbackData.expiresIn - 60) * 1000,
    email: profile.email || null,
    name: profile.name || null,
    avatarUrl: profile.picture || null,
  };
  localStorage.setItem(LS_GOOGLE_TOKEN, JSON.stringify(token));
  return token;
}

export async function webLoginMicrosoft(clientId: string): Promise<WebToken> {
  if (!clientId.trim()) {
    throw new Error(
      'Inserisci il tuo Microsoft Azure Client ID (piattaforma SPA) nelle Impostazioni OAuth.'
    );
  }
  const state = randomBase64Url(16);
  const verifier = randomBase64Url(32);
  const challenge = await sha256Base64Url(verifier);
  const redirectUri = getWebRedirectUri();

  const params = new URLSearchParams({
    client_id: clientId.trim(),
    redirect_uri: redirectUri,
    response_type: 'code',
    response_mode: 'query',
    scope: 'openid profile email User.Read Calendars.Read',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });

  const popup = openCenteredPopup(
    `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`,
    'Accedi con Microsoft Teams — Giorno'
  );

  const code = await new Promise<string>((resolve, reject) => {
    const timer = window.setInterval(() => {
      if (popup.closed) {
        cleanup();
        reject(new Error('Finestra di accesso Microsoft chiusa prima del completamento.'));
      }
    }, 500);

    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type !== 'GIORNO_OAUTH_CALLBACK' || ev.data?.provider !== 'microsoft') return;
      cleanup();
      if (ev.data.error) return reject(new Error(`Accesso Microsoft negato: ${ev.data.error}`));
      if (ev.data.state !== state) return reject(new Error('Verifica di sicurezza state fallita.'));
      if (!ev.data.code) return reject(new Error('Nessun codice ricevuto da Microsoft.'));
      resolve(ev.data.code);
    };

    const cleanup = () => {
      window.clearInterval(timer);
      window.removeEventListener('message', onMsg);
    };
    window.addEventListener('message', onMsg);
  });

  const body = new URLSearchParams({
    client_id: clientId.trim(),
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
    scope: 'openid profile email User.Read Calendars.Read',
  });

  const tokenRes = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Scambio token Microsoft fallito: ${errText}`);
  }
  const parsed = await tokenRes.json();

  let profile: { displayName?: string; mail?: string; userPrincipalName?: string } = {};
  try {
    const res = await fetch('https://graph.microsoft.com/v1.0/me', {
      headers: { Authorization: `Bearer ${parsed.access_token}` },
    });
    if (res.ok) profile = await res.json();
  } catch {
    // non-fatal
  }

  const token: WebToken = {
    accessToken: parsed.access_token,
    expiresAt: Date.now() + ((parsed.expires_in || 3600) - 60) * 1000,
    email: profile.mail || profile.userPrincipalName || null,
    name: profile.displayName || null,
    avatarUrl: null,
  };
  localStorage.setItem(LS_MS_TOKEN, JSON.stringify(token));
  return token;
}

function hasRichContent(item: unknown): number {
  if (item && typeof item === 'object' && 'contentHtml' in item) {
    const html = (item as { contentHtml?: unknown }).contentHtml;
    if (typeof html === 'string') return html.trim().length;
  }
  return 0;
}

export function mergeByUpdatedAt<T extends { id: string; updatedAt: string }>(
  base: T[],
  incoming: T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of base) map.set(item.id, item);
  for (const item of incoming) {
    const cur = map.get(item.id);
    if (!cur) {
      map.set(item.id, item);
    } else if (item.updatedAt > cur.updatedAt) {
      map.set(item.id, item);
    } else if (
      item.updatedAt === cur.updatedAt &&
      hasRichContent(item) > hasRichContent(cur)
    ) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

export interface LocalSyncSnapshotInput {
  revision: number;
  sections: Section[];
  notes: Note[];
  purgedSectionIds: string[];
  purgedNoteIds: string[];
}

export interface WebDriveSyncOutcome {
  result: SyncResult;
  sections: Section[];
  notes: Note[];
  purgedSectionIds: string[];
  purgedNoteIds: string[];
  dirtyDuringUpload: boolean;
}

export async function webSyncGoogleDrive(
  getFreshLocal: () => LocalSyncSnapshotInput
): Promise<WebDriveSyncOutcome> {
  const token = getStoredWebToken('google');
  if (!token) {
    throw new Error('Sessione Google scaduta o non connessa. Effettua nuovamente l’accesso.');
  }
  const headers = { Authorization: `Bearer ${token.accessToken}` };

  // 1. Find all giorno-sync.json files in appDataFolder (ordered newest first)
  const q = encodeURIComponent(`name = '${DRIVE_SYNC_FILENAME}' and trashed = false`);
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&orderBy=modifiedTime%20desc&fields=files(id,name,modifiedTime)&q=${q}`,
    { headers }
  );
  if (!listRes.ok) {
    throw new Error(`Errore Google Drive (${listRes.status}): ${await listRes.text()}`);
  }
  const listData = (await listRes.json()) as { files?: { id: string; modifiedTime?: string }[] };
  const files = listData.files || [];
  let fileId = files[0]?.id;
  const duplicateFileIds = files.slice(1).map((f) => f.id);

  // 2. Download remote snapshot(s) first (merging all if duplicates ever existed so zero data is lost)
  let remoteSections: Section[] = [];
  let remoteNotes: Note[] = [];
  const remotePurgedSecSet = new Set<string>();
  const remotePurgedNoteSet = new Set<string>();

  for (const fileEntry of files) {
    try {
      const dlRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${fileEntry.id}?alt=media`,
        { headers }
      );
      if (dlRes.ok) {
        const remote = (await dlRes.json()) as {
          sections?: Section[];
          notes?: Note[];
          purgedSectionIds?: string[];
          purgedNoteIds?: string[];
        };
        if (Array.isArray(remote.sections)) {
          remoteSections = mergeByUpdatedAt(remoteSections, remote.sections);
        }
        if (Array.isArray(remote.notes)) {
          remoteNotes = mergeByUpdatedAt(remoteNotes, remote.notes);
        }
        if (Array.isArray(remote.purgedSectionIds)) {
          for (const id of remote.purgedSectionIds) {
            if (id && id !== 'giornata') remotePurgedSecSet.add(id);
          }
        }
        if (Array.isArray(remote.purgedNoteIds)) {
          for (const id of remote.purgedNoteIds) {
            if (id) remotePurgedNoteSet.add(id);
          }
        }
      }
    } catch {
      // ignore malformed remote file
    }
  }

  // 3. Re-read FRESH local state AFTER network download so recent edits & trash purges are never overwritten
  const freshBeforeUpload = getFreshLocal();
  const purgedSecSetBefore = new Set<string>([
    ...remotePurgedSecSet,
    ...freshBeforeUpload.purgedSectionIds.filter((id) => id !== 'giornata'),
  ]);
  const purgedNoteSetBefore = new Set<string>([
    ...remotePurgedNoteSet,
    ...freshBeforeUpload.purgedNoteIds,
  ]);

  const mergedForUploadSections = mergeByUpdatedAt(
    remoteSections.filter((s) => !purgedSecSetBefore.has(s.id)),
    freshBeforeUpload.sections.filter((s) => !purgedSecSetBefore.has(s.id))
  ).map((s) =>
    s.isDefault || s.id === 'giornata' ? { ...s, isDefault: true, deleted: false, deletedAt: null } : s
  );

  const mergedForUploadNotes = mergeByUpdatedAt(
    remoteNotes.filter((n) => !purgedNoteSetBefore.has(n.id) && !purgedSecSetBefore.has(n.sectionId)),
    freshBeforeUpload.notes.filter(
      (n) => !purgedNoteSetBefore.has(n.id) && !purgedSecSetBefore.has(n.sectionId)
    )
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));

  const syncedAt = new Date().toISOString();
  const snapshot = JSON.stringify({
    version: 2,
    syncedAt,
    sections: mergedForUploadSections,
    notes: mergedForUploadNotes,
    purgedSectionIds: Array.from(purgedSecSetBefore),
    purgedNoteIds: Array.from(purgedNoteSetBefore),
  });

  // 4. Create or update primary file in Drive
  if (!fileId) {
    const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DRIVE_SYNC_FILENAME,
        parents: ['appDataFolder'],
        mimeType: 'application/json',
      }),
    });
    if (!createRes.ok) {
      throw new Error(`Creazione file Drive fallita: ${await createRes.text()}`);
    }
    const created = (await createRes.json()) as { id: string };
    fileId = created.id;
  }

  const upRes = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`,
    {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: snapshot,
    }
  );
  if (!upRes.ok) {
    throw new Error(`Caricamento Drive fallito: ${await upRes.text()}`);
  }

  // Clean up any historical duplicate sync files in appDataFolder (best-effort, after safe upload)
  if (duplicateFileIds.length > 0) {
    for (const dupId of duplicateFileIds) {
      fetch(`https://www.googleapis.com/drive/v3/files/${dupId}`, {
        method: 'DELETE',
        headers,
      }).catch(() => {});
    }
  }

  // 5. Final merge against ultra-fresh local state (in case user typed/moved/created DURING upload!)
  const freshAfterUpload = getFreshLocal();
  const dirtyDuringUpload = freshAfterUpload.revision !== freshBeforeUpload.revision;

  const finalPurgedSecSet = new Set<string>([
    ...purgedSecSetBefore,
    ...freshAfterUpload.purgedSectionIds.filter((id) => id !== 'giornata'),
  ]);
  const finalPurgedNoteSet = new Set<string>([
    ...purgedNoteSetBefore,
    ...freshAfterUpload.purgedNoteIds,
  ]);

  const finalSections = mergeByUpdatedAt(
    mergedForUploadSections.filter((s) => !finalPurgedSecSet.has(s.id)),
    freshAfterUpload.sections.filter((s) => !finalPurgedSecSet.has(s.id))
  ).map((s) =>
    s.isDefault || s.id === 'giornata' ? { ...s, isDefault: true, deleted: false, deletedAt: null } : s
  );

  const finalNotes = mergeByUpdatedAt(
    mergedForUploadNotes.filter(
      (n) => !finalPurgedNoteSet.has(n.id) && !finalPurgedSecSet.has(n.sectionId)
    ),
    freshAfterUpload.notes.filter(
      (n) => !finalPurgedNoteSet.has(n.id) && !finalPurgedSecSet.has(n.sectionId)
    )
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));

  return {
    result: {
      syncedAt,
      sectionsCount: finalSections.filter((s) => !s.deleted).length,
      notesCount: finalNotes.filter((n) => !n.deleted).length,
      driveFileId: fileId,
    },
    sections: finalSections,
    notes: finalNotes,
    purgedSectionIds: Array.from(finalPurgedSecSet),
    purgedNoteIds: Array.from(finalPurgedNoteSet),
    dirtyDuringUpload,
  };
}

export async function webFetchCalendarEvents(
  startIso: string,
  endIso: string
): Promise<CalendarEvent[]> {
  const all: CalendarEvent[] = [];

  const gTok = getStoredWebToken('google');
  if (gTok) {
    try {
      const params = new URLSearchParams({
        timeMin: `${startIso}T00:00:00Z`,
        timeMax: `${endIso}T23:59:59Z`,
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: '250',
      });
      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
        { headers: { Authorization: `Bearer ${gTok.accessToken}` } }
      );
      if (res.ok) {
        const data = await res.json();
        for (const item of data.items || []) {
          const startStr: string = item.start?.dateTime || item.start?.date || '';
          const endStr: string = item.end?.dateTime || item.end?.date || '';
          const dateIso = startStr.slice(0, 10);
          if (!dateIso) continue;
          all.push({
            id: `gcal_${item.id}`,
            provider: 'google',
            title: item.summary || '(Senza titolo)',
            dateIso,
            startTime: startStr.length >= 16 ? startStr.slice(11, 16) : 'Tutto il giorno',
            endTime: endStr.length >= 16 ? endStr.slice(11, 16) : '',
            joinUrl: item.hangoutLink || null,
            attendees: (item.attendees || []).map(
              (a: { displayName?: string; email?: string }) => a.displayName || a.email || ''
            ),
          });
        }
      }
    } catch {
      // ignore network error
    }
  }

  const mTok = getStoredWebToken('microsoft');
  if (mTok) {
    try {
      const params = new URLSearchParams({
        startDateTime: `${startIso}T00:00:00Z`,
        endDateTime: `${endIso}T23:59:59Z`,
        $top: '250',
        $orderby: 'start/dateTime',
      });
      const res = await fetch(
        `https://graph.microsoft.com/v1.0/me/calendarView?${params.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${mTok.accessToken}`,
            Prefer: 'outlook.timezone="Europe/Rome"',
          },
        }
      );
      if (res.ok) {
        const data = await res.json();
        for (const item of data.value || []) {
          const startStr: string = item.start?.dateTime || '';
          const endStr: string = item.end?.dateTime || '';
          const dateIso = startStr.slice(0, 10);
          if (!dateIso) continue;
          all.push({
            id: `teams_${item.id}`,
            provider: 'teams',
            title: item.subject || '(Senza titolo)',
            dateIso,
            startTime: startStr.slice(11, 16) || '09:00',
            endTime: endStr.slice(11, 16) || '10:00',
            joinUrl: item.onlineMeeting?.joinUrl || null,
            attendees: (item.attendees || []).map(
              (a: { emailAddress?: { name?: string; address?: string } }) =>
                a.emailAddress?.name || a.emailAddress?.address || ''
            ),
          });
        }
      }
    } catch {
      // ignore network error
    }
  }

  all.sort((a, b) => a.dateIso.localeCompare(b.dateIso) || a.startTime.localeCompare(b.startTime));
  return all;
}
