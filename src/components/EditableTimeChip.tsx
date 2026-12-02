import React, { useEffect, useRef, useState } from 'react';
import { Check, Clock } from 'lucide-react';

interface EditableTimeChipProps {
  startTime: string;
  endTime?: string;
  onChangeTime: (nextStart: string, nextEnd: string) => void;
  title?: string;
}

function normalizeTimeForInput(raw: string | undefined): string {
  if (!raw) return '';
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '';
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

export const EditableTimeChip: React.FC<EditableTimeChipProps> = ({
  startTime,
  endTime = '',
  onChangeTime,
  title = 'Clicca per modificare l’orario solo in Giorno',
}) => {
  const [editing, setEditing] = useState(false);
  const [draftStart, setDraftStart] = useState(() => normalizeTimeForInput(startTime));
  const [draftEnd, setDraftEnd] = useState(() => normalizeTimeForInput(endTime));
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!editing) {
      setDraftStart(normalizeTimeForInput(startTime));
      setDraftEnd(normalizeTimeForInput(endTime));
    }
  }, [startTime, endTime, editing]);

  const commit = () => {
    const nextStart = draftStart.trim() || startTime;
    const nextEnd = draftEnd.trim();
    if (nextStart !== startTime || nextEnd !== endTime) {
      onChangeTime(nextStart, nextEnd);
    }
    setEditing(false);
  };

  useEffect(() => {
    if (!editing) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        commit();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditing(false);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        commit();
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  });

  if (editing) {
    return (
      <div
        ref={wrapRef}
        className="editable-time-editor"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <Clock size={10} style={{ opacity: 0.75, flexShrink: 0 }} />
        <input
          type="time"
          className="editable-time-input"
          value={draftStart}
          autoFocus
          aria-label="Orario inizio"
          onChange={(e) => setDraftStart(e.target.value)}
        />
        <span className="editable-time-sep">–</span>
        <input
          type="time"
          className="editable-time-input"
          value={draftEnd}
          aria-label="Orario fine"
          onChange={(e) => setDraftEnd(e.target.value)}
        />
        <button
          type="button"
          className="editable-time-ok"
          title="Conferma orario"
          onClick={commit}
        >
          <Check size={11} />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      className="meta-chip accent editable-time-chip"
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        setDraftStart(normalizeTimeForInput(startTime));
        setDraftEnd(normalizeTimeForInput(endTime));
        setEditing(true);
      }}
    >
      <Clock size={10} />
      <span>
        {startTime}
        {endTime ? ` – ${endTime}` : ''}
      </span>
    </button>
  );
};
