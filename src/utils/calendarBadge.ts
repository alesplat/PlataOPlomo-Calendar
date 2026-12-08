import type React from 'react';
import type {
  CalendarEvent,
  GoogleCalendarInfo,
  Note,
  SelectedGoogleCalendar,
  WorkspaceEnvironment,
} from '../types';

export const OFFICIAL_TEAMS_COLOR = '#6264A7';

export interface ResolvedCalendarBadge {
  label: string;
  color?: string;
  dotColor?: string;
  style?: React.CSSProperties;
  isOfficialTeams: boolean;
}

export function findGoogleCalendarForEvent(
  ev: CalendarEvent,
  availableGoogleCalendars: GoogleCalendarInfo[] = []
): GoogleCalendarInfo | undefined {
  if (ev.id.startsWith('teams_') || ev.calendarId === 'ms_teams') {
    return undefined;
  }
  if (ev.calendarId) {
    const exact = availableGoogleCalendars.find(
      (c) => c.id === ev.calendarId || (ev.calendarId === 'primary' && c.primary)
    );
    if (exact) return exact;
  }
  if (ev.id.startsWith('gcal_')) {
    const matchedSecondary = availableGoogleCalendars.find(
      (c) => !c.primary && c.id !== 'primary' && ev.id.startsWith(`gcal_${c.id.slice(0, 10)}_`)
    );
    if (matchedSecondary) return matchedSecondary;
    const primary = availableGoogleCalendars.find((c) => c.id === 'primary' || c.primary);
    if (primary) return primary;
  }
  return undefined;
}

export function eventIdBelongsToCalendar(
  eventId: string,
  calId: string,
  availableGoogleCalendars: GoogleCalendarInfo[] = [],
  notes: Note[] = []
): boolean {
  for (const n of notes) {
    if (n.linkedEvent?.id === eventId && n.linkedEvent.calendarId) {
      return n.linkedEvent.calendarId === calId;
    }
  }
  if (calId === 'ms_teams') {
    return eventId.startsWith('teams_');
  }
  if (calId !== 'primary') {
    return eventId.startsWith(`gcal_${calId.slice(0, 10)}_`);
  }
  if (!eventId.startsWith('gcal_')) return false;
  const matchesOther = availableGoogleCalendars.some(
    (c) => !c.primary && c.id !== 'primary' && eventId.startsWith(`gcal_${c.id.slice(0, 10)}_`)
  );
  return !matchesOther;
}

export function isCalendarEventEnabledInEnvironment(
  ev: CalendarEvent,
  env: WorkspaceEnvironment | undefined,
  defaultEnvironmentId: string,
  globalGoogleCalendars: SelectedGoogleCalendar[],
  availableGoogleCalendars: GoogleCalendarInfo[] = []
): boolean {
  if (!env) return true;
  const isOfficialTeams = ev.id.startsWith('teams_') || ev.calendarId === 'ms_teams';
  if (isOfficialTeams) {
    return env.includeTeams !== false;
  }

  const envCals =
    env.googleCalendars !== undefined
      ? env.googleCalendars
      : env.id === defaultEnvironmentId
        ? globalGoogleCalendars
        : [];
  if (envCals.length === 0) return false;

  return envCals.some((cal) => {
    if (ev.calendarId) {
      if (ev.calendarId === cal.id) return true;
      if (cal.id === 'primary') {
        const primaryInfo = availableGoogleCalendars.find((c) => c.primary || c.id === 'primary');
        if (primaryInfo?.summary && ev.calendarId === primaryInfo.summary) return true;
      }
      return false;
    }
    return eventIdBelongsToCalendar(ev.id, cal.id, availableGoogleCalendars);
  });
}

export function buildCalendarBadgeStyle(color?: string): React.CSSProperties | undefined {
  if (!color) return undefined;
  return {
    background: `color-mix(in srgb, ${color} 18%, var(--surface-sheet))`,
    color: `color-mix(in srgb, ${color} 72%, var(--text-primary))`,
    border: `1px solid color-mix(in srgb, ${color} 34%, transparent)`,
  };
}

export function resolveCalendarBadge(
  ev: CalendarEvent,
  availableGoogleCalendars: GoogleCalendarInfo[] = []
): ResolvedCalendarBadge {
  const isOfficialTeams = ev.id.startsWith('teams_') || ev.calendarId === 'ms_teams';
  if (isOfficialTeams) {
    const color = ev.calendarColor || OFFICIAL_TEAMS_COLOR;
    return {
      label: ev.calendarName || 'Microsoft Teams',
      color,
      dotColor: color,
      style: buildCalendarBadgeStyle(color),
      isOfficialTeams: true,
    };
  }

  const gcal = findGoogleCalendarForEvent(ev, availableGoogleCalendars);
  const label =
    gcal?.summary ||
    ev.calendarName ||
    (ev.provider === 'teams' ? 'Teams' : 'Google Calendar');
  const color = gcal?.backgroundColor || ev.calendarColor;

  return {
    label,
    color,
    dotColor: color,
    style: buildCalendarBadgeStyle(color),
    isOfficialTeams: false,
  };
}
