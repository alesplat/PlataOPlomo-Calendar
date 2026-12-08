import React, { useEffect, useMemo, useRef, useState } from 'react';
import { format, parseISO, startOfMonth, subDays } from 'date-fns';
import { it } from 'date-fns/locale';
import {
  X,
  Search,
  Cloud,
  RefreshCw,
  LogOut,
  Video,
  Calendar,
  Sun,
  Moon,
  SlidersHorizontal,
  Type,
  AlignJustify,
  RotateCcw,
  Check,
  ChevronDown,
  Monitor,
  Smartphone,
  Layers,
  Users,
  Pin,
  FileText,
} from 'lucide-react';
import { SECTION_COLOR_LIST, SECTION_PALETTES } from '../theme';
import {
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  FONT_FAMILY_OPTIONS,
  FONT_SIZES,
  LINE_HEIGHT_OPTIONS,
  resolveFontFamilyCss,
} from '../extensions/editorExtensions';
import { DEFAULT_LINE_HEIGHT } from '../extensions/LineHeight';
import type {
  AuthStatus,
  CalendarEvent,
  GoogleCalendarInfo,
  Note,
  OAuthConfig,
  Section,
  SectionColorKey,
  SelectedGoogleCalendar,
  ThemeMode,
  UiFontScale,
  WorkspaceEnvironment,
} from '../types';

/* ==================== COMMAND PALETTE & ADVANCED SEARCH (Ctrl+K) ==================== */
type SearchContentType = 'all' | 'free-notes' | 'event-notes' | 'events-only' | 'pinned';

interface CommandPaletteModalProps {
  notes: Note[];
  sections: Section[];
  environments: WorkspaceEnvironment[];
  activeEnvironmentId: string;
  defaultEnvironmentId: string;
  events: CalendarEvent[];
  availableGoogleCalendars?: GoogleCalendarInfo[];
  globalGoogleCalendars?: SelectedGoogleCalendar[];
  eventTitleOverrides?: Record<string, string>;
  onClose: () => void;
  onJumpToNote: (note: Note, query?: string, targetEnvironmentId?: string) => void;
  onJumpToEvent?: (event: CalendarEvent, targetEnvironmentId?: string) => void;
}

interface SearchResultItem {
  key: string;
  kind: 'note' | 'event';
  note?: Note;
  event?: CalendarEvent;
  title: string;
  dateIso: string;
  sectionId: string;
  sectionName: string;
  sectionColor: SectionColorKey;
  envId: string;
  envName: string;
  provider?: 'google' | 'teams';
  calendarLabel?: string;
  people: string[];
  matchedPeople: string[];
  snippet?: string;
  pinned?: boolean;
}

function extractEmbeddedDateIsos(html: string): string[] {
  if (!html || !html.includes('data-date-iso')) return [];
  const matches = html.matchAll(/data-date-iso="(\d{4}-\d{2}-\d{2})"/g);
  const out: string[] = [];
  for (const m of matches) {
    if (m[1]) out.push(m[1]);
  }
  return out;
}

function getEventAllPeople(ev?: CalendarEvent | null): string[] {
  if (!ev) return [];
  const list: string[] = [];
  const seen = new Set<string>();
  const add = (p?: string | null) => {
    const clean = (p || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      list.push(clean);
    }
  };
  add(ev.organizer);
  (ev.attendees || []).forEach(add);
  (ev.optionalAttendees || []).forEach(add);
  return list;
}

function inferEventCalendarId(ev: CalendarEvent): string | undefined {
  if (ev.calendarId) return ev.calendarId;
  if (ev.id.startsWith('teams_')) return 'ms_teams';
  if (ev.id.startsWith('gcal_')) {
    const rest = ev.id.slice(5);
    if (!rest.includes('_')) return 'primary';
  }
  return undefined;
}

function matchesCalendarFilter(ev: CalendarEvent | null | undefined, filter: string): boolean {
  if (filter === '__all__') return true;
  if (!ev) return false;
  if (filter === '__provider_google__') return ev.provider === 'google';
  if (filter === '__provider_teams__') return ev.provider === 'teams';
  if (filter.startsWith('cal:')) {
    const targetCalId = filter.slice(4);
    if (ev.calendarId) return ev.calendarId === targetCalId;
    if (targetCalId === 'ms_teams') return ev.id.startsWith('teams_');
    if (targetCalId === 'primary') {
      return ev.id.startsWith('gcal_') && !ev.id.slice(5).includes('_');
    }
    const prefix = `gcal_${targetCalId.slice(0, 10)}_`;
    return ev.id.startsWith(prefix);
  }
  return true;
}

function buildTextSnippet(plainText: string, queryLower: string): string | undefined {
  if (!queryLower || !plainText) return undefined;
  const idx = plainText.toLowerCase().indexOf(queryLower);
  if (idx === -1) return undefined;
  const start = Math.max(0, idx - 34);
  const end = Math.min(plainText.length, idx + queryLower.length + 56);
  const slice = plainText.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${slice}${end < plainText.length ? '…' : ''}`;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  notes,
  sections,
  environments,
  activeEnvironmentId,
  defaultEnvironmentId,
  events,
  availableGoogleCalendars = [],
  globalGoogleCalendars = [{ id: 'primary', provider: 'google' }],
  eventTitleOverrides = {},
  onClose,
  onJumpToNote,
  onJumpToEvent,
}) => {
  const [query, setQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  // Filters (default environment = currently active environment)
  const [envFilter, setEnvFilter] = useState<string>(activeEnvironmentId);
  const [sectionFilter, setSectionFilter] = useState<string>('__all__');
  const [contentTypeFilter, setContentTypeFilter] = useState<SearchContentType>('all');
  const [noteFilter, setNoteFilter] = useState<string>('__all__');
  const [calendarFilter, setCalendarFilter] = useState<string>('__all__');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [personQuery, setPersonQuery] = useState<string>('');

  const todayIso = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);

  const envMap = useMemo(() => {
    const m = new Map<string, WorkspaceEnvironment>();
    environments.forEach((e) => m.set(e.id, e));
    return m;
  }, [environments]);

  const sectionMap = useMemo(() => {
    const m = new Map<string, Section>();
    sections.forEach((s) => m.set(s.id, s));
    return m;
  }, [sections]);

  const liveEventById = useMemo(() => {
    const m = new Map<string, CalendarEvent>();
    events.forEach((ev) => m.set(ev.id, ev));
    return m;
  }, [events]);

  const googleCalNameById = useMemo(() => {
    const m = new Map<string, string>();
    availableGoogleCalendars.forEach((c) => {
      m.set(c.id, c.summary || (c.primary ? 'Calendario principale' : c.id));
    });
    if (!m.has('primary')) {
      const primaryCal = availableGoogleCalendars.find((c) => c.primary);
      m.set('primary', primaryCal?.summary || 'Calendario principale');
    }
    return m;
  }, [availableGoogleCalendars]);

  const getNoteEnvironmentId = (n: Note): string => {
    if (n.sectionId === 'giornata') {
      return n.environmentId || defaultEnvironmentId;
    }
    const sec = sectionMap.get(n.sectionId);
    return sec?.environmentId || n.environmentId || defaultEnvironmentId;
  };

  // Sections visible for the chosen environment(s)
  const scopedSections = useMemo(() => {
    return sections
      .filter((s) => !s.deleted)
      .filter((s) => {
        if (s.isDefault || s.id === 'giornata') return true;
        if (envFilter === '__all__') return true;
        return (s.environmentId || defaultEnvironmentId) === envFilter;
      })
      .sort((a, b) => {
        const aPin = a.isDefault || a.id === 'giornata';
        const bPin = b.isDefault || b.id === 'giornata';
        if (aPin !== bPin) return aPin ? -1 : 1;
        return a.name.localeCompare(b.name, 'it');
      });
  }, [sections, envFilter, defaultEnvironmentId]);

  // Reset section/note filter if no longer valid for selected environment
  useEffect(() => {
    if (sectionFilter !== '__all__' && !scopedSections.some((s) => s.id === sectionFilter)) {
      setSectionFilter('__all__');
    }
  }, [scopedSections, sectionFilter]);

  // Notes visible in the selected environment & section (for the optional specific-note picker)
  const scopedNotesForPicker = useMemo(() => {
    return notes
      .filter((n) => !n.deleted)
      .filter((n) => {
        const nEnv = getNoteEnvironmentId(n);
        if (envFilter !== '__all__' && nEnv !== envFilter) return false;
        if (sectionFilter !== '__all__' && n.sectionId !== sectionFilter) return false;
        return true;
      })
      .sort((a, b) => b.dateIso.localeCompare(a.dateIso) || a.title.localeCompare(b.title, 'it'))
      .slice(0, 120);
  }, [notes, envFilter, sectionFilter, sectionMap, defaultEnvironmentId]);

  useEffect(() => {
    if (noteFilter !== '__all__' && !scopedNotesForPicker.some((n) => n.id === noteFilter)) {
      setNoteFilter('__all__');
    }
  }, [scopedNotesForPicker, noteFilter]);

  // Calendar options available in the selected environment(s)
  const calendarFilterOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [
      { value: '__all__', label: 'Tutti i calendari' },
      { value: '__provider_google__', label: 'Solo Google Calendar' },
      { value: '__provider_teams__', label: 'Solo Microsoft Teams' },
    ];
    const seenCalIds = new Set<string>();

    const targetEnvs =
      envFilter === '__all__'
        ? environments
        : environments.filter((e) => e.id === envFilter);

    for (const env of targetEnvs) {
      const cals =
        env.googleCalendars !== undefined
          ? env.googleCalendars
          : env.id === defaultEnvironmentId
            ? globalGoogleCalendars
            : [];
      for (const cal of cals) {
        if (seenCalIds.has(cal.id)) continue;
        seenCalIds.add(cal.id);
        const name = googleCalNameById.get(cal.id) || (cal.id === 'primary' ? 'Calendario principale' : cal.id);
        const tag = cal.provider === 'teams' ? 'Teams' : 'Google';
        opts.push({ value: `cal:${cal.id}`, label: `${name} (${tag})` });
      }
      if (env.includeTeams && !seenCalIds.has('ms_teams')) {
        seenCalIds.add('ms_teams');
        opts.push({ value: 'cal:ms_teams', label: 'Microsoft Teams (diretto)' });
      }
    }

    // Also include any calendar seen in live events
    for (const ev of events) {
      const cid = inferEventCalendarId(ev);
      if (cid && !seenCalIds.has(cid)) {
        seenCalIds.add(cid);
        const name = ev.calendarName || googleCalNameById.get(cid) || cid;
        opts.push({ value: `cal:${cid}`, label: name });
      }
    }

    return opts;
  }, [envFilter, environments, defaultEnvironmentId, globalGoogleCalendars, googleCalNameById, events]);

  useEffect(() => {
    if (
      calendarFilter !== '__all__' &&
      !calendarFilterOptions.some((o) => o.value === calendarFilter)
    ) {
      setCalendarFilter('__all__');
    }
  }, [calendarFilterOptions, calendarFilter]);

  // Unique people across scoped notes & events for quick autocomplete chips
  const knownPeople = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    const addList = (people: string[]) => {
      for (const p of people) {
        const key = p.toLowerCase();
        const cur = counts.get(key);
        if (cur) cur.count += 1;
        else counts.set(key, { label: p, count: 1 });
      }
    };

    for (const n of notes) {
      if (n.deleted) continue;
      if (envFilter !== '__all__' && getNoteEnvironmentId(n) !== envFilter) continue;
      if (n.linkedEvent) {
        const live = liveEventById.get(n.linkedEvent.id);
        addList(getEventAllPeople(live || n.linkedEvent));
        if (live && n.linkedEvent) {
          addList(getEventAllPeople(n.linkedEvent));
        }
      }
    }
    if (envFilter === '__all__' || envFilter === activeEnvironmentId) {
      for (const ev of events) {
        addList(getEventAllPeople(ev));
      }
    }

    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'it'))
      .map((x) => x.label);
  }, [notes, events, envFilter, activeEnvironmentId, liveEventById, sectionMap, defaultEnvironmentId]);

  const suggestedPeople = useMemo(() => {
    const pq = personQuery.trim().toLowerCase();
    const list = pq
      ? knownPeople.filter((p) => p.toLowerCase().includes(pq) && p.toLowerCase() !== pq)
      : knownPeople;
    return list.slice(0, 8);
  }, [knownPeople, personQuery]);

  // Active filter count (excluding default activeEnvironmentId)
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (envFilter !== activeEnvironmentId) count += 1;
    if (sectionFilter !== '__all__') count += 1;
    if (contentTypeFilter !== 'all') count += 1;
    if (noteFilter !== '__all__') count += 1;
    if (calendarFilter !== '__all__') count += 1;
    if (dateFrom || dateTo) count += 1;
    if (personQuery.trim()) count += 1;
    return count;
  }, [
    envFilter,
    activeEnvironmentId,
    sectionFilter,
    contentTypeFilter,
    noteFilter,
    calendarFilter,
    dateFrom,
    dateTo,
    personQuery,
  ]);

  const resetAllFilters = () => {
    setEnvFilter(activeEnvironmentId);
    setSectionFilter('__all__');
    setContentTypeFilter('all');
    setNoteFilter('__all__');
    setCalendarFilter('__all__');
    setDateFrom('');
    setDateTo('');
    setPersonQuery('');
  };

  const applyDatePreset = (preset: 'today' | '7d' | 'month' | '30d') => {
    const now = new Date();
    const to = format(now, 'yyyy-MM-dd');
    let from = to;
    if (preset === '7d') from = format(subDays(now, 6), 'yyyy-MM-dd');
    else if (preset === 'month') from = format(startOfMonth(now), 'yyyy-MM-dd');
    else if (preset === '30d') from = format(subDays(now, 29), 'yyyy-MM-dd');

    if (dateFrom === from && dateTo === to) {
      setDateFrom('');
      setDateTo('');
    } else {
      setDateFrom(from);
      setDateTo(to);
    }
  };

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const pq = personQuery.trim().toLowerCase();
    const items: SearchResultItem[] = [];
    const linkedEventIdsInNotes = new Set<string>();

    const matchesDateRange = (primaryIso: string, extraIsos: string[] = []): boolean => {
      if (!dateFrom && !dateTo) return true;
      const allDates = [primaryIso, ...extraIsos];
      return allDates.some((d) => {
        if (!d) return false;
        if (dateFrom && d < dateFrom) return false;
        if (dateTo && d > dateTo) return false;
        return true;
      });
    };

    // 1. Search Notes
    for (const n of notes) {
      if (n.deleted) continue;
      if (n.linkedEvent?.id) linkedEventIdsInNotes.add(n.linkedEvent.id);

      const nEnvId = getNoteEnvironmentId(n);
      if (envFilter !== '__all__' && nEnvId !== envFilter) continue;
      if (sectionFilter !== '__all__' && n.sectionId !== sectionFilter) continue;
      if (noteFilter !== '__all__' && n.id !== noteFilter) continue;

      if (contentTypeFilter === 'free-notes' && n.linkedEvent) continue;
      if (contentTypeFilter === 'event-notes' && !n.linkedEvent) continue;
      if (contentTypeFilter === 'events-only' && !n.linkedEvent) continue;
      if (contentTypeFilter === 'pinned' && !n.pinned) continue;

      const liveEv = n.linkedEvent ? liveEventById.get(n.linkedEvent.id) : undefined;
      const mergedEv: CalendarEvent | null = n.linkedEvent
        ? {
            ...n.linkedEvent,
            ...(liveEv
              ? {
                  organizer: liveEv.organizer || n.linkedEvent.organizer,
                  attendees:
                    liveEv.attendees && liveEv.attendees.length > 0
                      ? liveEv.attendees
                      : n.linkedEvent.attendees,
                  optionalAttendees:
                    liveEv.optionalAttendees && liveEv.optionalAttendees.length > 0
                      ? liveEv.optionalAttendees
                      : n.linkedEvent.optionalAttendees,
                  calendarId: liveEv.calendarId || n.linkedEvent.calendarId,
                  calendarName: liveEv.calendarName || n.linkedEvent.calendarName,
                }
              : {}),
          }
        : null;

      if (!matchesCalendarFilter(mergedEv, calendarFilter)) continue;

      const embeddedDates = extractEmbeddedDateIsos(n.contentHtml);
      if (!matchesDateRange(n.dateIso, embeddedDates)) continue;

      const people = getEventAllPeople(mergedEv);
      const matchedPeople = pq
        ? people.filter((p) => p.toLowerCase().includes(pq))
        : q
          ? people.filter((p) => p.toLowerCase().includes(q))
          : [];
      if (pq && matchedPeople.length === 0) continue;

      const sec = sectionMap.get(n.sectionId);
      const secName = sec?.name || 'Giornata';
      const plainText = n.contentHtml.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
      const displayTitle =
        (mergedEv?.id && eventTitleOverrides[mergedEv.id]?.trim()) ||
        n.title.trim() ||
        mergedEv?.title?.trim() ||
        'Nota senza titolo';

      if (q) {
        const hit =
          displayTitle.toLowerCase().includes(q) ||
          plainText.toLowerCase().includes(q) ||
          n.dateIso.includes(q) ||
          embeddedDates.some((d) => d.includes(q)) ||
          secName.toLowerCase().includes(q) ||
          (mergedEv?.title.toLowerCase().includes(q) ?? false) ||
          people.some((p) => p.toLowerCase().includes(q));
        if (!hit) continue;
      }

      const envObj = envMap.get(nEnvId);
      const calId = mergedEv ? inferEventCalendarId(mergedEv) : undefined;
      const calLabel = mergedEv
        ? mergedEv.calendarName ||
          (calId ? googleCalNameById.get(calId) : undefined) ||
          (mergedEv.provider === 'teams' ? 'Teams' : 'Google')
        : undefined;

      items.push({
        key: `note_${n.id}`,
        kind: 'note',
        note: n,
        event: mergedEv || undefined,
        title: displayTitle,
        dateIso: n.dateIso,
        sectionId: n.sectionId,
        sectionName: secName,
        sectionColor: sec?.color || 'sage',
        envId: nEnvId,
        envName: envObj?.name || 'Lavoro',
        provider: mergedEv?.provider,
        calendarLabel: calLabel,
        people,
        matchedPeople,
        snippet: q ? buildTextSnippet(plainText, q) : undefined,
        pinned: Boolean(n.pinned),
      });
    }

    // 2. Search live Calendar Events (without a note yet) when active environment & Giornata are in scope
    const includeLiveEvents =
      (envFilter === '__all__' || envFilter === activeEnvironmentId) &&
      (sectionFilter === '__all__' || sectionFilter === 'giornata') &&
      noteFilter === '__all__' &&
      (contentTypeFilter === 'all' || contentTypeFilter === 'events-only');

    if (includeLiveEvents) {
      const giornataSec = sectionMap.get('giornata');
      const activeEnvObj = envMap.get(activeEnvironmentId);
      for (const ev of events) {
        if (linkedEventIdsInNotes.has(ev.id)) continue;
        if (!matchesCalendarFilter(ev, calendarFilter)) continue;
        if (!matchesDateRange(ev.dateIso)) continue;

        const people = getEventAllPeople(ev);
        const matchedPeople = pq
          ? people.filter((p) => p.toLowerCase().includes(pq))
          : q
            ? people.filter((p) => p.toLowerCase().includes(q))
            : [];
        if (pq && matchedPeople.length === 0) continue;

        const displayTitle = eventTitleOverrides[ev.id]?.trim() || ev.title || '(Senza titolo)';
        const calId = inferEventCalendarId(ev);
        const calLabel =
          ev.calendarName ||
          (calId ? googleCalNameById.get(calId) : undefined) ||
          (ev.provider === 'teams' ? 'Teams' : 'Google');

        if (q) {
          const hit =
            displayTitle.toLowerCase().includes(q) ||
            ev.dateIso.includes(q) ||
            calLabel.toLowerCase().includes(q) ||
            people.some((p) => p.toLowerCase().includes(q));
          if (!hit) continue;
        }

        items.push({
          key: `ev_${ev.id}`,
          kind: 'event',
          event: ev,
          title: displayTitle,
          dateIso: ev.dateIso,
          sectionId: 'giornata',
          sectionName: giornataSec?.name || 'Giornata',
          sectionColor: giornataSec?.color || 'sage',
          envId: activeEnvironmentId,
          envName: activeEnvObj?.name || 'Lavoro',
          provider: ev.provider,
          calendarLabel: calLabel,
          people,
          matchedPeople,
        });
      }
    }

    return items
      .sort((a, b) => b.dateIso.localeCompare(a.dateIso) || a.title.localeCompare(b.title, 'it'))
      .slice(0, 50);
  }, [
    notes,
    events,
    query,
    personQuery,
    envFilter,
    sectionFilter,
    contentTypeFilter,
    noteFilter,
    calendarFilter,
    dateFrom,
    dateTo,
    activeEnvironmentId,
    defaultEnvironmentId,
    sectionMap,
    envMap,
    liveEventById,
    googleCalNameById,
    eventTitleOverrides,
  ]);

  const handleSelectItem = (item: SearchResultItem) => {
    if (item.kind === 'note' && item.note) {
      onJumpToNote(item.note, query.trim(), item.envId);
      onClose();
    } else if (item.kind === 'event' && item.event) {
      onJumpToEvent?.(item.event, item.envId);
      onClose();
    }
  };

  const activeEnvLabel =
    envFilter === '__all__'
      ? 'Tutti gli ambienti'
      : envMap.get(envFilter)?.name || 'Ambiente corrente';

  const isGlobalEnv = envFilter === '__all__';

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-card cmd-modal-card cmd-advanced-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Search Input Row */}
        <div className="cmd-search-bar">
          <Search size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            autoFocus
            className="text-input cmd-search-input"
            placeholder="Cerca note, riunioni, persone, date..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results.length > 0) {
                e.preventDefault();
                handleSelectItem(results[0]);
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="icon-btn-sm"
              title="Cancella testo"
              onClick={() => setQuery('')}
            >
              <X size={13} />
            </button>
          )}
          <button
            type="button"
            className={`cmd-filter-toggle-btn ${showFilters || activeFilterCount > 0 ? 'active' : ''}`}
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            title="Apri o chiudi i filtri di ricerca avanzata"
          >
            <SlidersHorizontal size={13} />
            <span>Filtri</span>
            {activeFilterCount > 0 && (
              <span className="cmd-filter-count-badge">{activeFilterCount}</span>
            )}
          </button>
          <button type="button" className="icon-btn-sm" onClick={onClose} aria-label="Chiudi ricerca">
            <X size={15} />
          </button>
        </div>

        {/* Quick Scope & Active Filter Chips Row */}
        <div className="cmd-quick-chips">
          {environments.length > 1 && (
            <button
              type="button"
              className={`cmd-chip ${isGlobalEnv ? 'active' : ''}`}
              onClick={() => setEnvFilter((cur) => (cur === '__all__' ? activeEnvironmentId : '__all__'))}
              title="Passa tra l'ambiente attuale e la ricerca globale in tutti gli ambienti"
            >
              <Layers size={11} />
              <span>{activeEnvLabel}</span>
            </button>
          )}

          {sectionFilter !== '__all__' && (
            <button
              type="button"
              className="cmd-chip active"
              onClick={() => setSectionFilter('__all__')}
            >
              <span>Sezione: {sectionMap.get(sectionFilter)?.name || sectionFilter}</span>
              <X size={11} />
            </button>
          )}

          {contentTypeFilter !== 'all' && (
            <button
              type="button"
              className="cmd-chip active"
              onClick={() => setContentTypeFilter('all')}
            >
              <span>
                {contentTypeFilter === 'free-notes'
                  ? 'Solo note libere'
                  : contentTypeFilter === 'event-notes'
                    ? 'Note di riunioni'
                    : contentTypeFilter === 'events-only'
                      ? 'Eventi calendario'
                      : 'Note fissate'}
              </span>
              <X size={11} />
            </button>
          )}

          {noteFilter !== '__all__' && (
            <button
              type="button"
              className="cmd-chip active"
              onClick={() => setNoteFilter('__all__')}
            >
              <FileText size={11} />
              <span>
                Nota:{' '}
                {(notes.find((n) => n.id === noteFilter)?.title || 'Selezionata').slice(0, 22)}
              </span>
              <X size={11} />
            </button>
          )}

          {calendarFilter !== '__all__' && (
            <button
              type="button"
              className="cmd-chip active"
              onClick={() => setCalendarFilter('__all__')}
            >
              <Calendar size={11} />
              <span>
                {calendarFilterOptions.find((o) => o.value === calendarFilter)?.label || 'Calendario'}
              </span>
              <X size={11} />
            </button>
          )}

          {(dateFrom || dateTo) && (
            <button
              type="button"
              className="cmd-chip active"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
              }}
            >
              <Calendar size={11} />
              <span>
                {dateFrom && dateTo
                  ? `${format(parseISO(dateFrom), 'd MMM', { locale: it })} – ${format(parseISO(dateTo), 'd MMM yy', { locale: it })}`
                  : dateFrom
                    ? `Dal ${format(parseISO(dateFrom), 'd MMM yy', { locale: it })}`
                    : `Fino al ${format(parseISO(dateTo), 'd MMM yy', { locale: it })}`}
              </span>
              <X size={11} />
            </button>
          )}

          {personQuery.trim() && (
            <button
              type="button"
              className="cmd-chip active"
              onClick={() => setPersonQuery('')}
            >
              <Users size={11} />
              <span>Persona: {personQuery.trim()}</span>
              <X size={11} />
            </button>
          )}

          {activeFilterCount > 0 && (
            <button type="button" className="cmd-chip cmd-chip-reset" onClick={resetAllFilters}>
              <RotateCcw size={11} />
              <span>Azzera</span>
            </button>
          )}
        </div>

        {/* Collapsible Advanced Filters Panel */}
        {showFilters && (
          <div className="cmd-filters-panel">
            <div className="cmd-filters-grid">
              {/* 1. Ambiente */}
              <label className="cmd-filter-field">
                <span className="cmd-filter-label">Ambiente</span>
                <select
                  className="cmd-filter-select"
                  value={envFilter}
                  onChange={(e) => setEnvFilter(e.target.value)}
                >
                  <option value="__all__">Tutti gli ambienti (globale)</option>
                  {environments.map((env) => (
                    <option key={env.id} value={env.id}>
                      {env.name}
                      {env.id === activeEnvironmentId ? ' (attuale)' : ''}
                    </option>
                  ))}
                </select>
              </label>

              {/* 2. Sezione */}
              <label className="cmd-filter-field">
                <span className="cmd-filter-label">Sezione</span>
                <select
                  className="cmd-filter-select"
                  value={sectionFilter}
                  onChange={(e) => setSectionFilter(e.target.value)}
                >
                  <option value="__all__">Tutte le sezioni</option>
                  {scopedSections.map((sec) => {
                    const secEnvName =
                      envFilter === '__all__' && !sec.isDefault && sec.id !== 'giornata'
                        ? envMap.get(sec.environmentId || defaultEnvironmentId)?.name
                        : null;
                    return (
                      <option key={sec.id} value={sec.id}>
                        {sec.name}
                        {secEnvName ? ` (${secEnvName})` : ''}
                      </option>
                    );
                  })}
                </select>
              </label>

              {/* 3a. Tipo di contenuto */}
              <label className="cmd-filter-field">
                <span className="cmd-filter-label">Tipo contenuto</span>
                <select
                  className="cmd-filter-select"
                  value={contentTypeFilter}
                  onChange={(e) => setContentTypeFilter(e.target.value as SearchContentType)}
                >
                  <option value="all">Tutto (note + calendario)</option>
                  <option value="free-notes">Solo note libere</option>
                  <option value="event-notes">Solo note di riunioni</option>
                  <option value="events-only">Solo eventi calendario</option>
                  <option value="pinned">Solo note fissate (Pin)</option>
                </select>
              </label>

              {/* 3b. Nota specifica */}
              <label className="cmd-filter-field">
                <span className="cmd-filter-label">Nota specifica</span>
                <select
                  className="cmd-filter-select"
                  value={noteFilter}
                  onChange={(e) => setNoteFilter(e.target.value)}
                >
                  <option value="__all__">Tutte le note</option>
                  {scopedNotesForPicker.map((n) => {
                    const label =
                      (n.linkedEvent?.id && eventTitleOverrides[n.linkedEvent.id]?.trim()) ||
                      n.title.trim() ||
                      n.linkedEvent?.title?.trim() ||
                      'Nota senza titolo';
                    return (
                      <option key={n.id} value={n.id}>
                        {label.length > 36 ? `${label.slice(0, 36)}…` : label} ({n.dateIso})
                      </option>
                    );
                  })}
                </select>
              </label>

              {/* 4. Calendario / Tipo evento */}
              <label className="cmd-filter-field">
                <span className="cmd-filter-label">Calendario / Tipo evento</span>
                <select
                  className="cmd-filter-select"
                  value={calendarFilter}
                  onChange={(e) => setCalendarFilter(e.target.value)}
                >
                  {calendarFilterOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              {/* 5. Persone nella riunione */}
              <label className="cmd-filter-field">
                <span className="cmd-filter-label">Persone riunione (organizzatore / invitati)</span>
                <input
                  type="text"
                  className="cmd-filter-input"
                  placeholder="Nome o email partecipante..."
                  value={personQuery}
                  onChange={(e) => setPersonQuery(e.target.value)}
                />
              </label>
            </div>

            {/* People quick suggestions */}
            {suggestedPeople.length > 0 && (
              <div className="cmd-people-suggestions">
                <span className="cmd-filter-sublabel">
                  <Users size={11} /> Partecipanti:
                </span>
                {suggestedPeople.map((person) => (
                  <button
                    key={person}
                    type="button"
                    className="cmd-suggestion-chip"
                    onClick={() => setPersonQuery(person)}
                  >
                    {person}
                  </button>
                ))}
              </div>
            )}

            {/* 6. Range di date + preset rapidi */}
            <div className="cmd-date-range-row">
              <div className="cmd-date-inputs">
                <label className="cmd-filter-field cmd-date-field">
                  <span className="cmd-filter-label">Dal</span>
                  <input
                    type="date"
                    className="cmd-filter-input"
                    value={dateFrom}
                    max={dateTo || undefined}
                    onChange={(e) => setDateFrom(e.target.value)}
                  />
                </label>
                <label className="cmd-filter-field cmd-date-field">
                  <span className="cmd-filter-label">Al</span>
                  <input
                    type="date"
                    className="cmd-filter-input"
                    value={dateTo}
                    min={dateFrom || undefined}
                    onChange={(e) => setDateTo(e.target.value)}
                  />
                </label>
              </div>
              <div className="cmd-date-presets">
                <button
                  type="button"
                  className={`cmd-preset-btn ${dateFrom === todayIso && dateTo === todayIso ? 'active' : ''}`}
                  onClick={() => applyDatePreset('today')}
                >
                  Oggi
                </button>
                <button
                  type="button"
                  className="cmd-preset-btn"
                  onClick={() => applyDatePreset('7d')}
                >
                  7 gg
                </button>
                <button
                  type="button"
                  className="cmd-preset-btn"
                  onClick={() => applyDatePreset('month')}
                >
                  Mese
                </button>
                <button
                  type="button"
                  className="cmd-preset-btn"
                  onClick={() => applyDatePreset('30d')}
                >
                  30 gg
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Result Count Header */}
        <div className="cmd-results-meta">
          <span>
            {results.length === 0
              ? 'Nessun risultato'
              : results.length === 1
                ? '1 risultato'
                : `${results.length} risultati`}
            {results.length === 50 ? ' (primi 50)' : ''}
          </span>
          {!isGlobalEnv && environments.length > 1 && (
            <button
              type="button"
              className="cmd-global-link"
              onClick={() => setEnvFilter('__all__')}
            >
              Cerca in tutti gli ambienti →
            </button>
          )}
        </div>

        {/* Results List */}
        <div className="cmd-list">
          {results.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
              Nessun risultato trovato con i filtri selezionati.
            </div>
          ) : (
            results.map((item) => {
              const pal = SECTION_PALETTES[item.sectionColor] || SECTION_PALETTES.sage;
              const showEnvBadge = isGlobalEnv || item.envId !== activeEnvironmentId;
              return (
                <button
                  key={item.key}
                  type="button"
                  className="cmd-item cmd-result-item"
                  onClick={() => handleSelectItem(item)}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="cmd-result-title-row">
                      {item.pinned && (
                        <Pin size={11} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                      )}
                      <span className="cmd-result-title">{item.title}</span>
                    </div>
                    <div className="cmd-result-sub">
                      <span
                        className="section-dot"
                        style={{ background: pal.dot, width: 7, height: 7, flexShrink: 0 }}
                      />
                      <span>{item.sectionName}</span>
                      <span>·</span>
                      <span style={{ textTransform: 'capitalize' }}>
                        {format(parseISO(item.dateIso), 'd MMM yyyy', { locale: it })}
                      </span>
                      {item.kind === 'event' && (
                        <>
                          <span>·</span>
                          <span style={{ opacity: 0.85 }}>Evento calendario</span>
                        </>
                      )}
                      {showEnvBadge && (
                        <span className="cmd-env-pill">{item.envName}</span>
                      )}
                    </div>
                    {item.matchedPeople.length > 0 && (
                      <div className="cmd-result-people">
                        <Users size={10} />
                        <span>{item.matchedPeople.slice(0, 3).join(', ')}</span>
                      </div>
                    )}
                    {item.snippet && <div className="cmd-result-snippet">{item.snippet}</div>}
                  </div>
                  <div className="cmd-result-badges">
                    {item.provider && (
                      <span className={`provider-badge ${item.provider}`}>
                        {item.calendarLabel && item.calendarLabel.length <= 18
                          ? item.calendarLabel
                          : item.provider === 'google'
                            ? 'Google'
                            : 'Teams'}
                      </span>
                    )}
                    {item.people.length > 0 && (
                      <span className="cmd-people-count" title={item.people.join(', ')}>
                        <Users size={10} /> {item.people.length}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

/* ==================== NEW SECTION MODAL ==================== */
interface NewSectionModalProps {
  onClose: () => void;
  onCreate: (name: string, color: SectionColorKey) => void;
}

export const NewSectionModal: React.FC<NewSectionModalProps> = ({ onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [color, setColor] = useState<SectionColorKey>('blue');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onCreate(name.trim(), color);
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-card" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <div className="modal-header">
          <h2 className="modal-title">Nuova sezione personalizzata</h2>
          <button type="button" className="icon-btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
          Ogni sezione personalizzata avrà il proprio calendario interno (Mese / Sett. / Giorno) per
          organizzare gli appunti per data.
        </p>

        <div className="field-group">
          <label className="field-label">Nome sezione</label>
          <input
            autoFocus
            className="text-input"
            placeholder="es. Progetto Alpha, Clienti, Formazione..."
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="field-group">
          <label className="field-label">Colore tonale</label>
          <div className="color-swatches">
            {SECTION_COLOR_LIST.map((c) => (
              <button
                key={c.key}
                type="button"
                className={`color-swatch ${color === c.key ? 'selected' : ''}`}
                onClick={() => setColor(c.key)}
              >
                <span className="section-dot" style={{ background: c.dot }} />
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <button type="button" className="pill-btn" onClick={onClose}>
            Annulla
          </button>
          <button type="submit" className="pill-btn primary" disabled={!name.trim()}>
            Crea sezione
          </button>
        </div>
      </form>
    </div>
  );
};

/* ==================== SETTINGS & OAUTH MODAL ==================== */
export type SettingsModalTab = 'preferences' | 'account';

interface SettingsModalProps {
  initialTab?: SettingsModalTab;
  theme: ThemeMode;
  uiFontScale: UiFontScale;
  defaultNoteFontSize: number;
  defaultNoteFontFamily: string;
  defaultNoteLineHeight: string;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeUiFontScale: (scale: UiFontScale) => void;
  onChangeDefaultNoteFontSize: (size: number) => void;
  onChangeDefaultNoteFontFamily: (family: string) => void;
  onChangeDefaultNoteLineHeight: (lineHeight: string) => void;
  auth: AuthStatus;
  oauthConfig: OAuthConfig;
  syncState: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncedLabel: string | null;
  syncDiagnostics?: {
    driveFileId: string;
    sectionsCount: number;
    notesCount: number;
  } | null;
  error: string | null;
  loadingProvider: 'google' | 'microsoft' | null;
  onClose: () => void;
  onSaveOAuthConfig: (cfg: OAuthConfig) => Promise<void>;
  onLoginGoogle: () => Promise<void>;
  onLoginMicrosoft: () => Promise<void>;
  onLogout: (provider: 'google' | 'microsoft') => Promise<void>;
  onSyncNow: () => Promise<void>;
  onForcePushToDrive?: () => Promise<void>;
  onForcePullFromDrive?: () => Promise<void>;
  availableGoogleCalendars?: GoogleCalendarInfo[];
  activeEnvironmentName?: string;
  selectedGoogleCalendars?: SelectedGoogleCalendar[];
  loadingGoogleCalendars?: boolean;
  onRefreshGoogleCalendars?: () => Promise<void>;
  onChangeGoogleCalendars?: (next: SelectedGoogleCalendar[]) => void;
  environments?: WorkspaceEnvironment[];
  defaultDesktopEnvironmentId?: string;
  defaultMobileEnvironmentId?: string;
  onChangeDefaultEnvironment?: (device: 'desktop' | 'mobile', envId: string) => void;
}

const NOTE_GAP_PREVIEW: Record<string, string> = {
  '1.2': '4px',
  '1.5': '8px',
  '1.85': '12px',
  '2.15': '16px',
};

export const SettingsModal: React.FC<SettingsModalProps> = ({
  initialTab = 'preferences',
  theme,
  uiFontScale,
  defaultNoteFontSize,
  defaultNoteFontFamily,
  defaultNoteLineHeight,
  onChangeTheme,
  onChangeUiFontScale,
  onChangeDefaultNoteFontSize,
  onChangeDefaultNoteFontFamily,
  onChangeDefaultNoteLineHeight,
  auth,
  oauthConfig,
  syncState,
  lastSyncedLabel,
  syncDiagnostics,
  error,
  loadingProvider,
  onClose,
  onSaveOAuthConfig,
  onLoginGoogle,
  onLoginMicrosoft,
  onLogout,
  onSyncNow,
  onForcePushToDrive,
  onForcePullFromDrive,
  availableGoogleCalendars = [],
  activeEnvironmentName = 'Lavoro',
  selectedGoogleCalendars = [{ id: 'primary', provider: 'google' }],
  loadingGoogleCalendars = false,
  onRefreshGoogleCalendars,
  onChangeGoogleCalendars,
  environments = [],
  defaultDesktopEnvironmentId,
  defaultMobileEnvironmentId,
  onChangeDefaultEnvironment,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsModalTab>(initialTab);
  const [openPrefMenu, setOpenPrefMenu] = useState<
    'fontFamily' | 'fontSize' | 'lineHeight' | 'desktopEnv' | 'mobileEnv' | null
  >(null);
  const prefSectionRef = useRef<HTMLDivElement | null>(null);
  const [googleClientId, setGoogleClientId] = useState(oauthConfig.googleClientId);
  const googleClientSecret = oauthConfig.googleClientSecret;
  const [microsoftClientId, setMicrosoftClientId] = useState(oauthConfig.microsoftClientId);
  const [oauthWorkerUrl, setOauthWorkerUrl] = useState(oauthConfig.oauthWorkerUrl || '');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!openPrefMenu) return;
    const onOutside = (e: MouseEvent) => {
      if (prefSectionRef.current && !prefSectionRef.current.contains(e.target as Node)) {
        setOpenPrefMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPrefMenu(null);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [openPrefMenu]);

  const persistConfig = async () => {
    await onSaveOAuthConfig({
      googleClientId: googleClientId.trim(),
      googleClientSecret: googleClientSecret.trim(),
      microsoftClientId: microsoftClientId.trim(),
      oauthWorkerUrl: oauthWorkerUrl.trim().replace(/\/+$/, ''),
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };

  const hasNonDefaultPrefs =
    theme !== 'light' ||
    uiFontScale !== 'default' ||
    defaultNoteFontSize !== DEFAULT_FONT_SIZE ||
    defaultNoteFontFamily !== DEFAULT_FONT_FAMILY ||
    defaultNoteLineHeight !== DEFAULT_LINE_HEIGHT;

  const resetPreferences = () => {
    onChangeTheme('light');
    onChangeUiFontScale('default');
    onChangeDefaultNoteFontSize(DEFAULT_FONT_SIZE);
    onChangeDefaultNoteFontFamily(DEFAULT_FONT_FAMILY);
    onChangeDefaultNoteLineHeight(DEFAULT_LINE_HEIGHT);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 580 }}>
        <div className="modal-header">
          <h2 className="modal-title">
            {activeTab === 'preferences'
              ? 'Impostazioni'
              : 'Account, Google Drive & Calendari OAuth'}
          </h2>
          <button type="button" className="icon-btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="settings-tabs" role="tablist" aria-label="Sezioni impostazioni">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'preferences'}
            className={`settings-tab ${activeTab === 'preferences' ? 'active' : ''}`}
            onClick={() => setActiveTab('preferences')}
          >
            <SlidersHorizontal size={14} />
            Aspetto &amp; Note
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'account'}
            className={`settings-tab ${activeTab === 'account' ? 'active' : ''}`}
            onClick={() => setActiveTab('account')}
          >
            <Cloud size={14} />
            Account &amp; Sync
          </button>
        </div>

        {activeTab === 'preferences' ? (
          <>
            {/* Theme & UI Font Scale */}
            <div className="settings-section-card">
              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">
                    {theme === 'dark' ? <Moon size={14} /> : <Sun size={14} />}
                    Tema
                  </div>
                  <div className="settings-row-desc">
                    Scegli tra aspetto chiaro (predefinito) o scuro
                  </div>
                </div>
                <div className="settings-segmented" role="radiogroup" aria-label="Tema">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={theme === 'light'}
                    className={`settings-seg-btn ${theme === 'light' ? 'active' : ''}`}
                    onClick={() => onChangeTheme('light')}
                  >
                    <Sun size={13} />
                    Chiaro
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={theme === 'dark'}
                    className={`settings-seg-btn ${theme === 'dark' ? 'active' : ''}`}
                    onClick={() => onChangeTheme('dark')}
                  >
                    <Moon size={13} />
                    Scuro
                  </button>
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">
                    <Type size={14} />
                    Dimensione font interfaccia
                  </div>
                  <div className="settings-row-desc">
                    Adatta la grandezza dei testi di menu, barre e liste
                  </div>
                </div>
                <div
                  className="settings-segmented"
                  role="radiogroup"
                  aria-label="Dimensione font interfaccia"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={uiFontScale === 'small'}
                    className={`settings-seg-btn ${uiFontScale === 'small' ? 'active' : ''}`}
                    onClick={() => onChangeUiFontScale('small')}
                  >
                    Piccolo
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={uiFontScale === 'default'}
                    className={`settings-seg-btn ${uiFontScale === 'default' ? 'active' : ''}`}
                    onClick={() => onChangeUiFontScale('default')}
                  >
                    Predefinito
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={uiFontScale === 'large'}
                    className={`settings-seg-btn ${uiFontScale === 'large' ? 'active' : ''}`}
                    onClick={() => onChangeUiFontScale('large')}
                  >
                    Grande
                  </button>
                </div>
              </div>
            </div>

            <div ref={prefSectionRef} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Default Environment per Device */}
              {environments.length > 0 && onChangeDefaultEnvironment && (
                <div className="settings-section-card">
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">
                        <Monitor size={14} />
                        Ambiente all&apos;avvio su PC
                      </div>
                      <div className="settings-row-desc">
                        Ambiente aperto automaticamente quando accedi da desktop
                      </div>
                    </div>
                    <div className="m3-dropdown-anchor">
                      <button
                        type="button"
                        className={`m3-select-trigger settings-select-trigger ${
                          openPrefMenu === 'desktopEnv' ? 'open' : ''
                        }`}
                        style={{ minWidth: 150 }}
                        aria-haspopup="listbox"
                        aria-expanded={openPrefMenu === 'desktopEnv'}
                        onClick={() =>
                          setOpenPrefMenu((cur) => (cur === 'desktopEnv' ? null : 'desktopEnv'))
                        }
                      >
                        <span className="m3-select-trigger-label">
                          {environments.find((e) => e.id === defaultDesktopEnvironmentId)?.name ||
                            environments[0]?.name ||
                            'Lavoro'}
                        </span>
                        <ChevronDown
                          size={13}
                          className={`m3-dropdown-chevron ${
                            openPrefMenu === 'desktopEnv' ? 'open' : ''
                          }`}
                        />
                      </button>
                      {openPrefMenu === 'desktopEnv' && (
                        <div
                          className="m3-dropdown-menu right-aligned"
                          role="listbox"
                          aria-label="Ambiente predefinito su PC"
                          style={{ minWidth: 170 }}
                        >
                          {environments.map((env) => {
                            const isSelected = env.id === defaultDesktopEnvironmentId;
                            return (
                              <button
                                key={env.id}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                className={`m3-dropdown-item ${isSelected ? 'selected' : ''}`}
                                onClick={() => {
                                  onChangeDefaultEnvironment('desktop', env.id);
                                  setOpenPrefMenu(null);
                                }}
                              >
                                <span className="m3-dropdown-item-main">{env.name}</span>
                                {isSelected && <Check size={13} className="m3-dropdown-check" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">
                        <Smartphone size={14} />
                        Ambiente all&apos;avvio su Mobile
                      </div>
                      <div className="settings-row-desc">
                        Ambiente aperto automaticamente quando accedi da smartphone
                      </div>
                    </div>
                    <div className="m3-dropdown-anchor">
                      <button
                        type="button"
                        className={`m3-select-trigger settings-select-trigger ${
                          openPrefMenu === 'mobileEnv' ? 'open' : ''
                        }`}
                        style={{ minWidth: 150 }}
                        aria-haspopup="listbox"
                        aria-expanded={openPrefMenu === 'mobileEnv'}
                        onClick={() =>
                          setOpenPrefMenu((cur) => (cur === 'mobileEnv' ? null : 'mobileEnv'))
                        }
                      >
                        <span className="m3-select-trigger-label">
                          {environments.find((e) => e.id === defaultMobileEnvironmentId)?.name ||
                            environments[0]?.name ||
                            'Personale'}
                        </span>
                        <ChevronDown
                          size={13}
                          className={`m3-dropdown-chevron ${
                            openPrefMenu === 'mobileEnv' ? 'open' : ''
                          }`}
                        />
                      </button>
                      {openPrefMenu === 'mobileEnv' && (
                        <div
                          className="m3-dropdown-menu right-aligned"
                          role="listbox"
                          aria-label="Ambiente predefinito su Mobile"
                          style={{ minWidth: 170 }}
                        >
                          {environments.map((env) => {
                            const isSelected = env.id === defaultMobileEnvironmentId;
                            return (
                              <button
                                key={env.id}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                className={`m3-dropdown-item ${isSelected ? 'selected' : ''}`}
                                onClick={() => {
                                  onChangeDefaultEnvironment('mobile', env.id);
                                  setOpenPrefMenu(null);
                                }}
                              >
                                <span className="m3-dropdown-item-main">{env.name}</span>
                                {isSelected && <Check size={13} className="m3-dropdown-check" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Default Note Typography */}
              <div className="settings-section-card">
              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">
                    <Type size={14} />
                    Carattere (font) predefinito
                  </div>
                  <div className="settings-row-desc">
                    Stile del carattere applicato di default a tutte le note
                  </div>
                </div>
                <div className="m3-dropdown-anchor">
                  <button
                    type="button"
                    className={`m3-dropdown-trigger settings-m3-trigger ${
                      openPrefMenu === 'fontFamily' ? 'open' : ''
                    }`}
                    aria-label="Carattere predefinito delle note"
                    aria-haspopup="listbox"
                    aria-expanded={openPrefMenu === 'fontFamily'}
                    onClick={() =>
                      setOpenPrefMenu((m) => (m === 'fontFamily' ? null : 'fontFamily'))
                    }
                  >
                    <span
                      style={{
                        fontFamily: resolveFontFamilyCss(defaultNoteFontFamily),
                        maxWidth: 130,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {(
                        FONT_FAMILY_OPTIONS.find((o) => o.value === defaultNoteFontFamily) ||
                        FONT_FAMILY_OPTIONS[0]
                      ).label}
                    </span>
                    <ChevronDown
                      size={13}
                      className={`m3-dropdown-chevron ${
                        openPrefMenu === 'fontFamily' ? 'open' : ''
                      }`}
                    />
                  </button>

                  {openPrefMenu === 'fontFamily' && (
                    <div
                      className="m3-dropdown-menu right-aligned"
                      style={{ minWidth: 195 }}
                      role="listbox"
                      aria-label="Carattere predefinito"
                    >
                      <div className="m3-dropdown-header">Carattere</div>
                      <div className="m3-dropdown-scroll" style={{ maxHeight: 220 }}>
                        {FONT_FAMILY_OPTIONS.map((opt) => {
                          const isSelected = defaultNoteFontFamily === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              className={`m3-dropdown-item ${isSelected ? 'active' : ''}`}
                              onClick={() => {
                                onChangeDefaultNoteFontFamily(opt.value);
                                setOpenPrefMenu(null);
                              }}
                            >
                              <span className="m3-dropdown-item-main">
                                <span style={{ fontFamily: opt.cssFamily }}>{opt.label}</span>
                                {opt.value === DEFAULT_FONT_FAMILY && (
                                  <span className="m3-dropdown-badge">Default</span>
                                )}
                              </span>
                              {isSelected && <Check size={12} />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">
                    <Type size={14} />
                    Dimensione font delle note
                  </div>
                  <div className="settings-row-desc">
                    Dimensione base applicata al testo di tutte le note
                  </div>
                </div>
                <div className="m3-dropdown-anchor">
                  <button
                    type="button"
                    className={`m3-dropdown-trigger settings-m3-trigger ${
                      openPrefMenu === 'fontSize' ? 'open' : ''
                    }`}
                    aria-label="Dimensione font predefinito delle note"
                    aria-haspopup="listbox"
                    aria-expanded={openPrefMenu === 'fontSize'}
                    onClick={() =>
                      setOpenPrefMenu((m) => (m === 'fontSize' ? null : 'fontSize'))
                    }
                  >
                    <span>{defaultNoteFontSize} px</span>
                    <ChevronDown
                      size={13}
                      className={`m3-dropdown-chevron ${openPrefMenu === 'fontSize' ? 'open' : ''}`}
                    />
                  </button>

                  {openPrefMenu === 'fontSize' && (
                    <div
                      className="m3-dropdown-menu font-size-menu right-aligned"
                      role="listbox"
                      aria-label="Dimensione font"
                    >
                      <div className="m3-dropdown-header">Dimensione testo</div>
                      <div className="m3-dropdown-scroll" style={{ maxHeight: 220 }}>
                        {FONT_SIZES.map((sz) => {
                          const isSelected = defaultNoteFontSize === sz;
                          return (
                            <button
                              key={sz}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              className={`m3-dropdown-item ${isSelected ? 'active' : ''}`}
                              onClick={() => {
                                onChangeDefaultNoteFontSize(sz);
                                setOpenPrefMenu(null);
                              }}
                            >
                              <span className="m3-dropdown-item-main">
                                <span style={{ fontWeight: 700 }}>{sz} px</span>
                                {sz === DEFAULT_FONT_SIZE && (
                                  <span className="m3-dropdown-badge">Default</span>
                                )}
                              </span>
                              {isSelected && <Check size={12} />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">
                    <AlignJustify size={14} />
                    Interlinea predefinita delle note
                  </div>
                  <div className="settings-row-desc">
                    Spaziatura tra righe e paragrafi di tutte le note
                  </div>
                </div>
                <div className="m3-dropdown-anchor">
                  <button
                    type="button"
                    className={`m3-dropdown-trigger settings-m3-trigger ${
                      openPrefMenu === 'lineHeight' ? 'open' : ''
                    }`}
                    aria-label="Interlinea predefinita delle note"
                    aria-haspopup="listbox"
                    aria-expanded={openPrefMenu === 'lineHeight'}
                    onClick={() =>
                      setOpenPrefMenu((m) => (m === 'lineHeight' ? null : 'lineHeight'))
                    }
                  >
                    <span>
                      {(
                        LINE_HEIGHT_OPTIONS.find((o) => o.value === defaultNoteLineHeight) ||
                        LINE_HEIGHT_OPTIONS[0]
                      ).label}
                    </span>
                    <ChevronDown
                      size={13}
                      className={`m3-dropdown-chevron ${
                        openPrefMenu === 'lineHeight' ? 'open' : ''
                      }`}
                    />
                  </button>

                  {openPrefMenu === 'lineHeight' && (
                    <div
                      className="m3-dropdown-menu line-height-menu right-aligned"
                      role="listbox"
                      aria-label="Opzioni interlinea"
                    >
                      <div className="m3-dropdown-header">Interlinea</div>
                      {LINE_HEIGHT_OPTIONS.map((opt) => {
                        const isSelected = defaultNoteLineHeight === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            className={`m3-dropdown-item ${isSelected ? 'active' : ''}`}
                            onClick={() => {
                              onChangeDefaultNoteLineHeight(opt.value);
                              setOpenPrefMenu(null);
                            }}
                          >
                            <span className="m3-dropdown-item-main">
                              <span>{opt.label}</span>
                              <span className="m3-dropdown-badge">{opt.value}</span>
                            </span>
                            {isSelected && <Check size={12} />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div
                className="settings-note-preview"
                style={{
                  fontFamily: resolveFontFamilyCss(defaultNoteFontFamily),
                  fontSize: `${defaultNoteFontSize}px`,
                  lineHeight: defaultNoteLineHeight,
                }}
              >
                <p style={{ marginBottom: NOTE_GAP_PREVIEW[defaultNoteLineHeight] || '4px' }}>
                  Anteprima del testo delle note con font {defaultNoteFontSize} px e interlinea{' '}
                  {defaultNoteLineHeight}.
                </p>
                <p>
                  Le preferenze vengono salvate e sincronizzate automaticamente su tutti i tuoi
                  dispositivi.
                </p>
              </div>
            </div>
            </div>

            {hasNonDefaultPrefs && (
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="button" className="pill-btn" onClick={resetPreferences}>
                  <RotateCcw size={13} />
                  Ripristina valori predefiniti
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            {error && <div className="error-banner">{error}</div>}

            {/* Google Account (Drive + Calendar) */}
        <div className="account-row">
          <div>
            <div style={{ fontWeight: 700, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 7 }}>
              <Calendar size={14} /> Google (Drive + Calendar)
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
              {auth.google.connected
                ? `${auth.google.name || 'Connesso'} (${auth.google.email || 'Account Google'})`
                : 'Sincronizza le note su Google Drive e importa Google Calendar'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {auth.google.connected ? (
              <>
                <button
                  type="button"
                  className="pill-btn tonal"
                  onClick={onSyncNow}
                  disabled={syncState === 'syncing'}
                >
                  <RefreshCw size={12} /> {syncState === 'syncing' ? 'Sync...' : 'Sync Drive'}
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => onLogout('google')}
                  title="Disconnetti Google"
                >
                  <LogOut size={12} />
                </button>
              </>
            ) : (
              <button
                type="button"
                className="pill-btn primary"
                disabled={loadingProvider !== null}
                onClick={async () => {
                  await persistConfig();
                  await onLoginGoogle();
                }}
              >
                <Cloud size={13} />
                {loadingProvider === 'google' ? 'Attesa browser...' : 'Accedi Google'}
              </button>
            )}
          </div>
        </div>

        {auth.google.connected && (
          <div
            className="info-box"
            style={{
              marginTop: -4,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              fontSize: 11.5,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', color: 'var(--text-secondary)' }}>
              {lastSyncedLabel && <span>Ultimo sync: <strong>{lastSyncedLabel}</strong></span>}
              {syncDiagnostics && (
                <>
                  <span>
                    Su Drive: <strong>{syncDiagnostics.sectionsCount}</strong> sez. ·{' '}
                    <strong>{syncDiagnostics.notesCount}</strong> note
                  </span>
                  {syncDiagnostics.driveFileId && (
                    <span title={syncDiagnostics.driveFileId}>
                      ID Drive: <code>{syncDiagnostics.driveFileId.slice(0, 10)}…</code>
                    </span>
                  )}
                </>
              )}
              <span>Versione: <code>v6-cloud</code></span>
            </div>
            {(onForcePushToDrive || onForcePullFromDrive) && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {onForcePushToDrive && (
                  <button
                    type="button"
                    className="pill-btn"
                    disabled={syncState === 'syncing'}
                    onClick={onForcePushToDrive}
                    title="Carica su Google Drive esattamente i dati presenti su questo dispositivo"
                  >
                    Invia questo dispositivo su Drive
                  </button>
                )}
                {onForcePullFromDrive && (
                  <button
                    type="button"
                    className="pill-btn"
                    disabled={syncState === 'syncing'}
                    onClick={onForcePullFromDrive}
                    title="Scarica da Google Drive e sostituisce completamente la copia locale"
                  >
                    Ricarica da Drive
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {auth.google.connected && onChangeGoogleCalendars && (
          <div className="gcal-selector-card">
            <div className="gcal-selector-head">
              <div>
                <div className="gcal-selector-title">
                  <Calendar size={13} />
                  Calendari Google · Ambiente «{activeEnvironmentName}»
                </div>
                <div className="gcal-selector-desc">
                  Scegli quali calendari Google mostrare nell&apos;ambiente «{activeEnvironmentName}»
                </div>
              </div>
              {onRefreshGoogleCalendars && (
                <button
                  type="button"
                  className="icon-btn-sm"
                  title="Aggiorna elenco calendari Google"
                  disabled={loadingGoogleCalendars}
                  onClick={() => onRefreshGoogleCalendars()}
                >
                  <RefreshCw size={13} className={loadingGoogleCalendars ? 'spin' : ''} />
                </button>
              )}
            </div>

            {loadingGoogleCalendars && availableGoogleCalendars.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 2px' }}>
                Caricamento calendari Google...
              </div>
            ) : availableGoogleCalendars.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 2px' }}>
                Nessun calendario trovato. Clicca il pulsante aggiorna qui sopra.
              </div>
            ) : (
              <div className="gcal-selector-list">
                {availableGoogleCalendars.map((cal) => {
                  const sel = selectedGoogleCalendars.find((c) => c.id === cal.id);
                  const isEnabled = Boolean(sel);
                  const toggleCal = () => {
                    if (isEnabled) {
                      onChangeGoogleCalendars(
                        selectedGoogleCalendars.filter((c) => c.id !== cal.id)
                      );
                    } else {
                      const autoProvider: 'google' | 'teams' = /teams|lavoro|work|outlook/i.test(
                        cal.summary
                      )
                        ? 'teams'
                        : 'google';
                      onChangeGoogleCalendars([
                        ...selectedGoogleCalendars,
                        { id: cal.id, provider: autoProvider },
                      ]);
                    }
                  };
                  return (
                    <div
                      key={cal.id}
                      className={`gcal-selector-row ${isEnabled ? 'enabled' : ''}`}
                    >
                      <button
                        type="button"
                        className="gcal-selector-main"
                        onClick={toggleCal}
                        aria-pressed={isEnabled}
                      >
                        <span className={`link-sync-check ${isEnabled ? 'checked' : ''}`}>
                          {isEnabled && <Check size={11} strokeWidth={3} />}
                        </span>
                        <span
                          className="section-dot"
                          style={{
                            background: cal.backgroundColor || 'var(--accent)',
                            width: 9,
                            height: 9,
                          }}
                        />
                        <span className="gcal-selector-name">{cal.summary}</span>
                        {cal.primary && <span className="m3-dropdown-badge">Principale</span>}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Microsoft Teams Account */}
        <div className="account-row">
          <div>
            <div style={{ fontWeight: 700, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 7 }}>
              <Video size={14} /> Microsoft Teams (Graph API OAuth)
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
              {auth.microsoft.connected
                ? `${auth.microsoft.name || 'Connesso'} (${auth.microsoft.email || 'Account Microsoft'})`
                : 'Importa direttamente le riunioni Teams dal tuo calendario Microsoft 365'}
            </div>
          </div>
          <div>
            {auth.microsoft.connected ? (
              <button
                type="button"
                className="pill-btn"
                onClick={() => onLogout('microsoft')}
                title="Disconnetti Microsoft Teams"
              >
                <LogOut size={12} /> Disconnetti
              </button>
            ) : (
              <button
                type="button"
                className="pill-btn tonal"
                disabled={loadingProvider !== null}
                onClick={async () => {
                  await persistConfig();
                  await onLoginMicrosoft();
                }}
              >
                {loadingProvider === 'microsoft' ? 'Attesa browser...' : 'Collega Teams'}
              </button>
            )}
          </div>
        </div>

        {/* Advanced OAuth Configuration (hidden by default for clean consumer UI) */}
        <details style={{ marginTop: 2 }}>
          <summary
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '4px 2px',
            }}
          >
            Impostazioni avanzate OAuth (Google / Microsoft Azure)
          </summary>
          <div className="info-box" style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
            <div className="field-group">
              <label className="field-label">Google OAuth Client ID</label>
              <input
                className="text-input"
                placeholder="123456789-xxxx.apps.googleusercontent.com"
                value={googleClientId}
                onChange={(e) => setGoogleClientId(e.target.value)}
              />
            </div>
            <div className="field-group">
              <label className="field-label">Cloudflare Worker URL (login Google permanente)</label>
              <input
                className="text-input"
                placeholder="https://giorno-oauth-worker.tuo-subdominio.workers.dev"
                value={oauthWorkerUrl}
                onChange={(e) => setOauthWorkerUrl(e.target.value)}
              />
            </div>
            <div className="field-group">
              <label className="field-label">Microsoft Azure App Client ID (per Teams)</label>
              <input
                className="text-input"
                placeholder="00000000-0000-0000-0000-000000000000"
                value={microsoftClientId}
                onChange={(e) => setMicrosoftClientId(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                Redirect URI:{' '}
                <code>
                  {typeof window !== 'undefined' && !('__TAURI_INTERNALS__' in window)
                    ? `${window.location.origin}${window.location.pathname}`
                    : 'http://127.0.0.1'}
                </code>
              </span>
              <button type="button" className="pill-btn tonal" onClick={persistConfig} style={{ flexShrink: 0 }}>
                {saved ? 'Salvato!' : 'Salva'}
              </button>
            </div>
          </div>
        </details>
          </>
        )}
      </div>
    </div>
  );
};

/* ==================== CONFIRM MODAL ==================== */
interface ConfirmModalProps {
  title: string;
  message: string;
  confirmLabel?: string;
  secondaryLabel?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  onSecondary?: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  title,
  message,
  confirmLabel = 'Conferma',
  secondaryLabel,
  danger = true,
  onCancel,
  onConfirm,
  onSecondary,
}) => {
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <div className="modal-header">
          <h2 className="modal-title">{title}</h2>
          <button type="button" className="icon-btn-sm" onClick={onCancel}>
            <X size={16} />
          </button>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          {message}
        </p>
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            flexWrap: 'wrap',
            gap: 8,
            marginTop: 6,
          }}
        >
          <button type="button" className="pill-btn" onClick={onCancel}>
            Annulla
          </button>
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              className="pill-btn tonal"
              onClick={() => {
                onSecondary();
                onCancel();
              }}
            >
              {secondaryLabel}
            </button>
          )}
          <button
            type="button"
            className="pill-btn primary"
            style={danger ? { background: 'var(--danger)', color: '#fff' } : undefined}
            onClick={() => {
              onConfirm();
              onCancel();
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
