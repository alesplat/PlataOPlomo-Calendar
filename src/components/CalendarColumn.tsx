import React, { useMemo } from 'react';
import {
  addDays,
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  getISOWeek,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from 'date-fns';
import { it } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Plus, FileText, Video } from 'lucide-react';
import type { CalendarEvent, Granularity, Note, Section } from '../types';

export const NOTE_DRAG_MIME = 'application/x-giorno-note-id';

interface CalendarColumnProps {
  activeSection: Section;
  selectedDateIso: string;
  granularity: Granularity;
  onChangeGranularity: (g: Granularity) => void;
  onSelectDate: (iso: string) => void;
  notesInSection: Note[];
  eventsForDate: CalendarEvent[];
  allEvents: CalendarEvent[];
  activeNoteId: string | null;
  onSelectNote: (noteId: string) => void;
  onJumpToSectionNote: (note: Note) => void;
  onOpenOrCreateEventNote: (event: CalendarEvent) => void;
  onCreateFreeNote: () => void;
}

const WEEKDAYS_IT = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];

export const CalendarColumn: React.FC<CalendarColumnProps> = ({
  activeSection,
  selectedDateIso,
  granularity,
  onChangeGranularity,
  onSelectDate,
  notesInSection,
  eventsForDate,
  allEvents,
  activeNoteId,
  onSelectNote,
  onJumpToSectionNote,
  onOpenOrCreateEventNote,
  onCreateFreeNote,
}) => {
  const selectedDate = useMemo(() => parseISO(selectedDateIso), [selectedDateIso]);
  const todayIso = format(new Date(), 'yyyy-MM-dd');

  // Set of dates that have notes in the active section (or events if in default Giornata)
  const datesWithContent = useMemo(() => {
    const set = new Set<string>();
    for (const n of notesInSection) {
      if (!n.deleted) set.add(n.dateIso);
    }
    if (activeSection.isDefault) {
      for (const ev of allEvents) {
        set.add(ev.dateIso);
      }
    }
    return set;
  }, [notesInSection, allEvents, activeSection.isDefault]);

  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(selectedDate), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(selectedDate), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [selectedDate]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(selectedDate, { weekStartsOn: 1 });
    const end = endOfWeek(selectedDate, { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [selectedDate]);

  const notesForSelectedDay = useMemo(
    () => notesInSection.filter((n) => n.dateIso === selectedDateIso && !n.deleted),
    [notesInSection, selectedDateIso]
  );

  // In Giornata, map each synced event to at most one primary note so extra notes are never hidden
  const { eventNoteMap, primaryEventNoteIds } = useMemo(() => {
    const map = new Map<string, Note>();
    const usedIds = new Set<string>();
    if (activeSection.isDefault) {
      const syncedIds = new Set(eventsForDate.map((e) => e.id));
      for (const n of notesForSelectedDay) {
        const evId = n.linkedEvent?.id;
        if (evId && syncedIds.has(evId) && !map.has(evId)) {
          map.set(evId, n);
          usedIds.add(n.id);
        }
      }
    }
    return { eventNoteMap: map, primaryEventNoteIds: usedIds };
  }, [activeSection.isDefault, eventsForDate, notesForSelectedDay]);

  const freeOrSectionNotes = useMemo(() => {
    if (!activeSection.isDefault) return notesForSelectedDay;
    return notesForSelectedDay.filter((n) => !primaryEventNoteIds.has(n.id));
  }, [activeSection.isDefault, notesForSelectedDay, primaryEventNoteIds]);

  // Notes in the same section on OTHER dates, so switching sections never makes notes appear "gone"
  const otherDateNotesInSection = useMemo(
    () =>
      notesInSection
        .filter((n) => !n.deleted && n.dateIso !== selectedDateIso)
        .sort(
          (a, b) =>
            b.dateIso.localeCompare(a.dateIso) || b.updatedAt.localeCompare(a.updatedAt)
        )
        .slice(0, 15),
    [notesInSection, selectedDateIso]
  );

  const handleNoteDragStart = (e: React.DragEvent, noteId: string) => {
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData(NOTE_DRAG_MIME, noteId);
    e.dataTransfer.setData('text/plain', noteId);
  };

  return (
    <section className="calendar-col">
      {/* Granularity Switcher */}
      <div className="segmented-control" role="tablist" aria-label="Granularità calendario">
        <button
          type="button"
          className={`seg-btn ${granularity === 'month' ? 'active' : ''}`}
          onClick={() => onChangeGranularity('month')}
        >
          Mese
        </button>
        <button
          type="button"
          className={`seg-btn ${granularity === 'week' ? 'active' : ''}`}
          onClick={() => onChangeGranularity('week')}
        >
          Sett.
        </button>
        <button
          type="button"
          className={`seg-btn ${granularity === 'day' ? 'active' : ''}`}
          onClick={() => onChangeGranularity('day')}
        >
          Giorno
        </button>
      </div>

      {/* Month Granularity */}
      {granularity === 'month' && (
        <div className="mini-cal-card">
          <div className="mini-cal-header">
            <div className="cal-nav-group">
              <button
                type="button"
                className="icon-btn-sm"
                title="Mese precedente"
                onClick={() => onSelectDate(format(subMonths(selectedDate, 1), 'yyyy-MM-dd'))}
              >
                <ChevronLeft size={15} />
              </button>
              <span className="cal-month-title">
                {format(selectedDate, 'MMM yyyy', { locale: it })}
              </span>
              <button
                type="button"
                className="icon-btn-sm"
                title="Mese successivo"
                onClick={() => onSelectDate(format(addMonths(selectedDate, 1), 'yyyy-MM-dd'))}
              >
                <ChevronRight size={15} />
              </button>
            </div>
            <button
              type="button"
              className="oggi-btn"
              onClick={() => onSelectDate(todayIso)}
            >
              Oggi
            </button>
          </div>

          <div className="cal-weekdays">
            {WEEKDAYS_IT.map((d, idx) => (
              <span key={idx}>{d}</span>
            ))}
          </div>

          <div className="cal-grid">
            {monthDays.map((day) => {
              const iso = format(day, 'yyyy-MM-dd');
              const isSelected = iso === selectedDateIso;
              const isToday = iso === todayIso;
              const inMonth = isSameMonth(day, selectedDate);
              const hasDot = datesWithContent.has(iso);
              return (
                <button
                  key={iso}
                  type="button"
                  className={`cal-day ${!inMonth ? 'other-month' : ''} ${
                    isToday ? 'is-today' : ''
                  } ${isSelected ? 'selected' : ''}`}
                  onClick={() => onSelectDate(iso)}
                >
                  <span>{format(day, 'd')}</span>
                  {hasDot && <span className="cal-dot" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Week Granularity */}
      {granularity === 'week' && (
        <div className="mini-cal-card">
          <div className="mini-cal-header">
            <div className="cal-nav-group">
              <button
                type="button"
                className="icon-btn-sm"
                title="Settimana precedente"
                onClick={() => onSelectDate(format(subWeeks(selectedDate, 1), 'yyyy-MM-dd'))}
              >
                <ChevronLeft size={15} />
              </button>
              <span className="cal-month-title">
                Sett. {getISOWeek(selectedDate)} · {format(selectedDate, 'MMM', { locale: it })}
              </span>
              <button
                type="button"
                className="icon-btn-sm"
                title="Settimana successiva"
                onClick={() => onSelectDate(format(addWeeks(selectedDate, 1), 'yyyy-MM-dd'))}
              >
                <ChevronRight size={15} />
              </button>
            </div>
            <button type="button" className="oggi-btn" onClick={() => onSelectDate(todayIso)}>
              Oggi
            </button>
          </div>

          <div className="week-strip">
            {weekDays.map((day) => {
              const iso = format(day, 'yyyy-MM-dd');
              const isSelected = iso === selectedDateIso;
              const hasDot = datesWithContent.has(iso);
              return (
                <button
                  key={iso}
                  type="button"
                  className={`week-chip ${isSelected ? 'selected' : ''}`}
                  onClick={() => onSelectDate(iso)}
                >
                  <span className="week-chip-dow">
                    {format(day, 'EEE', { locale: it }).slice(0, 3)}
                  </span>
                  <span className="week-chip-num">{format(day, 'd')}</span>
                  {hasDot && <span className="cal-dot" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Day Stepper & Items */}
      <div className="day-pane">
        <div className="day-stepper">
          <button
            type="button"
            className="icon-btn-sm"
            title="Giorno precedente"
            onClick={() => onSelectDate(format(subDays(selectedDate, 1), 'yyyy-MM-dd'))}
          >
            <ChevronLeft size={16} />
          </button>
          <span className="day-stepper-label">
            {format(selectedDate, 'EEE d MMM', { locale: it })}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            {granularity === 'day' && selectedDateIso !== todayIso && (
              <button type="button" className="oggi-btn" onClick={() => onSelectDate(todayIso)}>
                Oggi
              </button>
            )}
            <button
              type="button"
              className="icon-btn-sm"
              title="Giorno successivo"
              onClick={() => onSelectDate(format(addDays(selectedDate, 1), 'yyyy-MM-dd'))}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        <div className="day-items-scroll">
          {/* In Giornata: show synced Calendar & Teams appointments */}
          {activeSection.isDefault && eventsForDate.length > 0 && (
            <>
              <div className="day-group-label">Appuntamenti</div>
              {eventsForDate.map((ev) => {
                const linkedNote = eventNoteMap.get(ev.id);
                const isSelected = linkedNote?.id === activeNoteId;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    draggable={Boolean(linkedNote)}
                    onDragStart={
                      linkedNote ? (e) => handleNoteDragStart(e, linkedNote.id) : undefined
                    }
                    className={`day-card ${isSelected ? 'selected' : ''}`}
                    onClick={() => onOpenOrCreateEventNote(ev)}
                  >
                    <div className="day-card-top">
                      <span className="day-card-title">{ev.title}</span>
                      <span className="day-card-time">{ev.startTime}</span>
                    </div>
                    <div className="day-card-meta">
                      <span className={`provider-badge ${ev.provider}`}>
                        <Video size={10} />
                        {ev.provider === 'google' ? 'Google Calendar' : 'Teams'}
                      </span>
                      {linkedNote && (
                        <span style={{ fontSize: 9.5, opacity: 0.75 }}>Con appunti</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </>
          )}

          {/* Notes in the current section for this day */}
          <div className="day-group-label">
            {activeSection.isDefault ? 'Note libere' : `Note · ${activeSection.name}`}
          </div>

          {freeOrSectionNotes.length === 0 ? (
            <div
              style={{
                padding: '10px 10px',
                fontSize: 11,
                color: 'var(--text-muted)',
                textAlign: 'center',
              }}
            >
              Nessuna nota per questa data
            </div>
          ) : (
            freeOrSectionNotes.map((note) => {
              const isSelected = note.id === activeNoteId;
              return (
                <button
                  key={note.id}
                  type="button"
                  draggable
                  onDragStart={(e) => handleNoteDragStart(e, note.id)}
                  title="Trascina su una sezione a sinistra per spostare (tieni premuto Alt o Ctrl per copiare)"
                  className={`day-card ${isSelected ? 'selected' : ''}`}
                  onClick={() => onSelectNote(note.id)}
                >
                  <div className="day-card-top">
                    <span className="day-card-title">
                      {note.title.trim() || 'Nota senza titolo'}
                    </span>
                    <FileText size={12} style={{ opacity: 0.6, flexShrink: 0 }} />
                  </div>
                  {note.linkedEvent && (
                    <div className="day-card-meta">
                      <span className={`provider-badge ${note.linkedEvent.provider}`}>
                        {note.linkedEvent.provider === 'google' ? 'Google' : 'Teams'} ·{' '}
                        {note.linkedEvent.startTime}
                      </span>
                    </div>
                  )}
                </button>
              );
            })
          )}

          {/* Notes in the same section on other dates so nothing ever looks "missing" */}
          {otherDateNotesInSection.length > 0 && (
            <>
              <div className="day-group-label" style={{ marginTop: 6 }}>
                Altre date · {activeSection.name}
              </div>
              {otherDateNotesInSection.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  draggable
                  onDragStart={(e) => handleNoteDragStart(e, note.id)}
                  title="Clicca per andare alla data della nota, oppure trascina su un'altra sezione"
                  className="day-card other-date-card"
                  onClick={() => onJumpToSectionNote(note)}
                >
                  <div className="day-card-top">
                    <span className="day-card-title">
                      {note.title.trim() || 'Nota senza titolo'}
                    </span>
                    <span className="day-card-time" style={{ textTransform: 'capitalize' }}>
                      {format(parseISO(note.dateIso), 'd MMM', { locale: it })}
                    </span>
                  </div>
                </button>
              ))}
            </>
          )}
        </div>

        <button type="button" className="new-note-btn" onClick={onCreateFreeNote}>
          <Plus size={15} />
          <span>Nuova nota</span>
        </button>
      </div>
    </section>
  );
};
