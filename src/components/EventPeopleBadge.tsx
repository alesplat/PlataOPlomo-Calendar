import React, { useEffect, useRef, useState } from 'react';
import { Crown, Users } from 'lucide-react';

interface EventPeopleBadgeProps {
  organizer?: string | null;
  attendees?: string[];
}

export const EventPeopleBadge: React.FC<EventPeopleBadgeProps> = ({
  organizer,
  attendees = [],
}) => {
  const cleanOrg = organizer?.trim() || '';
  const cleanAttendees = attendees.map((a) => a.trim()).filter(Boolean);
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!cleanOrg && cleanAttendees.length === 0) return null;

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    setOpen((prev) => {
      const next = !prev;
      if (next && wrapRef.current) {
        const rect = wrapRef.current.getBoundingClientRect();
        setAlignRight(rect.left + 260 > window.innerWidth - 12);
      }
      return next;
    });
  };

  return (
    <div ref={wrapRef} className="m3-dropdown-anchor event-people-anchor">
      <button
        type="button"
        className={`event-people-pill ${open ? 'open' : ''}`}
        onClick={toggle}
        onMouseDown={(e) => e.stopPropagation()}
        title={
          cleanOrg
            ? `Organizzatore: ${cleanOrg}${cleanAttendees.length > 0 ? ` · ${cleanAttendees.length} invitati` : ''}`
            : `${cleanAttendees.length} invitati`
        }
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Users size={11} />
        {cleanAttendees.length > 0 && <span>{cleanAttendees.length}</span>}
      </button>

      {open && (
        <div
          className={`m3-dropdown-menu event-people-popover ${alignRight ? 'right-aligned' : ''}`}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {cleanOrg && (
            <div className="event-people-section">
              <div className="m3-dropdown-header">Organizzatore</div>
              <div className="event-people-org-row">
                <Crown size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                <span>{cleanOrg}</span>
              </div>
            </div>
          )}

          {cleanAttendees.length > 0 && (
            <div className="event-people-section">
              <div className="m3-dropdown-header">Invitati ({cleanAttendees.length})</div>
              <div className="event-people-list">
                {cleanAttendees.map((person, idx) => (
                  <div key={`${person}-${idx}`} className="event-people-item">
                    {person}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
