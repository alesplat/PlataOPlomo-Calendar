import type React from 'react';
import type { CalendarEvent, GoogleCalendarInfo } from '../types';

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
    const rest = ev.id.slice(5);
    if (!rest.includes('_')) {
      const primary = availableGoogleCalendars.find((c) => c.id === 'primary' || c.primary);
      if (primary) return primary;
    } else {
      const matched = availableGoogleCalendars.find(
        (c) => !c.primary && c.id !== 'primary' && ev.id.startsWith(`gcal_${c.id.slice(0, 10)}_`)
      );
      if (matched) return matched;
    }
  }
  return undefined;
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
