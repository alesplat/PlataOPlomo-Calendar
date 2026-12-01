import React, { useEffect, useRef, useState } from 'react';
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
  ChevronDown,
} from 'lucide-react';
import { SECTION_PALETTES } from '../theme';
import { FontSize } from '../extensions/FontSize';
import { DEFAULT_LINE_HEIGHT, LineHeight } from '../extensions/LineHeight';
import { exportSingleNoteTxt } from '../utils/exportNotes';
import type { CalendarEvent, Note, Section } from '../types';

const FONT_SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 24, 28, 32];
const DEFAULT_SIZE = 13;

interface LineHeightOption {
  value: string;
  label: string;
  hint?: string;
}

const LINE_HEIGHT_OPTIONS: LineHeightOption[] = [
  { value: '1.2', label: 'Compatta', hint: 'Predefinita' },
  { value: '1.5', label: 'Normale' },
  { value: '1.85', label: 'Ampia' },
  { value: '2.15', label: 'Doppia' },
];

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
  const [openMenu, setOpenMenu] = useState<'fontSize' | 'lineHeight' | null>(null);
  const [selectionFontSize, setSelectionFontSize] = useState<number>(DEFAULT_SIZE);
  const [selectionLineHeight, setSelectionLineHeight] = useState<string>(DEFAULT_LINE_HEIGHT);

  const toolbarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openMenu]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
      }),
      Underline,
      FontSize,
      LineHeight,
      TaskList,
      TaskItem.configure({
        nested: true,
      }),
      Placeholder.configure({
        placeholder:
          'Inizia a scrivere i tuoi appunti... Seleziona parole o righe per cambiare dimensione del testo, interlinea, grassetto, corsivo, sottolineato, barrato o aggiungere checkbox.',
      }),
    ],
    content: note?.contentHtml || '',
    onSelectionUpdate: ({ editor: ed }) => {
      const attrs = ed.getAttributes('fontSize');
      const parsed = attrs?.size ? parseInt(String(attrs.size), 10) : DEFAULT_SIZE;
      setSelectionFontSize(Number.isNaN(parsed) ? DEFAULT_SIZE : parsed);

      const pAttrs = ed.getAttributes('paragraph');
      setSelectionLineHeight(
        pAttrs?.lineHeight ? String(pAttrs.lineHeight) : DEFAULT_LINE_HEIGHT
      );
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
    setSelectionLineHeight(DEFAULT_LINE_HEIGHT);
    setShowEventPicker(false);
    setOpenMenu(null);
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

  const applySelectionLineHeight = (nextLh: string) => {
    setSelectionLineHeight(nextLh);
    if (!editor) return;
    if (nextLh === DEFAULT_LINE_HEIGHT) {
      editor.chain().focus().unsetLineHeight().run();
    } else {
      editor.chain().focus().setLineHeight(nextLh).run();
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
                fontSize: 15,
                fontWeight: 700,
                color: 'var(--text-primary)',
                marginBottom: 4,
              }}
            >
              Nessuna nota selezionata
            </div>
            <div style={{ fontSize: 12 }}>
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

  const activeLineHeightObj =
    LINE_HEIGHT_OPTIONS.find((o) => o.value === selectionLineHeight) || LINE_HEIGHT_OPTIONS[0];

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
              style={{ height: 26, fontSize: 10.5, padding: '0 10px' }}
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
      <div className="toolbar-wrap" ref={toolbarRef}>
        <div className="m3-toolbar" role="toolbar" aria-label="Formattazione testo">
          {/* Word-style per-selection Font Size selector */}
          <button
            type="button"
            className="tb-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applySelectionFontSize(selectionFontSize - 2)}
            title="Riduci dimensione testo selezionato"
          >
            <Minus size={12} />
          </button>

          <div className="m3-dropdown-anchor">
            <button
              type="button"
              className={`m3-dropdown-trigger ${openMenu === 'fontSize' ? 'open' : ''}`}
              aria-label="Dimensione testo selezionato"
              aria-haspopup="listbox"
              aria-expanded={openMenu === 'fontSize'}
              title="Dimensione testo selezionato (stile Word)"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setOpenMenu((m) => (m === 'fontSize' ? null : 'fontSize'))}
            >
              <span>{selectionFontSize}</span>
              <ChevronDown
                size={12}
                className={`m3-dropdown-chevron ${openMenu === 'fontSize' ? 'open' : ''}`}
              />
            </button>

            {openMenu === 'fontSize' && (
              <div
                className="m3-dropdown-menu font-size-menu"
                role="listbox"
                aria-label="Dimensioni font"
              >
                <div className="m3-dropdown-header">Dimensione testo</div>
                <div className="m3-dropdown-scroll">
                  {FONT_SIZES.map((sz) => {
                    const isSelected = selectionFontSize === sz;
                    return (
                      <button
                        key={sz}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`m3-dropdown-item ${isSelected ? 'active' : ''}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          applySelectionFontSize(sz);
                          setOpenMenu(null);
                        }}
                      >
                        <span className="m3-dropdown-item-main">
                          <span style={{ fontWeight: 700 }}>{sz}</span>
                          {sz === DEFAULT_SIZE && (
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

          <button
            type="button"
            className="tb-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applySelectionFontSize(selectionFontSize + 2)}
            title="Aumenta dimensione testo selezionato"
          >
            <Plus size={12} />
          </button>

          <span className="tb-divider" />

          {/* Word-style per-selection Line Height (Interlinea) dropdown */}
          <div className="m3-dropdown-anchor">
            <button
              type="button"
              className={`m3-dropdown-trigger ${openMenu === 'lineHeight' ? 'open' : ''} ${
                selectionLineHeight !== DEFAULT_LINE_HEIGHT ? 'tonal' : ''
              }`}
              aria-label="Interlinea righe selezionate"
              aria-haspopup="listbox"
              aria-expanded={openMenu === 'lineHeight'}
              title="Interlinea per le righe selezionate (stile Word)"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setOpenMenu((m) => (m === 'lineHeight' ? null : 'lineHeight'))}
            >
              <ArrowUpDown size={12} style={{ opacity: 0.8 }} />
              <span>{activeLineHeightObj.label}</span>
              <ChevronDown
                size={12}
                className={`m3-dropdown-chevron ${openMenu === 'lineHeight' ? 'open' : ''}`}
              />
            </button>

            {openMenu === 'lineHeight' && (
              <div
                className="m3-dropdown-menu line-height-menu"
                role="listbox"
                aria-label="Opzioni interlinea"
              >
                <div className="m3-dropdown-header">Interlinea selezione</div>
                {LINE_HEIGHT_OPTIONS.map((opt) => {
                  const isSelected = selectionLineHeight === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`m3-dropdown-item ${isSelected ? 'active' : ''}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        applySelectionLineHeight(opt.value);
                        setOpenMenu(null);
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

          <span className="tb-divider" />

          <button
            type="button"
            className={`tb-btn ${editor?.isActive('bold') ? 'active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().toggleBold().run()}
            title="Grassetto (Ctrl+B)"
          >
            <Bold size={15} />
          </button>
          <button
            type="button"
            className={`tb-btn ${editor?.isActive('italic') ? 'active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().toggleItalic().run()}
            title="Corsivo (Ctrl+I)"
          >
            <Italic size={15} />
          </button>
          <button
            type="button"
            className={`tb-btn ${editor?.isActive('underline') ? 'active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().toggleUnderline().run()}
            title="Sottolineato (Ctrl+U)"
          >
            <UnderlineIcon size={15} />
          </button>
          <button
            type="button"
            className={`tb-btn ${editor?.isActive('strike') ? 'active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().toggleStrike().run()}
            title="Barrato (Ctrl+Shift+S)"
          >
            <Strikethrough size={15} />
          </button>

          <span className="tb-divider" />

          <button
            type="button"
            className={`tb-btn ${editor?.isActive('taskList') ? 'active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().toggleTaskList().run()}
            title="Checkbox / Checklist"
          >
            <CheckSquare size={15} />
          </button>
          <button
            type="button"
            className={`tb-btn ${editor?.isActive('bulletList') ? 'active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
            title="Elenco puntato"
          >
            <List size={15} />
          </button>

          <span className="tb-divider" />

          <button
            type="button"
            className="tb-link-btn"
            onClick={() => {
              setOpenMenu(null);
              setShowEventPicker((v) => !v);
            }}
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
              <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '6px 8px' }}>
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
                    <div style={{ fontSize: 11.5, fontWeight: 600 }}>{ev.title}</div>
                    <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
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

      {/* Rich Text Body — default 13px font & compact 1.2 line-height */}
      <div className="editor-body-scroll" style={{ fontSize: `${DEFAULT_SIZE}px` }}>
        <EditorContent editor={editor} />
      </div>
    </main>
  );
};
