import React, { useEffect, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import { format, parseISO } from 'date-fns';
import { it } from 'date-fns/locale';
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  CheckSquare,
  List,
  Link2,
  Trash2,
  Clock,
  Check,
  X,
  Plus,
  Video,
  Download,
  Minus,
  ArrowUpDown,
} from 'lucide-react';
import { SECTION_PALETTES } from '../theme';
import { FontSize } from '../extensions/FontSize';
import { exportSingleNoteTxt } from '../utils/exportNotes';
import type { CalendarEvent, Note, Section } from '../types';

const FONT_SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 24, 28, 32];
const DEFAULT_SIZE = 13;

interface LineHeightOption {
  key: 'compact' | 'normal' | 'relaxed' | 'double';
  label: string;
  shortLabel: string;
  lineHeight: number;
  paragraphGapPx: number;
}

const LINE_HEIGHT_OPTIONS: LineHeightOption[] = [
  { key: 'compact', label: 'Compatta (1.2)', shortLabel: '1.2', lineHeight: 1.2, paragraphGapPx: 4 },
  { key: 'normal', label: 'Normale (1.5)', shortLabel: '1.5', lineHeight: 1.5, paragraphGapPx: 8 },
  { key: 'relaxed', label: 'Ampia (1.85)', shortLabel: '1.85', lineHeight: 1.85, paragraphGapPx: 12 },
  { key: 'double', label: 'Doppia (2.15)', shortLabel: '2.15', lineHeight: 2.15, paragraphGapPx: 16 },
];

const LS_LINE_HEIGHT = 'giorno_editor_line_height';

interface NoteEditorProps {
  note: Note | null;
  section: Section;
  selectedDateIso: string;
  availableEvents: CalendarEvent[];
  onChangeNote: (updated: Note) => void;
  onRequestDeleteNote: (note: Note) => void;
  onCreateNote: () => void;
}

export const NoteEditor: React.FC<NoteEditorProps> = ({
  note,
  section,
  selectedDateIso,
  availableEvents,
  onChangeNote,
  onRequestDeleteNote,
  onCreateNote,
}) => {
  const [showEventPicker, setShowEventPicker] = useState(false);
  const [selectionFontSize, setSelectionFontSize] = useState<number>(DEFAULT_SIZE);
  const [lineHeightKey, setLineHeightKey] = useState<LineHeightOption['key']>(() => {
    const saved = localStorage.getItem(LS_LINE_HEIGHT);
    if (LINE_HEIGHT_OPTIONS.some((o) => o.key === saved)) {
      return saved as LineHeightOption['key'];
    }
    return 'normal';
  });

  const activeLineHeight =
    LINE_HEIGHT_OPTIONS.find((o) => o.key === lineHeightKey) || LINE_HEIGHT_OPTIONS[1];

  const handleChangeLineHeight = (key: LineHeightOption['key']) => {
    setLineHeightKey(key);
    localStorage.setItem(LS_LINE_HEIGHT, key);
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
      }),
      Underline,
      FontSize,
      TaskList,
      TaskItem.configure({
        nested: true,
      }),
      Placeholder.configure({
        placeholder:
          'Inizia a scrivere i tuoi appunti... Seleziona parole o frasi per cambiare dimensione del testo, grassetto, corsivo, sottolineato, barrato o aggiungere checkbox.',
      }),
    ],
    content: note?.contentHtml || '',
    onSelectionUpdate: ({ editor: ed }) => {
      const attrs = ed.getAttributes('fontSize');
      const parsed = attrs?.size ? parseInt(String(attrs.size), 10) : DEFAULT_SIZE;
      setSelectionFontSize(Number.isNaN(parsed) ? DEFAULT_SIZE : parsed);
    },
    onUpdate: ({ editor: ed }) => {
      if (!note) return;
      const html = ed.getHTML();
      if (html !== note.contentHtml) {
        onChangeNote({
          ...note,
          contentHtml: html,
          updatedAt: new Date().toISOString(),
        });
      }
    },
  });

  // Sync editor content ONLY when switching to a different note ID
  useEffect(() => {
    if (!editor) return;
    const nextHtml = note?.contentHtml || '';
    if (editor.getHTML() !== nextHtml) {
      editor.commands.setContent(nextHtml, false);
    }
    setSelectionFontSize(DEFAULT_SIZE);
    setShowEventPicker(false);
  }, [note?.id, editor]);

  const applySelectionFontSize = (nextPx: number) => {
    const clamped = Math.min(36, Math.max(10, nextPx));
    setSelectionFontSize(clamped);
    if (!editor) return;
    if (clamped === DEFAULT_SIZE) {
      editor.chain().focus().unsetFontSize().run();
    } else {
      editor.chain().focus().setFontSize(`${clamped}px`).run();
    }
  };

  const palette = SECTION_PALETTES[section.color] || SECTION_PALETTES.sage;
  const formattedDate = format(parseISO(note?.dateIso || selectedDateIso), 'EEEE, d MMMM yyyy', {
    locale: it,
  });

  if (!note) {
    return (
      <main className="editor-sheet">
        <div className="empty-editor">
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 16,
              background: 'var(--accent-container)',
              color: 'var(--accent-on-container)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Plus size={22} />
          </div>
          <div>
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: 16,
                fontWeight: 700,
                color: 'var(--text-primary)',
                marginBottom: 4,
              }}
            >
              Nessuna nota selezionata
            </div>
            <div style={{ fontSize: 13 }}>
              Seleziona un appuntamento o crea una nuova nota per{' '}
              <strong style={{ textTransform: 'capitalize' }}>{formattedDate}</strong> in{' '}
              <strong>{section.name}</strong>.
            </div>
          </div>
          <button type="button" className="pill-btn primary" onClick={onCreateNote}>
            <Plus size={14} /> Crea nuova nota
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="editor-sheet">
      <div className="editor-header">
        <div className="editor-breadcrumb-row">
          <div className="editor-breadcrumb">
            <span className="section-dot" style={{ background: palette.dot }} />
            <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{section.name}</span>
            <span>›</span>
            <span style={{ textTransform: 'capitalize' }}>{formattedDate}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="pill-btn"
              style={{ height: 26, fontSize: 11.5, padding: '0 10px' }}
              title="Esporta questa nota in formato .txt"
              onClick={() => exportSingleNoteTxt(note, section)}
            >
              <Download size={12} /> Esporta .txt
            </button>
            <button
              type="button"
              className="icon-btn-sm"
              title="Sposta nota nel Cestino"
              onClick={() => onRequestDeleteNote(note)}
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>

        <input
          className="editor-title-input"
          value={note.title}
          placeholder="Titolo della nota..."
          onChange={(e) =>
            onChangeNote({
              ...note,
              title: e.target.value,
              updatedAt: new Date().toISOString(),
            })
          }
        />

        <div className="editor-meta-row">
          {note.linkedEvent && (
            <>
              <span className={`provider-badge ${note.linkedEvent.provider}`}>
                <Video size={11} />
                {note.linkedEvent.provider === 'google' ? 'Google Calendar' : 'Teams'} ·{' '}
                {note.linkedEvent.title}
                <button
                  type="button"
                  title="Scollega appuntamento"
                  onClick={() =>
                    onChangeNote({
                      ...note,
                      linkedEvent: null,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  style={{ display: 'inline-flex', marginLeft: 3 }}
                >
                  <X size={11} />
                </button>
              </span>
              <span className="meta-chip accent">
                <Clock size={11} />
                {note.linkedEvent.startTime} – {note.linkedEvent.endTime}
              </span>
            </>
          )}
          <span className="meta-chip">
            <Check size={11} /> Salvato · {format(parseISO(note.updatedAt), 'HH:mm')}
          </span>
        </div>
      </div>

      {/* Floating Material 3 Expressive Pill Toolbar */}
      <div className="toolbar-wrap">
        <div className="m3-toolbar" role="toolbar" aria-label="Formattazione testo">
          {/* Word-style per-selection Font Size selector */}
          <button
            type="button"
            className="tb-btn"
            onClick={() => applySelectionFontSize(selectionFontSize - 2)}
            title="Riduci dimensione testo selezionato"
          >
            <Minus size={12} />
          </button>
          <select
            aria-label="Dimensione testo selezionato"
            title="Dimensione testo selezionato (stile Word)"
            value={FONT_SIZES.includes(selectionFontSize) ? selectionFontSize : ''}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (!Number.isNaN(val) && val > 0) applySelectionFontSize(val);
            }}
            style={{
              height: 26,
              borderRadius: 999,
              border: '1px solid var(--outline-subtle)',
              background: 'var(--surface-sheet)',
              color: 'var(--text-primary)',
              fontSize: 12,
              fontWeight: 700,
              padding: '0 6px',
              cursor: 'pointer',
              outline: 'none',
            }}
          >
            {!FONT_SIZES.includes(selectionFontSize) && (
              <option value="">{selectionFontSize}px</option>
            )}
            {FONT_SIZES.map((sz) => (
              <option key={sz} value={sz}>
                {sz}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="tb-btn"
            onClick={() => applySelectionFontSize(selectionFontSize + 2)}
            title="Aumenta dimensione testo selezionato"
          >
            <Plus size={12} />
          </button>

          <span className="tb-divider" />

          {/* Line Height (Interlinea) selector */}
          <div className="tb-line-height-wrap" title="Interlinea del testo">
            <ArrowUpDown size={12} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
            <select
              aria-label="Interlinea"
              title="Seleziona interlinea"
              value={lineHeightKey}
              onChange={(e) => handleChangeLineHeight(e.target.value as LineHeightOption['key'])}
              className="tb-select"
            >
              {LINE_HEIGHT_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <span className="tb-divider" />

          <button
            type="button"
            className={`tb-btn ${editor?.isActive('bold') ? 'active' : ''}`}
            onClick={() => editor?.chain().focus().toggleBold().run()}
            title="Grassetto (Ctrl+B)"
          >
            <Bold size={15} />
          </button>
          <button
            type="button"
            className={`tb-btn ${editor?.isActive('italic') ? 'active' : ''}`}
            onClick={() => editor?.chain().focus().toggleItalic().run()}
            title="Corsivo (Ctrl+I)"
          >
            <Italic size={15} />
          </button>
          <button
            type="button"
            className={`tb-btn ${editor?.isActive('underline') ? 'active' : ''}`}
            onClick={() => editor?.chain().focus().toggleUnderline().run()}
            title="Sottolineato (Ctrl+U)"
          >
            <UnderlineIcon size={15} />
          </button>
          <button
            type="button"
            className={`tb-btn ${editor?.isActive('strike') ? 'active' : ''}`}
            onClick={() => editor?.chain().focus().toggleStrike().run()}
            title="Barrato (Ctrl+Shift+S)"
          >
            <Strikethrough size={15} />
          </button>

          <span className="tb-divider" />

          <button
            type="button"
            className={`tb-btn ${editor?.isActive('taskList') ? 'active' : ''}`}
            onClick={() => editor?.chain().focus().toggleTaskList().run()}
            title="Checkbox / Checklist"
          >
            <CheckSquare size={15} />
          </button>
          <button
            type="button"
            className={`tb-btn ${editor?.isActive('bulletList') ? 'active' : ''}`}
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
            title="Elenco puntato"
          >
            <List size={15} />
          </button>

          <span className="tb-divider" />

          <button
            type="button"
            className="tb-link-btn"
            onClick={() => setShowEventPicker((v) => !v)}
          >
            <Link2 size={13} />
            {note.linkedEvent ? 'Cambia evento' : 'Collega evento'}
          </button>
        </div>

        {showEventPicker && (
          <div className="event-popover">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span className="event-popover-title">Appuntamenti del giorno</span>
              <button
                type="button"
                className="icon-btn-sm"
                onClick={() => setShowEventPicker(false)}
              >
                <X size={13} />
              </button>
            </div>
            {availableEvents.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 8px' }}>
                Nessun appuntamento sincronizzato per questa data. Collega Google Calendar o
                Microsoft Teams dalle Impostazioni.
              </div>
            ) : (
              availableEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  className="cmd-item"
                  onClick={() => {
                    onChangeNote({
                      ...note,
                      linkedEvent: ev,
                      title: note.title.trim() ? note.title : ev.title,
                      updatedAt: new Date().toISOString(),
                    });
                    setShowEventPicker(false);
                  }}
                >
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>{ev.title}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {ev.startTime} – {ev.endTime}
                    </div>
                  </div>
                  <span className={`provider-badge ${ev.provider}`}>
                    {ev.provider === 'google' ? 'Google' : 'Teams'}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Rich Text Body */}
      <div
        className="editor-body-scroll"
        style={
          {
            fontSize: `${DEFAULT_SIZE}px`,
            '--editor-line-height': String(activeLineHeight.lineHeight),
            '--editor-p-gap': `${activeLineHeight.paragraphGapPx}px`,
          } as React.CSSProperties
        }
      >
        <EditorContent editor={editor} />
      </div>
    </main>
  );
};
