import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
} from 'date-fns';
import { it } from 'date-fns/locale';
import {
  ArrowUpDown,
  Bold,
  Calendar,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  Copy,
  Download,
  FolderInput,
  ImagePlus,
  Italic,
  Link2,
  Maximize2,
  Minimize2,
  Minus,
  MoreHorizontal,
  PenLine,
  Plus,
  SlidersHorizontal,
  SquarePen,
  Strikethrough,
  Trash2,
  Underline as UnderlineIcon,
  Video,
} from 'lucide-react';
import { SECTION_PALETTES } from '../theme';
import {
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  EDITOR_EXTENSIONS,
  FONT_FAMILY_OPTIONS,
  FONT_SIZES,
  INCONSOLATA_FONT_FAMILY,
  LINE_HEIGHT_OPTIONS,
  buildNoteTypographyVars,
  insertImageFileIntoEditor,
  insertTextBoxIntoEditor,
  insertCodeBoxIntoEditor,
  hasMultiSelection,
  toggleMarkAcrossSelections,
  setFontSizeAcrossSelections,
  setFontFamilyAcrossSelections,
  setLineHeightAcrossSelections,
  setSearchHighlight,
} from '../extensions/editorExtensions';
import { DEFAULT_LINE_HEIGHT } from '../extensions/LineHeight';
import {
  exportSingleNoteMarkdown,
  exportSingleNoteTxt,
  exportSingleNoteWord,
} from '../utils/exportNotes';
import { NOTE_DRAG_MIME } from './CalendarColumn';
import { SyncedCopiesBadge } from './SyncedCopiesBadge';
import { EditableTimeChip } from './EditableTimeChip';
import { TableMenuButton } from './TableMenuButton';
import { TextColorButtons } from './TextColorButtons';
import { TextAlignButton } from './TextAlignButton';
import { SymbolPickerButton } from './SymbolPickerButton';
import { BulletListButton } from './BulletListButton';
import { ToolbarPopover } from './ToolbarPopover';
import { EventPeopleBadge } from './EventPeopleBadge';
import { AiAssistButton } from './AiAssistButton';
import { htmlToPlainText } from '../services/aiService';
import { hasSyncedDateBlock, normalizeHtmlForEditorCompare } from '../utils/dateBlockSync';
import { resolveCalendarBadge } from '../utils/calendarBadge';
import type { NotePatch } from './NoteEditor';
import type { CalendarEvent, GoogleCalendarInfo, Note, Section } from '../types';

const WEEKDAYS_IT = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];

function isHtmlEmpty(html: string | undefined | null): boolean {
  if (!html) return true;
  if (/<img\b/i.test(html) || /<table\b/i.test(html) || /data-note-textbox/i.test(html)) {
    return false;
  }
  const text = html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .trim();
  return text.length === 0;
}

function timeSortKey(raw: string | undefined | null): number {
  if (!raw) return 99999;
  const trimmed = raw.trim();
  if (!trimmed) return 99999;
  if (/tutto il giorno/i.test(trimmed)) return -1;
  const m = trimmed.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return 99999;
  return Number(m[1]) * 60 + Number(m[2]);
}

interface FeedNoteBodyProps {
  note: Note;
  defaultNoteFontSize: number;
  defaultNoteFontFamily: string;
  defaultNoteLineHeight: string;
  autoFocus?: boolean;
  searchHighlightQuery?: string;
  searchHighlightToken?: number;
  onPatchNote: (noteId: string, patch: NotePatch) => void;
  onEditorFocus: (editor: Editor, note: Note) => void;
  onEditorBlur?: (note: Note, html: string) => void;
  onSelectionStateChange: (editor: Editor) => void;
}

const FeedNoteBody: React.FC<FeedNoteBodyProps> = ({
  note,
  defaultNoteFontSize,
  defaultNoteFontFamily,
  defaultNoteLineHeight,
  autoFocus = false,
  searchHighlightQuery = '',
  searchHighlightToken = 0,
  onPatchNote,
  onEditorFocus,
  onEditorBlur,
  onSelectionStateChange,
}) => {
  const lockedNoteId = note.id;
  const noteRef = useRef<Note>(note);
  noteRef.current = note;
  const noteTypographyVars = useMemo(
    () =>
      buildNoteTypographyVars(
        note.defaultFontSize ?? defaultNoteFontSize,
        note.defaultFontFamily ?? defaultNoteFontFamily,
        note.defaultLineHeight ?? defaultNoteLineHeight
      ) as React.CSSProperties,
    [
      note.defaultFontSize,
      note.defaultFontFamily,
      note.defaultLineHeight,
      defaultNoteFontSize,
      defaultNoteFontFamily,
      defaultNoteLineHeight,
    ]
  );
  const initialContentRef = useRef<string>(note.contentHtml || '');
  const lastKnownHtmlRef = useRef<string>(note.contentHtml || '');
  const lastIncomingHtmlRef = useRef<string>(note.contentHtml || '');
  const isApplyingRemoteRef = useRef<boolean>(false);

  const editor = useEditor({
    extensions: EDITOR_EXTENSIONS,
    content: initialContentRef.current,
    autofocus: autoFocus ? 'end' : false,
    onFocus: ({ editor: ed }) => {
      onEditorFocus(ed, noteRef.current);
      onSelectionStateChange(ed);
    },
    onBlur: ({ editor: ed }) => {
      onEditorBlur?.(noteRef.current, ed.getHTML());
    },
    onSelectionUpdate: ({ editor: ed }) => {
      if (ed.isFocused) {
        onSelectionStateChange(ed);
      }
    },
    onUpdate: ({ editor: ed }) => {
      if (isApplyingRemoteRef.current) return;
      const html = ed.getHTML();
      if (html !== lastKnownHtmlRef.current) {
        lastKnownHtmlRef.current = html;
        onPatchNote(lockedNoteId, { contentHtml: html });
      }
    },
  });

  // Ensure editor receives focus immediately when autoFocus is requested (including mobile keyboard handoff)
  useEffect(() => {
    if (!editor || editor.isDestroyed || !autoFocus) return;
    const isMobile = window.innerWidth <= 768;
    editor.commands.focus('end', isMobile ? { scrollIntoView: false } : undefined);
    const raf = requestAnimationFrame(() => {
      if (!editor.isDestroyed) {
        editor.commands.focus('end', isMobile ? { scrollIntoView: false } : undefined);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [autoFocus, editor]);

  // Apply external sync updates cleanly without clobbering cursor or echoing back
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const incomingHtml = note.contentHtml || '';
    if (incomingHtml === lastIncomingHtmlRef.current) return;
    lastIncomingHtmlRef.current = incomingHtml;

    const currentEditorHtml = editor.getHTML();
    const normIncoming = normalizeHtmlForEditorCompare(incomingHtml);
    const normCurrent = normalizeHtmlForEditorCompare(currentEditorHtml);
    const normKnown = normalizeHtmlForEditorCompare(lastKnownHtmlRef.current);
    if (
      normIncoming === normCurrent ||
      normIncoming === normKnown ||
      (!normIncoming.trim() && normCurrent === '<p></p>')
    ) {
      lastKnownHtmlRef.current = currentEditorHtml;
      return;
    }

    isApplyingRemoteRef.current = true;
    const wasFocused = editor.isFocused;
    const { from, to } = editor.state.selection;
    editor.commands.setContent(incomingHtml, false);
    lastKnownHtmlRef.current = editor.getHTML();
    if (wasFocused) {
      const maxPos = editor.state.doc.content.size;
      editor.commands.setTextSelection({
        from: Math.min(from, maxPos),
        to: Math.min(to, maxPos),
      });
    }
    isApplyingRemoteRef.current = false;
  }, [note.contentHtml, editor]);

  // Apply temporary yellow search match highlights inside this note body
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    setSearchHighlight(editor, searchHighlightQuery || '');
  }, [editor, searchHighlightQuery, searchHighlightToken]);

  return (
    <div className="giornata-note-body" style={noteTypographyVars}>
      <EditorContent editor={editor} />
    </div>
  );
};

interface NoteQuickActionsProps {
  note: Note;
  section: Section;
  sections: Section[];
  allNotes: Note[];
  onOpenFullscreen?: (note: Note) => void;
  onMoveNoteToSection: (noteId: string, targetSectionId: string) => void;
  onMoveNoteIntoNote?: (sourceNoteId: string, targetNoteId: string) => void;
  onMoveNoteIntoNewNoteInSection?: (sourceNoteId: string, targetSectionId: string) => void;
  onCopyNoteToSection: (noteId: string, targetSectionId: string) => void;
  onCopyNoteIntoNote?: (sourceNoteId: string, targetNoteId: string) => void;
  onCopyNoteIntoNewNoteInSection?: (sourceNoteId: string, targetSectionId: string) => void;
  onOpenLinkSync?: (note: Note) => void;
  onPatchNote?: (noteId: string, patch: NotePatch) => void;
  onRequestDeleteNote: (note: Note) => void;
}

const NoteQuickActions: React.FC<NoteQuickActionsProps> = ({
  note,
  section,
  sections,
  allNotes,
  onOpenFullscreen,
  onMoveNoteToSection,
  onMoveNoteIntoNote,
  onMoveNoteIntoNewNoteInSection,
  onCopyNoteToSection,
  onCopyNoteIntoNote,
  onCopyNoteIntoNewNoteInSection,
  onOpenLinkSync,
  onPatchNote,
  onRequestDeleteNote,
}) => {
  const [menu, setMenu] = useState<'move' | 'copy' | 'export' | null>(null);
  const [moveSectionId, setMoveSectionId] = useState<string | null>(null);
  const [copySectionId, setCopySectionId] = useState<string | null>(null);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) {
      setMoveSectionId(null);
      setCopySectionId(null);
    }
    if (!menu && !mobileActionsOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setMenu(null);
        setMobileActionsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu(null);
        setMobileActionsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menu, mobileActionsOpen]);

  const otherSections = sections.filter((s) => s.id !== section.id);
  const copyTargets = [...otherSections, section];
  const selectedMoveSection = moveSectionId
    ? sections.find((s) => s.id === moveSectionId) || null
    : null;
  const notesInSelectedMoveSection = selectedMoveSection
    ? allNotes.filter(
        (n) => !n.deleted && n.sectionId === selectedMoveSection.id && n.id !== note.id
      )
    : [];
  const selectedCopySection = copySectionId
    ? sections.find((s) => s.id === copySectionId) || null
    : null;
  const notesInSelectedCopySection = selectedCopySection
    ? allNotes.filter(
        (n) => !n.deleted && n.sectionId === selectedCopySection.id && n.id !== note.id
      )
    : [];

  return (
    <div className="giornata-card-actions" ref={wrapRef}>
      <button
        type="button"
        className={`icon-btn-sm mobile-card-more-btn ${mobileActionsOpen ? 'active-tonal' : ''}`}
        title="Azioni nota (Schermo intero, Sposta, Copia, Collega, Esporta, Elimina)"
        aria-label="Azioni nota"
        aria-expanded={mobileActionsOpen}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          setMobileActionsOpen((v) => {
            if (v) setMenu(null);
            return !v;
          });
        }}
      >
        <MoreHorizontal size={16} />
      </button>
      <div className={`card-actions-group ${mobileActionsOpen ? 'mobile-open' : ''}`}>
      {onOpenFullscreen && (
        <button
          type="button"
          className="icon-btn-sm"
          title="Apri nota a tutto schermo"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            onOpenFullscreen(note);
          }}
        >
          <Maximize2 size={12} />
        </button>
      )}
      <div className="m3-dropdown-anchor">
        <button
          type="button"
          className={`icon-btn-sm ${menu === 'move' ? 'active-tonal' : ''}`}
          title="Sposta in un'altra sezione o dentro una nota"
          onClick={() => {
            setMoveSectionId(null);
            setMenu((m) => (m === 'move' ? null : 'move'));
          }}
        >
          <FolderInput size={12} />
        </button>
        {menu === 'move' && (
          <div className="m3-dropdown-menu section-action-menu right-aligned" role="menu">
            {selectedMoveSection ? (
              <>
                <button
                  type="button"
                  className="m3-dropdown-item copy-back-item"
                  onClick={() => setMoveSectionId(null)}
                >
                  <span className="m3-dropdown-item-main">
                    <ChevronLeft size={12} />
                    <span>{selectedMoveSection.name}</span>
                  </span>
                </button>
                <div className="sync-copies-divider" />
                <button
                  type="button"
                  role="menuitem"
                  className="m3-dropdown-item"
                  onClick={() => {
                    setMenu(null);
                    setMoveSectionId(null);
                    onMoveNoteToSection(note.id, selectedMoveSection.id);
                  }}
                >
                  <span className="m3-dropdown-item-main">
                    <Plus size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                    <span style={{ fontWeight: 600 }}>
                      Sposta come nota in «{selectedMoveSection.name}»
                    </span>
                  </span>
                </button>

                {(onMoveNoteIntoNewNoteInSection ||
                  (onMoveNoteIntoNote && notesInSelectedMoveSection.length > 0)) && (
                  <>
                    <div className="sync-copies-divider" />
                    <div className="m3-dropdown-header">Sposta come box data in:</div>
                    {onMoveNoteIntoNewNoteInSection && (
                      <button
                        type="button"
                        role="menuitem"
                        className="m3-dropdown-item"
                        onClick={() => {
                          setMenu(null);
                          setMoveSectionId(null);
                          onMoveNoteIntoNewNoteInSection(note.id, selectedMoveSection.id);
                        }}
                      >
                        <span className="m3-dropdown-item-main">
                          <Plus size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          <span style={{ fontWeight: 600 }}>Nuova nota vuota (box data)</span>
                        </span>
                      </button>
                    )}
                    {onMoveNoteIntoNote && notesInSelectedMoveSection.length > 0 && (
                      <div className="m3-dropdown-scroll">
                        {notesInSelectedMoveSection.map((target) => (
                          <button
                            key={target.id}
                            type="button"
                            role="menuitem"
                            className="m3-dropdown-item"
                            onClick={() => {
                              setMenu(null);
                              setMoveSectionId(null);
                              onMoveNoteIntoNote(note.id, target.id);
                            }}
                          >
                            <span className="m3-dropdown-item-main" style={{ minWidth: 0 }}>
                              <CalendarDays size={11} style={{ opacity: 0.7, flexShrink: 0 }} />
                              <span
                                style={{
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {target.title.trim() || 'Nota senza titolo'}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                <div className="m3-dropdown-header">Sposta nota in...</div>
                {otherSections.length === 0 ? (
                  <div className="m3-dropdown-empty">
                    Crea una sezione a sinistra per spostare la nota.
                  </div>
                ) : (
                  <div className="m3-dropdown-scroll">
                    {otherSections.map((sec) => {
                      const secPal = SECTION_PALETTES[sec.color] || SECTION_PALETTES.sage;
                      const isPinned = sec.isDefault || sec.id === 'giornata';
                      const canDrillIn =
                        !isPinned &&
                        Boolean(onMoveNoteIntoNote || onMoveNoteIntoNewNoteInSection);
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          role="menuitem"
                          className="m3-dropdown-item"
                          onClick={() => {
                            if (canDrillIn) {
                              setMoveSectionId(sec.id);
                            } else {
                              setMenu(null);
                              onMoveNoteToSection(note.id, sec.id);
                            }
                          }}
                        >
                          <span className="m3-dropdown-item-main">
                            <span
                              className="section-dot"
                              style={{ background: secPal.dot, width: 8, height: 8 }}
                            />
                            <span>{sec.name}</span>
                          </span>
                          {canDrillIn && <ChevronRight size={12} style={{ opacity: 0.55 }} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <div className="m3-dropdown-anchor">
        <button
          type="button"
          className={`icon-btn-sm ${menu === 'copy' ? 'active-tonal' : ''}`}
          title="Copia in un'altra sezione o dentro una nota"
          onClick={() => {
            setCopySectionId(null);
            setMenu((m) => (m === 'copy' ? null : 'copy'));
          }}
        >
          <Copy size={12} />
        </button>
        {menu === 'copy' && (
          <div className="m3-dropdown-menu section-action-menu right-aligned" role="menu">
            {selectedCopySection ? (
              <>
                <button
                  type="button"
                  className="m3-dropdown-item copy-back-item"
                  onClick={() => setCopySectionId(null)}
                >
                  <span className="m3-dropdown-item-main">
                    <ChevronLeft size={12} />
                    <span>{selectedCopySection.name}</span>
                  </span>
                </button>
                <div className="sync-copies-divider" />
                <button
                  type="button"
                  role="menuitem"
                  className="m3-dropdown-item"
                  onClick={() => {
                    setMenu(null);
                    setCopySectionId(null);
                    onCopyNoteToSection(note.id, selectedCopySection.id);
                  }}
                >
                  <span className="m3-dropdown-item-main">
                    <Plus size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                    <span style={{ fontWeight: 600 }}>Nuova nota in «{selectedCopySection.name}»</span>
                  </span>
                </button>

                {(onCopyNoteIntoNewNoteInSection ||
                  (onCopyNoteIntoNote && notesInSelectedCopySection.length > 0)) && (
                  <>
                    <div className="sync-copies-divider" />
                    <div className="m3-dropdown-header">Inserisci come box data in:</div>
                    {onCopyNoteIntoNewNoteInSection && (
                      <button
                        type="button"
                        role="menuitem"
                        className="m3-dropdown-item"
                        onClick={() => {
                          setMenu(null);
                          setCopySectionId(null);
                          onCopyNoteIntoNewNoteInSection(note.id, selectedCopySection.id);
                        }}
                      >
                        <span className="m3-dropdown-item-main">
                          <Plus size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          <span style={{ fontWeight: 600 }}>Nuova nota vuota (box data)</span>
                        </span>
                      </button>
                    )}
                    {onCopyNoteIntoNote && notesInSelectedCopySection.length > 0 && (
                      <div className="m3-dropdown-scroll">
                        {notesInSelectedCopySection.map((target) => (
                          <button
                            key={target.id}
                            type="button"
                            role="menuitem"
                            className="m3-dropdown-item"
                            onClick={() => {
                              setMenu(null);
                              setCopySectionId(null);
                              onCopyNoteIntoNote(note.id, target.id);
                            }}
                          >
                            <span className="m3-dropdown-item-main" style={{ minWidth: 0 }}>
                              <CalendarDays size={11} style={{ opacity: 0.7, flexShrink: 0 }} />
                              <span
                                style={{
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {target.title.trim() || 'Nota senza titolo'}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                <div className="m3-dropdown-header">Copia nota in...</div>
                <div className="m3-dropdown-scroll">
                  {copyTargets.map((sec) => {
                    const secPal = SECTION_PALETTES[sec.color] || SECTION_PALETTES.sage;
                    const isPinned = sec.isDefault || sec.id === 'giornata';
                    const isCurrent = sec.id === section.id;
                    const canDrillIn =
                      !isPinned && Boolean(onCopyNoteIntoNote || onCopyNoteIntoNewNoteInSection);
                    return (
                      <button
                        key={sec.id}
                        type="button"
                        role="menuitem"
                        className="m3-dropdown-item"
                        onClick={() => {
                          if (canDrillIn) {
                            setCopySectionId(sec.id);
                          } else {
                            setMenu(null);
                            onCopyNoteToSection(note.id, sec.id);
                          }
                        }}
                      >
                        <span className="m3-dropdown-item-main">
                          {isPinned ? (
                            <CalendarDays size={12} style={{ flexShrink: 0 }} />
                          ) : (
                            <span
                              className="section-dot"
                              style={{ background: secPal.dot, width: 8, height: 8 }}
                            />
                          )}
                          <span>{sec.name}</span>
                          {isCurrent && <span className="m3-dropdown-badge">Duplica qui</span>}
                        </span>
                        {canDrillIn && <ChevronRight size={12} style={{ opacity: 0.55 }} />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {onOpenLinkSync &&
        !(
          note.syncGroupId &&
          allNotes.some(
            (n) =>
              !n.deleted &&
              n.id !== note.id &&
              (n.syncGroupId === note.syncGroupId ||
                hasSyncedDateBlock(n.contentHtml, note.syncGroupId!))
          )
        ) && (
          <button
            type="button"
            className="icon-btn-sm"
            title="Collega e sincronizza con un'altra nota o box data"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              setMenu(null);
              onOpenLinkSync(note);
            }}
          >
            <Link2 size={12} />
          </button>
        )}

      <div className="m3-dropdown-anchor">
        <button
          type="button"
          className={`icon-btn-sm ${menu === 'export' ? 'active-tonal' : ''}`}
          title="Esporta nota (.doc Word, .md, .txt)"
          onClick={() => setMenu((m) => (m === 'export' ? null : 'export'))}
        >
          <Download size={12} />
        </button>
        {menu === 'export' && (
          <div className="m3-dropdown-menu section-action-menu right-aligned" role="menu">
            <div className="m3-dropdown-header">Esporta nota come...</div>
            <button
              type="button"
              role="menuitem"
              className="m3-dropdown-item"
              onClick={() => {
                setMenu(null);
                exportSingleNoteWord(note, section);
              }}
            >
              <span className="m3-dropdown-item-main">
                <span>Word</span>
                <span className="m3-dropdown-badge">.doc</span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="m3-dropdown-item"
              onClick={() => {
                setMenu(null);
                exportSingleNoteMarkdown(note, section);
              }}
            >
              <span className="m3-dropdown-item-main">
                <span>Markdown</span>
                <span className="m3-dropdown-badge">.md</span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="m3-dropdown-item"
              onClick={() => {
                setMenu(null);
                exportSingleNoteTxt(note, section);
              }}
            >
              <span className="m3-dropdown-item-main">
                <span>Testo semplice</span>
                <span className="m3-dropdown-badge">.txt</span>
              </span>
            </button>
          </div>
        )}
      </div>

      {onPatchNote && (
        <AiAssistButton
          variant="icon"
          contextLabel={`Nota: ${note.title.trim() || note.linkedEvent?.title?.trim() || 'Senza titolo'}`}
          onBeforeOpen={() => {
            setMenu(null);
            setMobileActionsOpen(false);
          }}
          getSourceText={() => htmlToPlainText(note.contentHtml || '')}
          onApplyHtml={(html, mode) => {
            const nextHtml =
              mode === 'replace' ? html : `${note.contentHtml || ''}${html}`;
            onPatchNote(note.id, { contentHtml: nextHtml });
          }}
        />
      )}

      <button
        type="button"
        className="icon-btn-sm"
        title="Sposta nel Cestino"
        onClick={() => {
          setMobileActionsOpen(false);
          onRequestDeleteNote(note);
        }}
      >
        <Trash2 size={12} />
      </button>
      </div>
    </div>
  );
};

interface GiornataFeedViewProps {
  section: Section;
  sections: Section[];
  allNotes: Note[];
  selectedDateIso: string;
  onSelectDate: (iso: string) => void;
  notesInSection: Note[];
  allEvents: CalendarEvent[];
  availableGoogleCalendars?: GoogleCalendarInfo[];
  activeNoteId: string | null;
  onSelectNote: (noteId: string) => void;
  onPatchNote: (noteId: string, patch: NotePatch) => void;
  onCreateNoteForDate: (dateIso: string, linkedEvent?: CalendarEvent) => Promise<void>;
  onMoveNoteToSection: (noteId: string, targetSectionId: string) => void;
  onMoveNoteIntoNote: (sourceNoteId: string, targetNoteId: string) => void;
  onMoveNoteIntoNewNoteInSection: (sourceNoteId: string, targetSectionId: string) => void;
  onCopyNoteToSection: (noteId: string, targetSectionId: string) => void;
  onCopyNoteIntoNote: (sourceNoteId: string, targetNoteId: string) => void;
  onCopyNoteIntoNewNoteInSection: (sourceNoteId: string, targetSectionId: string) => void;
  onJumpToNote: (targetNote: Note, syncGroupId?: string | null) => void;
  onUnlinkSyncedCopy: (noteId: string) => void;
  onOpenLinkSync?: (note: Note) => void;
  onRequestDeleteNote: (note: Note) => void;
  onDiscardEmptyNote: (noteId: string) => void;
  eventTitleOverrides: Record<string, string>;
  eventTimeOverrides: Record<string, { startTime: string; endTime: string }>;
  onUpdateEventTitleOverrides: (next: Record<string, string>) => void;
  onUpdateEventTimeOverrides: (
    next: Record<string, { startTime: string; endTime: string }>
  ) => void;
  focusTitleNoteId?: string | null;
  onConsumeFocusTitle?: () => void;
  searchJumpTarget?: {
    noteId: string;
    query: string;
    syncGroupId?: string | null;
    token: number;
  } | null;
  onClearSearchHighlight?: () => void;
  defaultNoteFontSize?: number;
  defaultNoteFontFamily?: string;
  defaultNoteLineHeight?: string;
}

interface SavedGiornataScroll {
  rangeStartIso: string;
  rangeEndIso: string;
  scrollTop: number;
}

// In-memory only: fresh app open starts on Giornata -> today; switching sections in-app restores last scroll
let lastGiornataScrollCache: SavedGiornataScroll | null = null;

function readSavedGiornataScroll(): SavedGiornataScroll | null {
  return lastGiornataScrollCache;
}

function writeSavedGiornataScroll(state: SavedGiornataScroll): void {
  lastGiornataScrollCache = state;
}

export const GiornataFeedView: React.FC<GiornataFeedViewProps> = ({
  section,
  sections,
  allNotes,
  selectedDateIso,
  onSelectDate,
  notesInSection,
  allEvents,
  availableGoogleCalendars = [],
  activeNoteId,
  onSelectNote,
  onPatchNote,
  onCreateNoteForDate,
  onMoveNoteToSection,
  onMoveNoteIntoNote,
  onMoveNoteIntoNewNoteInSection,
  onCopyNoteToSection,
  onCopyNoteIntoNote,
  onCopyNoteIntoNewNoteInSection,
  onJumpToNote,
  onUnlinkSyncedCopy,
  onOpenLinkSync,
  onRequestDeleteNote,
  onDiscardEmptyNote,
  eventTitleOverrides,
  onUpdateEventTitleOverrides,
  focusTitleNoteId,
  onConsumeFocusTitle,
  searchJumpTarget = null,
  defaultNoteFontSize = DEFAULT_FONT_SIZE,
  defaultNoteFontFamily = DEFAULT_FONT_FAMILY,
  defaultNoteLineHeight = DEFAULT_LINE_HEIGHT,
}) => {
  const todayIso = format(new Date(), 'yyyy-MM-dd');
  const initialSavedScrollRef = useRef<SavedGiornataScroll | null>(
    searchJumpTarget ? null : readSavedGiornataScroll()
  );

  // Continuous visible date window (restore last viewed range in Giornata if available)
  const [rangeStartIso, setRangeStartIso] = useState<string>(
    () =>
      initialSavedScrollRef.current?.rangeStartIso ||
      format(subDays(parseISO(selectedDateIso), 7), 'yyyy-MM-dd')
  );
  const [rangeEndIso, setRangeEndIso] = useState<string>(
    () =>
      initialSavedScrollRef.current?.rangeEndIso ||
      format(addDays(parseISO(selectedDateIso), 14), 'yyyy-MM-dd')
  );

  // Calendar popover state (opened by clicking any date in the feed or header)
  const [showCalendarPopover, setShowCalendarPopover] = useState(false);
  const [calendarMonthDate, setCalendarMonthDate] = useState<Date>(() => parseISO(selectedDateIso));
  const [scrollJumpToken, setScrollJumpToken] = useState(0);

  // Shared sticky toolbar state bound to whichever TipTap editor is focused
  const [activeEditor, setActiveEditor] = useState<Editor | null>(null);
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(null);
  const [editingEventNoteId, setEditingEventNoteId] = useState<string | null>(null);
  const [fullscreenNoteId, setFullscreenNoteId] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<'fontFamily' | 'fontSize' | 'lineHeight' | null>(null);
  const [fsOpenMenu, setFsOpenMenu] = useState<'fontFamily' | 'fontSize' | 'lineHeight' | null>(
    null
  );
  const [selectionFontSize, setSelectionFontSize] = useState<number>(defaultNoteFontSize);
  const [selectionFontFamily, setSelectionFontFamily] = useState<string>(defaultNoteFontFamily);
  const [selectionLineHeight, setSelectionLineHeight] = useState<string>(defaultNoteLineHeight);
  const [, setToolbarTick] = useState(0);
  const [autoFocusNoteId, setAutoFocusNoteId] = useState<string | null>(null);
  const [mobileToolsExpanded, setMobileToolsExpanded] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)').matches : false
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = () => setIsMobileViewport(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const showExtraTools = !isMobileViewport || mobileToolsExpanded;

  const dayRefs = useRef<Map<string, HTMLElement>>(new Map());
  const noteCardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const titleInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const pendingScrollDateRef = useRef<string | null>(
    initialSavedScrollRef.current ? null : selectedDateIso
  );
  const jumpRetryTimerRef = useRef<number | null>(null);
  // On fresh launch, re-align today once async calendar events / notes finish populating days above today
  const pinToInitialDateRef = useRef<string | null>(
    initialSavedScrollRef.current || searchJumpTarget ? null : selectedDateIso
  );
  const pendingRestoreScrollTopRef = useRef<number | null>(
    initialSavedScrollRef.current ? initialSavedScrollRef.current.scrollTop : null
  );
  const feedScrollRef = useRef<HTMLDivElement | null>(null);
  const prevSelectedDateIsoRef = useRef<string>(selectedDateIso);
  const rangeWindowRef = useRef<{ start: string; end: string }>({
    start: rangeStartIso,
    end: rangeEndIso,
  });
  rangeWindowRef.current = { start: rangeStartIso, end: rangeEndIso };
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const fontFamilyAnchorRef = useRef<HTMLDivElement | null>(null);
  const fontSizeAnchorRef = useRef<HTMLDivElement | null>(null);
  const lineHeightAnchorRef = useRef<HTMLDivElement | null>(null);
  const fsFontFamilyAnchorRef = useRef<HTMLDivElement | null>(null);
  const fsFontSizeAnchorRef = useRef<HTMLDivElement | null>(null);
  const fsLineHeightAnchorRef = useRef<HTMLDivElement | null>(null);
  const calPopoverRef = useRef<HTMLDivElement | null>(null);
  const cursorBannerRef = useRef<HTMLButtonElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const mobileKbdBridgeRef = useRef<HTMLTextAreaElement | null>(null);
  const isPickingImageRef = useRef<boolean>(false);
  const pendingImageEditorRef = useRef<Editor | null>(null);

  const openImagePicker = useCallback(() => {
    if (!activeEditor || activeEditor.isDestroyed) return;
    isPickingImageRef.current = true;
    pendingImageEditorRef.current = activeEditor;
    const onWindowFocus = () => {
      window.setTimeout(() => {
        isPickingImageRef.current = false;
      }, 500);
    };
    window.addEventListener('focus', onWindowFocus, { once: true });
    imageInputRef.current?.click();
  }, [activeEditor]);

  const handleEventTitleChange = useCallback(
    (ev: CalendarEvent, nextTitle: string, linkedNote?: Note) => {
      onUpdateEventTitleOverrides({ ...eventTitleOverrides, [ev.id]: nextTitle });
      if (linkedNote) {
        const effectiveTitle = nextTitle.trim() ? nextTitle : ev.title;
        onPatchNote(linkedNote.id, {
          title: effectiveTitle,
          linkedEvent: linkedNote.linkedEvent
            ? { ...linkedNote.linkedEvent, title: effectiveTitle }
            : { ...ev, title: effectiveTitle },
        });
      }
    },
    [eventTitleOverrides, onUpdateEventTitleOverrides, onPatchNote]
  );

  const handleEventTitleBlur = useCallback(
    (ev: CalendarEvent, currentValue: string, linkedNote?: Note) => {
      if (!currentValue.trim()) {
        if (ev.id in eventTitleOverrides) {
          const next = { ...eventTitleOverrides };
          delete next[ev.id];
          onUpdateEventTitleOverrides(next);
        }
        if (linkedNote) {
          onPatchNote(linkedNote.id, {
            title: ev.title,
            linkedEvent: linkedNote.linkedEvent
              ? { ...linkedNote.linkedEvent, title: ev.title }
              : { ...ev, title: ev.title },
          });
        }
      }
    },
    [eventTitleOverrides, onUpdateEventTitleOverrides, onPatchNote]
  );

  const closeFullscreen = useCallback(() => {
    if (fullscreenNoteId) {
      const fsNote = notesInSection.find((n) => n.id === fullscreenNoteId);
      if (fsNote?.linkedEvent && isHtmlEmpty(fsNote.contentHtml)) {
        setEditingEventNoteId((cur) => (cur === fsNote.id ? null : cur));
      } else if (
        fsNote &&
        !fsNote.linkedEvent &&
        !fsNote.syncGroupId &&
        !fsNote.title.trim() &&
        isHtmlEmpty(fsNote.contentHtml)
      ) {
        onDiscardEmptyNote(fsNote.id);
      }
      setFocusedNoteId(null);
      setAutoFocusNoteId(null);
      setActiveEditor(null);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    }
    setFullscreenNoteId(null);
  }, [fullscreenNoteId, notesInSection, onDiscardEmptyNote]);

  // Document-level click-outside handler so clicking anywhere outside a note/event card
  // always clears active state (even after closing fullscreen or when card lacked DOM focus)
  useEffect(() => {
    if (fullscreenNoteId) return;
    if (!focusedNoteId && !editingEventNoteId) return;
    const handleDocMouseDown = (e: MouseEvent) => {
      if (isPickingImageRef.current) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (toolbarRef.current?.contains(target)) return;
      if (target.closest('[data-toolbar-popover="true"]')) return;
      if (cursorBannerRef.current?.contains(target)) return;
      if (target.closest('.giornata-note-card') || target.closest('.giornata-event-card')) {
        return;
      }

      const prevFocusedId = focusedNoteId;
      setFocusedNoteId(null);
      setActiveEditor(null);
      setAutoFocusNoteId(null);

      if (editingEventNoteId) {
        const evNote = notesInSection.find((n) => n.id === editingEventNoteId);
        if (!evNote || isHtmlEmpty(evNote.contentHtml)) {
          setEditingEventNoteId(null);
        }
      }

      if (prevFocusedId) {
        const prevNote = notesInSection.find((n) => n.id === prevFocusedId);
        if (
          prevNote &&
          !prevNote.linkedEvent &&
          !prevNote.syncGroupId &&
          !prevNote.title.trim() &&
          isHtmlEmpty(prevNote.contentHtml)
        ) {
          onDiscardEmptyNote(prevNote.id);
        }
      }
    };
    document.addEventListener('mousedown', handleDocMouseDown);
    return () => document.removeEventListener('mousedown', handleDocMouseDown);
  }, [fullscreenNoteId, focusedNoteId, editingEventNoteId, notesInSection, onDiscardEmptyNote]);

  // Close fullscreen overlay on Escape
  useEffect(() => {
    if (!fullscreenNoteId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeFullscreen();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [fullscreenNoteId, closeFullscreen]);

  // Close popovers on outside click / Escape
  useEffect(() => {
    if (!openMenu && !showCalendarPopover) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (target instanceof Element && target.closest('[data-toolbar-popover="true"]')) {
        return;
      }
      if (openMenu && toolbarRef.current && !toolbarRef.current.contains(target)) {
        setOpenMenu(null);
      }
      if (showCalendarPopover && calPopoverRef.current && !calPopoverRef.current.contains(target)) {
        setShowCalendarPopover(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setShowCalendarPopover(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openMenu, showCalendarPopover]);

  // If selectedDateIso changes while mounted and jumps outside the loaded range, recenter
  useEffect(() => {
    const dateChanged = prevSelectedDateIsoRef.current !== selectedDateIso;
    prevSelectedDateIsoRef.current = selectedDateIso;
    setCalendarMonthDate(parseISO(selectedDateIso));
    if (!dateChanged) return;
    if (selectedDateIso < rangeStartIso || selectedDateIso > rangeEndIso) {
      const target = parseISO(selectedDateIso);
      setRangeStartIso(format(subDays(target, 7), 'yyyy-MM-dd'));
      setRangeEndIso(format(addDays(target, 14), 'yyyy-MM-dd'));
      pendingRestoreScrollTopRef.current = null;
      pendingScrollDateRef.current = selectedDateIso;
    }
  }, [selectedDateIso, rangeStartIso, rangeEndIso]);

  const visibleDays = useMemo(() => {
    const start = parseISO(rangeStartIso);
    const end = parseISO(rangeEndIso);
    if (start > end) return [selectedDateIso];
    return eachDayOfInterval({ start, end }).map((d) => format(d, 'yyyy-MM-dd'));
  }, [rangeStartIso, rangeEndIso, selectedDateIso]);

  const scrollToDayElement = useCallback((el: HTMLElement) => {
    const scroller = feedScrollRef.current;
    if (!scroller) {
      el.scrollIntoView({ behavior: 'auto', block: 'start' });
      return;
    }
    const scrollerRect = scroller.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const rawOffsetFromTop = scroller.scrollTop + (elRect.top - scrollerRect.top);
    const targetTop = Math.max(0, Math.round(rawOffsetFromTop - 8));
    scroller.scrollTop = targetTop;
    writeSavedGiornataScroll({
      rangeStartIso: rangeWindowRef.current.start,
      rangeEndIso: rangeWindowRef.current.end,
      scrollTop: scroller.scrollTop,
    });
  }, []);

  // Restore last scroll position when returning to Giornata, or position to target date on first visit/jump
  useLayoutEffect(() => {
    const savedTop = pendingRestoreScrollTopRef.current;
    if (savedTop !== null) {
      const scroller = feedScrollRef.current;
      if (scroller) {
        pendingRestoreScrollTopRef.current = null;
        scroller.scrollTop = savedTop;
        requestAnimationFrame(() => {
          if (feedScrollRef.current) {
            feedScrollRef.current.scrollTop = savedTop;
          }
        });
      }
      return;
    }
    const targetIso = pendingScrollDateRef.current || pinToInitialDateRef.current;
    if (!targetIso) return;
    const el = dayRefs.current.get(targetIso);
    if (el) {
      const wasExplicitJump = Boolean(pendingScrollDateRef.current);
      pendingScrollDateRef.current = null;
      scrollToDayElement(el);
      if (wasExplicitJump) {
        if (jumpRetryTimerRef.current !== null) {
          window.clearTimeout(jumpRetryTimerRef.current);
          jumpRetryTimerRef.current = null;
        }
        requestAnimationFrame(() => {
          const latestEl = dayRefs.current.get(targetIso);
          if (latestEl) scrollToDayElement(latestEl);
        });
        jumpRetryTimerRef.current = window.setTimeout(() => {
          jumpRetryTimerRef.current = null;
          const latestEl = dayRefs.current.get(targetIso);
          if (latestEl) scrollToDayElement(latestEl);
        }, 140);
      }
    }
  }, [
    visibleDays,
    selectedDateIso,
    allEvents.length,
    notesInSection.length,
    scrollJumpToken,
    scrollToDayElement,
  ]);

  const cancelInitialPin = useCallback(() => {
    pinToInitialDateRef.current = null;
    if (jumpRetryTimerRef.current !== null) {
      window.clearTimeout(jumpRetryTimerRef.current);
      jumpRetryTimerRef.current = null;
    }
  }, []);

  // Persist exact scroll position on scroll and before unmounting Giornata
  const scrollSaveTimerRef = useRef<number | null>(null);
  const handleFeedScroll = useCallback(() => {
    if (scrollSaveTimerRef.current !== null) {
      window.clearTimeout(scrollSaveTimerRef.current);
    }
    scrollSaveTimerRef.current = window.setTimeout(() => {
      scrollSaveTimerRef.current = null;
      const scroller = feedScrollRef.current;
      if (!scroller) return;
      writeSavedGiornataScroll({
        rangeStartIso: rangeWindowRef.current.start,
        rangeEndIso: rangeWindowRef.current.end,
        scrollTop: scroller.scrollTop,
      });
    }, 280);
  }, []);

  useEffect(() => {
    return () => {
      if (scrollSaveTimerRef.current !== null) {
        window.clearTimeout(scrollSaveTimerRef.current);
      }
      if (jumpRetryTimerRef.current !== null) {
        window.clearTimeout(jumpRetryTimerRef.current);
      }
      const scroller = feedScrollRef.current;
      if (scroller) {
        writeSavedGiornataScroll({
          rangeStartIso: rangeWindowRef.current.start,
          rangeEndIso: rangeWindowRef.current.end,
          scrollTop: scroller.scrollTop,
        });
      }
    };
  }, []);

  // Scroll directly to the exact note card / matched text when jumping from Search (Ctrl+K)
  const lastHandledSearchTokenRef = useRef<number>(0);
  useEffect(() => {
    if (!searchJumpTarget || searchJumpTarget.token === lastHandledSearchTokenRef.current) return;
    const targetNote = notesInSection.find(
      (n) => !n.deleted && n.id === searchJumpTarget.noteId
    );
    if (!targetNote) return;

    // Ensure the target note's date is inside the visible range first
    if (targetNote.dateIso < rangeStartIso || targetNote.dateIso > rangeEndIso) {
      const targetDate = parseISO(targetNote.dateIso);
      setRangeStartIso(format(subDays(targetDate, 7), 'yyyy-MM-dd'));
      setRangeEndIso(format(addDays(targetDate, 7), 'yyyy-MM-dd'));
      return;
    }

    if (targetNote.linkedEvent) {
      setEditingEventNoteId(targetNote.id);
    }

    const cardEl = noteCardRefs.current.get(targetNote.id);
    if (!cardEl) return;

    lastHandledSearchTokenRef.current = searchJumpTarget.token;
    pendingScrollDateRef.current = null;
    setFocusedNoteId(targetNote.id);

    // Wait 2 frames so ProseMirror search highlight decorations are painted in DOM
    const raf1 = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const matchEl = cardEl.querySelector('.giorno-search-match') as HTMLElement | null;
        const scrollTarget = matchEl || cardEl;
        scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    return () => cancelAnimationFrame(raf1);
  }, [searchJumpTarget, notesInSection, visibleDays, rangeStartIso, rangeEndIso]);

  // Index notes by dateIso sorted chronologically ASC so each new note appears BELOW existing ones
  const notesByDate = useMemo(() => {
    const map = new Map<string, Note[]>();
    for (const n of notesInSection) {
      if (n.deleted) continue;
      const arr = map.get(n.dateIso);
      if (arr) arr.push(n);
      else map.set(n.dateIso, [n]);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    }
    return map;
  }, [notesInSection]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of allEvents) {
      const arr = map.get(ev.dateIso);
      if (arr) arr.push(ev);
      else map.set(ev.dateIso, [ev]);
    }
    return map;
  }, [allEvents]);

  const datesWithContent = useMemo(() => {
    const set = new Set<string>();
    for (const n of notesInSection) {
      if (!n.deleted) set.add(n.dateIso);
    }
    for (const ev of allEvents) {
      set.add(ev.dateIso);
    }
    return set;
  }, [notesInSection, allEvents]);

  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(calendarMonthDate), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(calendarMonthDate), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [calendarMonthDate]);

  const jumpToDate = useCallback(
    (iso: string) => {
      setShowCalendarPopover(false);
      pinToInitialDateRef.current = null;
      pendingRestoreScrollTopRef.current = null;
      if (jumpRetryTimerRef.current !== null) {
        window.clearTimeout(jumpRetryTimerRef.current);
        jumpRetryTimerRef.current = null;
      }
      if (
        window.innerWidth <= 768 &&
        document.activeElement instanceof HTMLElement &&
        document.activeElement.isContentEditable
      ) {
        document.activeElement.blur();
      }
      const target = parseISO(iso);
      const minEndIso = format(addDays(target, 14), 'yyyy-MM-dd');
      const isOutsideRange = iso < rangeStartIso || iso > rangeEndIso;
      if (isOutsideRange) {
        setRangeStartIso(format(subDays(target, 7), 'yyyy-MM-dd'));
        setRangeEndIso(minEndIso);
      } else if (rangeEndIso < minEndIso) {
        setRangeEndIso(minEndIso);
      }
      onSelectDate(iso);
      setCalendarMonthDate(target);
      pendingScrollDateRef.current = iso;
      setScrollJumpToken((t) => t + 1);
      if (!isOutsideRange) {
        const el = dayRefs.current.get(iso);
        if (el) {
          scrollToDayElement(el);
        }
      }
    },
    [onSelectDate, rangeStartIso, rangeEndIso, scrollToDayElement]
  );

  const openCalendarOnDate = useCallback((iso: string) => {
    setCalendarMonthDate(parseISO(iso));
    setShowCalendarPopover(true);
  }, []);

  const activeBaseTypography = useMemo(() => {
    const targetId = fullscreenNoteId || focusedNoteId;
    const target = targetId ? notesInSection.find((n) => n.id === targetId) : null;
    return {
      fontSize: target?.defaultFontSize ?? defaultNoteFontSize,
      fontFamily: target?.defaultFontFamily ?? defaultNoteFontFamily,
      lineHeight: target?.defaultLineHeight ?? defaultNoteLineHeight,
    };
  }, [
    fullscreenNoteId,
    focusedNoteId,
    notesInSection,
    defaultNoteFontSize,
    defaultNoteFontFamily,
    defaultNoteLineHeight,
  ]);
  const activeBaseFontSize = activeBaseTypography.fontSize;
  const activeBaseFontFamily = activeBaseTypography.fontFamily;
  const activeBaseLineHeight = activeBaseTypography.lineHeight;

  const syncSelectionState = useCallback(
    (ed: Editor) => {
      const attrs = ed.getAttributes('fontSize');
      const parsed = attrs?.size ? parseInt(String(attrs.size), 10) : activeBaseFontSize;
      setSelectionFontSize(Number.isNaN(parsed) ? activeBaseFontSize : parsed);

      const ffAttrs = ed.getAttributes('fontFamily');
      if (ffAttrs?.family) {
        setSelectionFontFamily(String(ffAttrs.family));
      } else if (ed.isActive('resizableTextBox', { isCode: true })) {
        setSelectionFontFamily(INCONSOLATA_FONT_FAMILY);
      } else {
        setSelectionFontFamily(activeBaseFontFamily);
      }

      const pAttrs = ed.getAttributes('paragraph');
      setSelectionLineHeight(
        pAttrs?.lineHeight ? String(pAttrs.lineHeight) : activeBaseLineHeight
      );
      setToolbarTick((t) => t + 1);
    },
    [activeBaseFontSize, activeBaseFontFamily, activeBaseLineHeight]
  );

  useEffect(() => {
    if (!activeEditor || activeEditor.isDestroyed) {
      setSelectionFontSize(activeBaseFontSize);
      setSelectionFontFamily(activeBaseFontFamily);
      setSelectionLineHeight(activeBaseLineHeight);
      return;
    }
    const attrs = activeEditor.getAttributes('fontSize');
    if (!attrs?.size) setSelectionFontSize(activeBaseFontSize);
    const ffAttrs = activeEditor.getAttributes('fontFamily');
    if (!ffAttrs?.family) {
      setSelectionFontFamily(
        activeEditor.isActive('resizableTextBox', { isCode: true })
          ? INCONSOLATA_FONT_FAMILY
          : activeBaseFontFamily
      );
    }
    const pAttrs = activeEditor.getAttributes('paragraph');
    if (!pAttrs?.lineHeight) setSelectionLineHeight(activeBaseLineHeight);
  }, [activeBaseFontSize, activeBaseFontFamily, activeBaseLineHeight, activeEditor]);

  const handleEditorFocus = useCallback(
    (ed: Editor, note: Note) => {
      setActiveEditor(ed);
      setFocusedNoteId(note.id);
      if (note.linkedEvent) {
        setEditingEventNoteId(note.id);
      } else {
        setEditingEventNoteId(null);
      }
      onSelectDate(note.dateIso);
      onSelectNote(note.id);
    },
    [onSelectDate, onSelectNote]
  );

  const toggleActiveMark = (mark: 'bold' | 'italic' | 'underline' | 'strike') => {
    if (!activeEditor || activeEditor.isDestroyed) return;
    if (hasMultiSelection(activeEditor)) {
      toggleMarkAcrossSelections(activeEditor, mark);
    } else if (mark === 'bold') {
      activeEditor.chain().focus().toggleBold().run();
    } else if (mark === 'italic') {
      activeEditor.chain().focus().toggleItalic().run();
    } else if (mark === 'underline') {
      activeEditor.chain().focus().toggleUnderline().run();
    } else {
      activeEditor.chain().focus().toggleStrike().run();
    }
    setToolbarTick((t) => t + 1);
  };

  const applySelectionFontFamily = (nextFamily: string) => {
    setSelectionFontFamily(nextFamily);
    if (!activeEditor || activeEditor.isDestroyed) return;
    const isDefault = nextFamily === activeBaseFontFamily;
    const resolvedVal = nextFamily === DEFAULT_FONT_FAMILY ? 'var(--font-sans)' : nextFamily;
    if (hasMultiSelection(activeEditor)) {
      setFontFamilyAcrossSelections(activeEditor, isDefault ? null : resolvedVal);
      setToolbarTick((t) => t + 1);
      return;
    }
    if (isDefault) {
      activeEditor.chain().focus().unsetFontFamily().run();
    } else {
      activeEditor.chain().focus().setFontFamily(resolvedVal).run();
    }
    setToolbarTick((t) => t + 1);
  };

  const applySelectionFontSize = (nextPx: number) => {
    const clamped = Math.min(36, Math.max(10, nextPx));
    setSelectionFontSize(clamped);
    if (!activeEditor || activeEditor.isDestroyed) return;
    if (hasMultiSelection(activeEditor)) {
      setFontSizeAcrossSelections(
        activeEditor,
        clamped === activeBaseFontSize ? null : `${clamped}px`
      );
      setToolbarTick((t) => t + 1);
      return;
    }
    if (clamped === activeBaseFontSize) {
      activeEditor.chain().focus().unsetFontSize().run();
    } else {
      activeEditor.chain().focus().setFontSize(`${clamped}px`).run();
    }
    setToolbarTick((t) => t + 1);
  };

  const applySelectionLineHeight = (nextLh: string) => {
    setSelectionLineHeight(nextLh);
    if (!activeEditor || activeEditor.isDestroyed) return;
    if (hasMultiSelection(activeEditor)) {
      setLineHeightAcrossSelections(
        activeEditor,
        nextLh === activeBaseLineHeight ? null : nextLh
      );
      setToolbarTick((t) => t + 1);
      return;
    }
    if (nextLh === activeBaseLineHeight) {
      activeEditor.chain().focus().unsetLineHeight().run();
    } else {
      activeEditor.chain().focus().setLineHeight(nextLh).run();
    }
    setToolbarTick((t) => t + 1);
  };

  const handleCreateAndFocus = async (dateIso: string, linkedEvent?: CalendarEvent) => {
    if (window.innerWidth <= 768) {
      mobileKbdBridgeRef.current?.focus({ preventScroll: true });
    }
    onSelectDate(dateIso);
    await onCreateNoteForDate(dateIso, linkedEvent);
    if (linkedEvent) {
      setAutoFocusNoteId('__next__');
    }
  };

  useEffect(() => {
    if (!focusTitleNoteId) return;
    const input = titleInputRefs.current.get(focusTitleNoteId);
    if (input) {
      setFocusedNoteId(focusTitleNoteId);
      input.focus({ preventScroll: true });
      onConsumeFocusTitle?.();
    }
  }, [focusTitleNoteId, notesInSection, onConsumeFocusTitle]);

  useEffect(() => {
    if (autoFocusNoteId === '__next__' && activeNoteId) {
      setAutoFocusNoteId(activeNoteId);
      setFocusedNoteId(activeNoteId);
      const created = notesInSection.find((n) => n.id === activeNoteId);
      if (created?.linkedEvent) {
        setEditingEventNoteId(activeNoteId);
      }
    }
  }, [autoFocusNoteId, activeNoteId, notesInSection]);

  const activeLineHeightObj =
    LINE_HEIGHT_OPTIONS.find((o) => o.value === selectionLineHeight) || LINE_HEIGHT_OPTIONS[0];
  const editorReady = Boolean(activeEditor && !activeEditor.isDestroyed);

  const currentHighlightedNoteId = focusedNoteId;
  const focusedNoteObj = useMemo(
    () => notesInSection.find((n) => n.id === currentHighlightedNoteId && !n.deleted) || null,
    [notesInSection, currentHighlightedNoteId]
  );

  const activeContextDateIso = focusedNoteObj?.dateIso || selectedDateIso;

  const sheetRef = useRef<HTMLElement | null>(null);
  const stickyHeaderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const sheet = sheetRef.current;
    const header = stickyHeaderRef.current;
    if (!sheet || !header) return;
    const syncHeaderHeight = () => {
      const h = Math.round(header.getBoundingClientRect().height);
      if (h > 0) {
        sheet.style.setProperty('--giornata-header-h', `${h}px`);
      }
    };
    syncHeaderHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncHeaderHeight);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);

  return (
    <main className="editor-sheet giornata-sheet" ref={sheetRef}>
      <textarea
        ref={mobileKbdBridgeRef}
        aria-hidden="true"
        tabIndex={-1}
        className="mobile-kbd-bridge"
      />
      {/* Sticky Top Header + Shared Formatting Toolbar */}
      <div className="giornata-sticky-header" ref={stickyHeaderRef}>
        <div className="giornata-header-bar">
          <div className="giornata-header-left" ref={calPopoverRef}>
            <button
              type="button"
              className={`pill-btn tonal giornata-date-pill ${showCalendarPopover ? 'open' : ''}`}
              onClick={() => setShowCalendarPopover((v) => !v)}
              title="Apri calendario per passare velocemente a un'altra data"
            >
              <Calendar size={12} />
              <span style={{ textTransform: 'capitalize' }}>
                {format(parseISO(activeContextDateIso), 'EEE d MMM yyyy', { locale: it })}
              </span>
              <ChevronDown
                size={12}
                className={`m3-dropdown-chevron ${showCalendarPopover ? 'open' : ''}`}
              />
            </button>

            <button
              type="button"
              className="oggi-btn"
              onClick={() => jumpToDate(format(new Date(), 'yyyy-MM-dd'))}
              title="Torna subito alla giornata di oggi"
            >
              Oggi
            </button>

            {focusedNoteObj && (
              <button
                ref={cursorBannerRef}
                type="button"
                className="giornata-cursor-banner"
                title="Torna subito dove si trova il cursore"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const cardEl = noteCardRefs.current.get(focusedNoteObj.id);
                  if (cardEl) {
                    cardEl.scrollIntoView({ behavior: 'auto', block: 'center' });
                  } else {
                    jumpToDate(focusedNoteObj.dateIso);
                  }
                  if (activeEditor && !activeEditor.isDestroyed) {
                    activeEditor.commands.focus();
                  }
                }}
              >
                <span className="giornata-cursor-pulse" />
                <PenLine size={11} />
                <span className="giornata-cursor-title">
                  {focusedNoteObj.title.trim() ||
                    (focusedNoteObj.linkedEvent
                      ? eventTitleOverrides[focusedNoteObj.linkedEvent.id] ||
                        focusedNoteObj.linkedEvent.title
                      : '') ||
                    'Nota senza titolo'}
                </span>
              </button>
            )}

            {/* Quick Calendar Popover */}
            {showCalendarPopover && (
              <div className="giornata-cal-popover" role="dialog" aria-label="Seleziona data">
                <div className="mini-cal-header">
                  <div className="cal-nav-group">
                    <button
                      type="button"
                      className="icon-btn-sm"
                      title="Mese precedente"
                      onClick={() => setCalendarMonthDate((d) => subMonths(d, 1))}
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <span className="cal-month-title">
                      {format(calendarMonthDate, 'MMMM yyyy', { locale: it })}
                    </span>
                    <button
                      type="button"
                      className="icon-btn-sm"
                      title="Mese successivo"
                      onClick={() => setCalendarMonthDate((d) => addMonths(d, 1))}
                    >
                      <ChevronRight size={15} />
                    </button>
                  </div>
                  <button
                    type="button"
                    className="oggi-btn"
                    onClick={() => jumpToDate(format(new Date(), 'yyyy-MM-dd'))}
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
                    const isSelected = iso === activeContextDateIso;
                    const isToday = iso === todayIso;
                    const inMonth = isSameMonth(day, calendarMonthDate);
                    const hasDot = datesWithContent.has(iso);
                    return (
                      <button
                        key={iso}
                        type="button"
                        className={`cal-day ${!inMonth ? 'other-month' : ''} ${
                          isToday ? 'is-today' : ''
                        } ${isSelected ? 'selected' : ''}`}
                        onClick={() => jumpToDate(iso)}
                      >
                        <span>{format(day, 'd')}</span>
                        {hasDot && <span className="cal-dot" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Shared Material 3 Expressive Pill Toolbar (targets focused note/appointment) */}
          <div
            className={`m3-toolbar giornata-toolbar ${editorReady ? '' : 'idle'} ${
              mobileToolsExpanded ? 'mobile-expanded' : ''
            }`}
            ref={toolbarRef}
            role="toolbar"
            aria-label="Formattazione testo"
          >
            {showExtraTools && (<span className="tb-mobile-extra-inline">
            <div ref={fontFamilyAnchorRef} className="m3-dropdown-anchor">
              <button
                type="button"
                className={`m3-dropdown-trigger ${openMenu === 'fontFamily' ? 'open' : ''} ${
                  selectionFontFamily !== defaultNoteFontFamily ? 'tonal' : ''
                }`}
                aria-label="Carattere testo selezionato"
                title="Carattere (font) del testo selezionato"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setOpenMenu((m) => (m === 'fontFamily' ? null : 'fontFamily'))}
              >
                <span style={{ maxWidth: 78, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {(
                    FONT_FAMILY_OPTIONS.find((o) => o.value === selectionFontFamily) ||
                    FONT_FAMILY_OPTIONS[0]
                  ).label}
                </span>
                <ChevronDown
                  size={12}
                  className={`m3-dropdown-chevron ${openMenu === 'fontFamily' ? 'open' : ''}`}
                />
              </button>

              <ToolbarPopover
                open={openMenu === 'fontFamily'}
                anchorRef={fontFamilyAnchorRef}
                onClose={() => setOpenMenu((m) => (m === 'fontFamily' ? null : m))}
                className="m3-dropdown-menu"
                style={{ minWidth: 175 }}
              >
                <div className="m3-dropdown-header">Carattere</div>
                <div className="m3-dropdown-list">
                  {FONT_FAMILY_OPTIONS.map((opt) => {
                    const isSelected = selectionFontFamily === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        className={`m3-dropdown-item ${isSelected ? 'active' : ''}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          applySelectionFontFamily(opt.value);
                          setOpenMenu(null);
                        }}
                      >
                        <span className="m3-dropdown-item-main">
                          <span style={{ fontFamily: opt.cssFamily }}>{opt.label}</span>
                          {opt.value === defaultNoteFontFamily && (
                            <span className="m3-dropdown-badge">Default</span>
                          )}
                        </span>
                        {isSelected && <Check size={12} />}
                      </button>
                    );
                  })}
                </div>
              </ToolbarPopover>
            </div>

            <span className="tb-divider" />

            <button
              type="button"
              className="tb-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applySelectionFontSize(selectionFontSize - 2)}
              title="Riduci dimensione testo selezionato"
            >
              <Minus size={12} />
            </button>

            <div ref={fontSizeAnchorRef} className="m3-dropdown-anchor">
              <button
                type="button"
                className={`m3-dropdown-trigger ${openMenu === 'fontSize' ? 'open' : ''}`}
                aria-label="Dimensione testo selezionato"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setOpenMenu((m) => (m === 'fontSize' ? null : 'fontSize'))}
              >
                <span>{selectionFontSize}</span>
                <ChevronDown
                  size={12}
                  className={`m3-dropdown-chevron ${openMenu === 'fontSize' ? 'open' : ''}`}
                />
              </button>

              <ToolbarPopover
                open={openMenu === 'fontSize'}
                anchorRef={fontSizeAnchorRef}
                onClose={() => setOpenMenu((m) => (m === 'fontSize' ? null : m))}
                className="m3-dropdown-menu font-size-menu"
                role="listbox"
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
                          {sz === defaultNoteFontSize && (
                            <span className="m3-dropdown-badge">Default</span>
                          )}
                        </span>
                        {isSelected && <Check size={12} />}
                      </button>
                    );
                  })}
                </div>
              </ToolbarPopover>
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

            <div ref={lineHeightAnchorRef} className="m3-dropdown-anchor">
              <button
                type="button"
                className={`m3-dropdown-trigger ${openMenu === 'lineHeight' ? 'open' : ''} ${
                  selectionLineHeight !== defaultNoteLineHeight ? 'tonal' : ''
                }`}
                aria-label="Interlinea righe selezionate"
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

              <ToolbarPopover
                open={openMenu === 'lineHeight'}
                anchorRef={lineHeightAnchorRef}
                onClose={() => setOpenMenu((m) => (m === 'lineHeight' ? null : m))}
                className="m3-dropdown-menu line-height-menu"
                role="listbox"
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
              </ToolbarPopover>
            </div>

            <span className="tb-divider" />
            </span>)}

            <button
              type="button"
              className={`tb-btn ${editorReady && activeEditor?.isActive('bold') ? 'active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleActiveMark('bold')}
              title="Grassetto (Ctrl+B)"
            >
              <Bold size={14} />
            </button>
            <button
              type="button"
              className={`tb-btn ${editorReady && activeEditor?.isActive('italic') ? 'active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleActiveMark('italic')}
              title="Corsivo (Ctrl+I)"
            >
              <Italic size={14} />
            </button>
            {showExtraTools && (<span className="tb-mobile-extra-inline">
            <button
              type="button"
              className={`tb-btn ${editorReady && activeEditor?.isActive('underline') ? 'active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleActiveMark('underline')}
              title="Sottolineato (Ctrl+U)"
            >
              <UnderlineIcon size={14} />
            </button>
            <button
              type="button"
              className={`tb-btn ${editorReady && activeEditor?.isActive('strike') ? 'active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleActiveMark('strike')}
              title="Barrato (Ctrl+Shift+S)"
            >
              <Strikethrough size={14} />
            </button>

            <TextColorButtons
              editor={activeEditor}
              iconSize={14}
              onApplied={() => setToolbarTick((t) => t + 1)}
            />
            <TextAlignButton
              editor={activeEditor}
              iconSize={14}
              onApplied={() => setToolbarTick((t) => t + 1)}
            />
            </span>)}

            <span className="tb-divider" />

            <button
              type="button"
              className={`tb-btn ${editorReady && activeEditor?.isActive('taskList') ? 'active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => activeEditor?.chain().focus().toggleTaskList().run()}
              title="Checkbox / Checklist"
            >
              <CheckSquare size={14} />
            </button>
            <BulletListButton
              editor={activeEditor}
              iconSize={14}
              onApplied={() => setToolbarTick((t) => t + 1)}
            />
            {showExtraTools && (<span className="tb-mobile-extra-inline">
            <SymbolPickerButton editor={activeEditor} />

            <span className="tb-divider" />

            <button
              type="button"
              className="tb-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={openImagePicker}
              title="Inserisci immagine (oppure incolla con Ctrl+V o trascina)"
            >
              <ImagePlus size={14} />
            </button>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={async (e) => {
                const files = Array.from(e.target.files || []);
                e.target.value = '';
                const targetEd =
                  pendingImageEditorRef.current && !pendingImageEditorRef.current.isDestroyed
                    ? pendingImageEditorRef.current
                    : activeEditor;
                pendingImageEditorRef.current = null;
                isPickingImageRef.current = false;
                if (!targetEd || targetEd.isDestroyed || files.length === 0) return;
                for (const f of files) {
                  await insertImageFileIntoEditor(targetEd, f);
                }
              }}
            />

            <TableMenuButton editor={activeEditor} />

            <button
              type="button"
              className={`tb-btn ${
                editorReady &&
                activeEditor?.isActive('resizableTextBox') &&
                !activeEditor?.isActive('resizableTextBox', { isCode: true })
                  ? 'active'
                  : ''
              }`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertTextBoxIntoEditor(activeEditor)}
              title="Inserisci box di testo posizionabile"
            >
              <SquarePen size={14} />
            </button>
            <button
              type="button"
              className={`tb-btn ${
                editorReady && activeEditor?.isActive('resizableTextBox', { isCode: true })
                  ? 'active'
                  : ''
              }`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertCodeBoxIntoEditor(activeEditor)}
              title="Inserisci sezione di codice (Inconsolata)"
            >
              <Code2 size={14} />
            </button>
            </span>)}

            <button
              type="button"
              className={`tb-link-btn mobile-toolbar-more-btn ${mobileToolsExpanded ? 'active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setMobileToolsExpanded((v) => !v)}
              title={mobileToolsExpanded ? 'Nascondi strumenti aggiuntivi' : 'Mostra tutti gli strumenti di formattazione'}
            >
              <SlidersHorizontal size={13} />
              <span>{mobileToolsExpanded ? 'Meno' : 'Strumenti'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Continuous Scrollable Days Sheet */}
      <div
        className="giornata-feed-scroll"
        ref={feedScrollRef}
        onScroll={handleFeedScroll}
        onTouchStart={cancelInitialPin}
        onWheel={cancelInitialPin}
        onPointerDown={cancelInitialPin}
      >
        <div className="giornata-feed-inner">
          <div className="giornata-range-loader">
            <button
              type="button"
              className="pill-btn"
              onClick={() =>
                setRangeStartIso((prev) => format(subDays(parseISO(prev), 7), 'yyyy-MM-dd'))
              }
            >
              <ChevronUp size={13} /> Carica 7 giorni precedenti
            </button>
          </div>

          {visibleDays.map((dayIso) => {
            const isToday = dayIso === todayIso;
            const isEditingDay = Boolean(focusedNoteObj && focusedNoteObj.dateIso === dayIso);
            const rawDayEvents = eventsByDate.get(dayIso) || [];
            const dayNotes = notesByDate.get(dayIso) || [];

            // Map synced events to at most one primary linked note so extra notes are always shown
            const eventNoteMap = new Map<string, Note>();
            const primaryEventNoteIds = new Set<string>();
            const syncedIds = new Set(rawDayEvents.map((e) => e.id));
            for (const n of dayNotes) {
              const evId = n.linkedEvent?.id;
              if (evId && syncedIds.has(evId) && !eventNoteMap.has(evId)) {
                eventNoteMap.set(evId, n);
                primaryEventNoteIds.add(n.id);
              }
            }

            // Sort appointments by live calendar start time
            const dayEvents = [...rawDayEvents].sort((a, b) => {
              const noteA = eventNoteMap.get(a.id);
              const noteB = eventNoteMap.get(b.id);
              const startA = a.startTime || noteA?.linkedEvent?.startTime;
              const startB = b.startTime || noteB?.linkedEvent?.startTime;
              const diffStart = timeSortKey(startA) - timeSortKey(startB);
              if (diffStart !== 0) return diffStart;
              const endA = a.endTime ?? noteA?.linkedEvent?.endTime;
              const endB = b.endTime ?? noteB?.linkedEvent?.endTime;
              const diffEnd = timeSortKey(endA) - timeSortKey(endB);
              if (diffEnd !== 0) return diffEnd;
              return a.id.localeCompare(b.id);
            });

            // Sort free notes: any note with a linkedEvent startTime sorts chronologically by startTime,
            // followed by untimed notes in creation order
            const freeNotes = dayNotes
              .filter((n) => !primaryEventNoteIds.has(n.id))
              .sort((a, b) => {
                const keyA = timeSortKey(a.linkedEvent?.startTime);
                const keyB = timeSortKey(b.linkedEvent?.startTime);
                if (keyA !== keyB) return keyA - keyB;
                return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
              });

            return (
              <section
                key={dayIso}
                ref={(el) => {
                  if (el) dayRefs.current.set(dayIso, el);
                  else dayRefs.current.delete(dayIso);
                }}
                className={`giornata-day-block ${isToday ? 'is-today' : ''} ${
                  isEditingDay ? 'is-active-day' : ''
                }`}
              >
                {/* Clickable Date Header -> opens quick calendar popover */}
                <div className="giornata-day-header">
                  <button
                    type="button"
                    className="giornata-date-trigger"
                    onClick={() => openCalendarOnDate(dayIso)}
                    title="Clicca per aprire il calendario e passare velocemente a un'altra data"
                  >
                    {isToday && <span className="giornata-today-chip">Oggi</span>}
                    {isEditingDay && !isToday && (
                      <span className="giornata-active-day-chip">
                        <span className="giornata-cursor-pulse" /> In modifica
                      </span>
                    )}
                    <span className="giornata-date-heading">
                      <span className="date-full">
                        {format(parseISO(dayIso), 'EEEE d MMMM yyyy', { locale: it })}
                      </span>
                      <span className="date-short">
                        {format(parseISO(dayIso), 'EEE d MMM yyyy', { locale: it })}
                      </span>
                    </span>
                    <Calendar size={13} className="giornata-date-cal-icon" />
                  </button>

                  <button
                    type="button"
                    className="pill-btn tonal giornata-add-btn"
                    onClick={() => handleCreateAndFocus(dayIso)}
                  >
                    <Plus size={12} /> Nuova nota
                  </button>
                </div>

                {/* Scheduled Calendar Appointments for this day */}
                {dayEvents.length > 0 && (
                  <div className="giornata-events-list">
                    {dayEvents.map((ev) => {
                      const linkedNote = eventNoteMap.get(ev.id);
                      const hasContent = Boolean(linkedNote && !isHtmlEmpty(linkedNote.contentHtml));
                      const isEditingEmpty = Boolean(
                        linkedNote && editingEventNoteId === linkedNote.id
                      );
                      const showEventEditor = Boolean(linkedNote && (hasContent || isEditingEmpty));
                      const isFocused = Boolean(
                        showEventEditor &&
                          linkedNote &&
                          linkedNote.id === currentHighlightedNoteId
                      );
                      const displayEventTitle =
                        ev.id in eventTitleOverrides
                          ? eventTitleOverrides[ev.id]
                          : ev.title || linkedNote?.title?.trim() || '';
                      const effectiveStart = ev.startTime || linkedNote?.linkedEvent?.startTime || '';
                      const effectiveEnd = ev.endTime ?? linkedNote?.linkedEvent?.endTime ?? '';
                      return (
                        <div
                          key={ev.id}
                          ref={(el) => {
                            if (!linkedNote) return;
                            if (el) noteCardRefs.current.set(linkedNote.id, el);
                            else noteCardRefs.current.delete(linkedNote.id);
                          }}
                          tabIndex={-1}
                          draggable={Boolean(linkedNote && hasContent)}
                          onDragStart={
                            linkedNote && hasContent
                              ? (e) => {
                                  if ((e.target as HTMLElement | null)?.closest('.note-image-node, .ProseMirror')) {
                                    return;
                                  }
                                  e.dataTransfer.effectAllowed = 'copyMove';
                                  e.dataTransfer.setData(NOTE_DRAG_MIME, linkedNote.id);
                                  e.dataTransfer.setData('text/plain', linkedNote.id);
                                }
                              : undefined
                          }
                          className={`giornata-event-card ${isFocused ? 'focused' : ''} ${
                            linkedNote && searchJumpTarget?.noteId === linkedNote.id
                              ? 'search-jump-card'
                              : ''
                          }`}
                          onBlur={(e) => {
                            if (isPickingImageRef.current) return;
                            if (!linkedNote) return;
                            if (fullscreenNoteId === linkedNote.id) return;
                            const nextTarget = e.relatedTarget as Node | null;
                            if (nextTarget && e.currentTarget.contains(nextTarget)) return;
                            if (nextTarget && toolbarRef.current?.contains(nextTarget)) return;
                            if (
                              nextTarget instanceof Element &&
                              nextTarget.closest('[data-toolbar-popover="true"]')
                            ) {
                              return;
                            }
                            if (nextTarget && cursorBannerRef.current?.contains(nextTarget)) return;
                            setFocusedNoteId((cur) => (cur === linkedNote.id ? null : cur));
                            if (focusedNoteId === linkedNote.id) {
                              setActiveEditor(null);
                            }
                            if (isHtmlEmpty(linkedNote.contentHtml)) {
                              setEditingEventNoteId((cur) => (cur === linkedNote.id ? null : cur));
                              setAutoFocusNoteId((cur) => (cur === linkedNote.id ? null : cur));
                            }
                          }}
                          onClick={() => {
                            onSelectDate(dayIso);
                            if (linkedNote && showEventEditor) {
                              setFocusedNoteId(linkedNote.id);
                              onSelectNote(linkedNote.id);
                            }
                          }}
                        >
                          <div className="giornata-event-head">
                            <div className="giornata-event-head-left">
                              {isFocused && (
                                <span
                                  className="giornata-focus-pill"
                                  title="Il cursore è su questo appuntamento"
                                >
                                  <span className="giornata-cursor-pulse" /> Attivo
                                </span>
                              )}
                              <EditableTimeChip
                                startTime={effectiveStart}
                                endTime={effectiveEnd}
                                readOnly
                              />
                              {(() => {
                                const badge = resolveCalendarBadge(ev, availableGoogleCalendars);
                                return (
                                  <span
                                    className={`provider-badge ${ev.provider}`}
                                    style={badge.style}
                                  >
                                    {badge.isOfficialTeams ? (
                                      <Video size={10} />
                                    ) : badge.dotColor ? (
                                      <span
                                        className="provider-badge-dot"
                                        style={{ background: badge.dotColor }}
                                      />
                                    ) : (
                                      <Video size={10} />
                                    )}
                                    {badge.label}
                                  </span>
                                );
                              })()}
                              <EventPeopleBadge
                                organizer={ev.organizer || linkedNote?.linkedEvent?.organizer}
                                attendees={
                                  ev.attendees?.length
                                    ? ev.attendees
                                    : linkedNote?.linkedEvent?.attendees
                                }
                                optionalAttendees={
                                  ev.optionalAttendees?.length
                                    ? ev.optionalAttendees
                                    : linkedNote?.linkedEvent?.optionalAttendees
                                }
                              />
                              <input
                                type="text"
                                className="giornata-event-title-input"
                                value={displayEventTitle}
                                placeholder={ev.title}
                                title="Clicca per rinominare questa riunione solo in Giorno (non modifica Google Calendar / Teams)"
                                onClick={(e) => e.stopPropagation()}
                                onFocus={() => {
                                  onSelectDate(dayIso);
                                  if (linkedNote && showEventEditor) {
                                    setFocusedNoteId(linkedNote.id);
                                    onSelectNote(linkedNote.id);
                                  }
                                }}
                                onChange={(e) =>
                                  handleEventTitleChange(ev, e.target.value, linkedNote)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                                    e.preventDefault();
                                    if (linkedNote && showEventEditor) {
                                      const bodyEl = noteCardRefs.current
                                        .get(linkedNote.id)
                                        ?.querySelector('.ProseMirror') as HTMLElement | null;
                                      bodyEl?.focus();
                                    } else if (linkedNote) {
                                      setEditingEventNoteId(linkedNote.id);
                                      setAutoFocusNoteId(linkedNote.id);
                                    } else {
                                      handleCreateAndFocus(dayIso, ev);
                                    }
                                  }
                                }}
                                onBlur={(e) =>
                                  handleEventTitleBlur(ev, e.target.value, linkedNote)
                                }
                              />
                              {linkedNote && showEventEditor && (
                                <SyncedCopiesBadge
                                  note={linkedNote}
                                  allNotes={allNotes}
                                  sections={sections}
                                  compact
                                  onJumpToNote={onJumpToNote}
                                  onUnlinkCopy={onUnlinkSyncedCopy}
                                />
                              )}
                            </div>

                            {linkedNote && showEventEditor && (
                              <NoteQuickActions
                                note={linkedNote}
                                section={section}
                                sections={sections}
                                allNotes={allNotes}
                                onOpenFullscreen={(n) => {
                                  setFullscreenNoteId(n.id);
                                  setEditingEventNoteId(n.id);
                                  setFocusedNoteId(n.id);
                                  onSelectNote(n.id);
                                }}
                                onMoveNoteToSection={onMoveNoteToSection}
                                onMoveNoteIntoNote={onMoveNoteIntoNote}
                                onMoveNoteIntoNewNoteInSection={onMoveNoteIntoNewNoteInSection}
                                onCopyNoteToSection={onCopyNoteToSection}
                                onCopyNoteIntoNote={onCopyNoteIntoNote}
                                onCopyNoteIntoNewNoteInSection={onCopyNoteIntoNewNoteInSection}
                                onOpenLinkSync={onOpenLinkSync}
                                onPatchNote={onPatchNote}
                                onRequestDeleteNote={onRequestDeleteNote}
                              />
                            )}
                          </div>

                          {showEventEditor && linkedNote ? (
                            <FeedNoteBody
                              key={linkedNote.id}
                              note={linkedNote}
                              defaultNoteFontSize={defaultNoteFontSize}
                              defaultNoteFontFamily={defaultNoteFontFamily}
                              defaultNoteLineHeight={defaultNoteLineHeight}
                              autoFocus={autoFocusNoteId === linkedNote.id}
                              searchHighlightQuery={
                                searchJumpTarget?.noteId === linkedNote.id
                                  ? searchJumpTarget.query
                                  : ''
                              }
                              searchHighlightToken={searchJumpTarget?.token || 0}
                              onPatchNote={onPatchNote}
                              onEditorFocus={handleEditorFocus}
                              onSelectionStateChange={syncSelectionState}
                            />
                          ) : (
                            <button
                              type="button"
                              className="giornata-event-prompt"
                              onClick={(e) => {
                                e.stopPropagation();
                                // Synchronously focus hidden bridge within user gesture so iOS raises the keyboard immediately
                                mobileKbdBridgeRef.current?.focus({ preventScroll: true });
                                const effectiveEvent: CalendarEvent = {
                                  ...ev,
                                  title: displayEventTitle.trim() || ev.title,
                                  startTime: effectiveStart,
                                  endTime: effectiveEnd,
                                };
                                if (linkedNote) {
                                  onSelectDate(dayIso);
                                  onSelectNote(linkedNote.id);
                                  setFocusedNoteId(linkedNote.id);
                                  setEditingEventNoteId(linkedNote.id);
                                  setAutoFocusNoteId(linkedNote.id);
                                } else {
                                  handleCreateAndFocus(dayIso, effectiveEvent);
                                }
                              }}
                            >
                              <Plus size={12} /> Aggiungi commenti
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Free Notes for this day */}
                {freeNotes.length > 0 && (
                  <div className="giornata-notes-list">
                    {freeNotes.map((note) => {
                      const isFocused = note.id === currentHighlightedNoteId;
                      return (
                        <div
                          key={note.id}
                          ref={(el) => {
                            if (el) noteCardRefs.current.set(note.id, el);
                            else noteCardRefs.current.delete(note.id);
                          }}
                          draggable
                          onDragStart={(e) => {
                            if ((e.target as HTMLElement | null)?.closest('.note-image-node, .ProseMirror')) {
                              return;
                            }
                            e.dataTransfer.effectAllowed = 'copyMove';
                            e.dataTransfer.setData(NOTE_DRAG_MIME, note.id);
                            e.dataTransfer.setData('text/plain', note.id);
                          }}
                          className={`giornata-note-card ${isFocused ? 'focused' : ''} ${
                            searchJumpTarget?.noteId === note.id ? 'search-jump-card' : ''
                          }`}
                          tabIndex={-1}
                          onBlur={(e) => {
                            if (isPickingImageRef.current) return;
                            if (fullscreenNoteId === note.id) return;
                            const nextTarget = e.relatedTarget as Node | null;
                            if (nextTarget && e.currentTarget.contains(nextTarget)) return;
                            if (nextTarget && toolbarRef.current?.contains(nextTarget)) return;
                            if (
                              nextTarget instanceof Element &&
                              nextTarget.closest('[data-toolbar-popover="true"]')
                            ) {
                              return;
                            }
                            if (nextTarget && cursorBannerRef.current?.contains(nextTarget)) return;
                            setFocusedNoteId((cur) => (cur === note.id ? null : cur));
                            setAutoFocusNoteId((cur) => (cur === note.id ? null : cur));
                            if (focusedNoteId === note.id) {
                              setActiveEditor(null);
                            }
                            if (
                              !note.linkedEvent &&
                              !note.syncGroupId &&
                              !note.title.trim() &&
                              isHtmlEmpty(note.contentHtml)
                            ) {
                              onDiscardEmptyNote(note.id);
                            }
                          }}
                          onClick={() => {
                            onSelectDate(dayIso);
                            setFocusedNoteId(note.id);
                            onSelectNote(note.id);
                          }}
                        >
                          <div className="giornata-note-head">
                            {isFocused && (
                              <span
                                className="giornata-focus-pill"
                                title="Il cursore è su questa nota"
                              >
                                <span className="giornata-cursor-pulse" /> Attiva
                              </span>
                            )}
                            <SyncedCopiesBadge
                              note={note}
                              allNotes={allNotes}
                              sections={sections}
                              compact
                              onJumpToNote={onJumpToNote}
                              onUnlinkCopy={onUnlinkSyncedCopy}
                            />
                            <input
                              ref={(el) => {
                                if (el) titleInputRefs.current.set(note.id, el);
                                else titleInputRefs.current.delete(note.id);
                              }}
                              className="giornata-note-title-input"
                              value={note.title}
                              placeholder="Titolo della nota..."
                              onFocus={() => {
                                onSelectDate(dayIso);
                                setFocusedNoteId(note.id);
                                onSelectNote(note.id);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                                  e.preventDefault();
                                  const bodyEl = noteCardRefs.current
                                    .get(note.id)
                                    ?.querySelector('.ProseMirror') as HTMLElement | null;
                                  bodyEl?.focus();
                                }
                              }}
                              onChange={(e) => onPatchNote(note.id, { title: e.target.value })}
                            />
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <span className="giornata-saved-time">
                                {format(parseISO(note.updatedAt), 'HH:mm')}
                              </span>
                              <NoteQuickActions
                                note={note}
                                section={section}
                                sections={sections}
                                allNotes={allNotes}
                                onOpenFullscreen={(n) => {
                                  setFullscreenNoteId(n.id);
                                  setFocusedNoteId(n.id);
                                  onSelectNote(n.id);
                                }}
                                onMoveNoteToSection={onMoveNoteToSection}
                                onMoveNoteIntoNote={onMoveNoteIntoNote}
                                onMoveNoteIntoNewNoteInSection={onMoveNoteIntoNewNoteInSection}
                                onCopyNoteToSection={onCopyNoteToSection}
                                onCopyNoteIntoNote={onCopyNoteIntoNote}
                                onCopyNoteIntoNewNoteInSection={onCopyNoteIntoNewNoteInSection}
                                onOpenLinkSync={onOpenLinkSync}
                                onPatchNote={onPatchNote}
                                onRequestDeleteNote={onRequestDeleteNote}
                              />
                            </div>
                          </div>

                          <FeedNoteBody
                            key={note.id}
                            note={note}
                            defaultNoteFontSize={defaultNoteFontSize}
                            defaultNoteFontFamily={defaultNoteFontFamily}
                            defaultNoteLineHeight={defaultNoteLineHeight}
                            searchHighlightQuery={
                              searchJumpTarget?.noteId === note.id ? searchJumpTarget.query : ''
                            }
                            searchHighlightToken={searchJumpTarget?.token || 0}
                            onPatchNote={onPatchNote}
                            onEditorFocus={handleEditorFocus}
                            onSelectionStateChange={syncSelectionState}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}

          <div className="giornata-range-loader">
            <button
              type="button"
              className="pill-btn"
              onClick={() =>
                setRangeEndIso((prev) => format(addDays(parseISO(prev), 7), 'yyyy-MM-dd'))
              }
            >
              <ChevronDown size={13} /> Carica 7 giorni successivi
            </button>
          </div>
        </div>
      </div>

      {/* Fullscreen Note Overlay */}
      {fullscreenNoteId && (() => {
        const fsNote = notesInSection.find((n) => n.id === fullscreenNoteId && !n.deleted);
        if (!fsNote) return null;
        const originalFsEvent = fsNote.linkedEvent
          ? allEvents.find((e) => e.id === fsNote.linkedEvent?.id) || fsNote.linkedEvent
          : null;
        const fsEventTitle = fsNote.linkedEvent
          ? fsNote.linkedEvent.id in eventTitleOverrides
            ? eventTitleOverrides[fsNote.linkedEvent.id]
            : originalFsEvent?.title || fsNote.title.trim() || fsNote.linkedEvent.title
          : '';
        const fsStartTime = originalFsEvent?.startTime || fsNote.linkedEvent?.startTime || '';
        const fsEndTime = originalFsEvent?.endTime ?? fsNote.linkedEvent?.endTime ?? '';
        return (
          <div
            className="giornata-fullscreen-overlay"
            onClick={closeFullscreen}
            role="dialog"
            aria-modal="true"
            aria-label="Nota a tutto schermo"
          >
            <div className="giornata-fullscreen-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="giornata-fullscreen-top">
                <div className="editor-breadcrumb">
                  <CalendarDays size={13} />
                  <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>Giornata</span>
                  <span>›</span>
                  <span style={{ textTransform: 'capitalize' }}>
                    <span className="date-full">
                      {format(parseISO(fsNote.dateIso), 'EEEE d MMMM yyyy', { locale: it })}
                    </span>
                    <span className="date-short">
                      {format(parseISO(fsNote.dateIso), 'EEE d MMM yyyy', { locale: it })}
                    </span>
                  </span>
                  <SyncedCopiesBadge
                    note={fsNote}
                    allNotes={allNotes}
                    sections={sections}
                    compact
                    onJumpToNote={(target, syncId) => {
                      closeFullscreen();
                      onJumpToNote(target, syncId);
                    }}
                    onUnlinkCopy={onUnlinkSyncedCopy}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <NoteQuickActions
                    note={fsNote}
                    section={section}
                    sections={sections}
                    allNotes={allNotes}
                    onMoveNoteToSection={(id, targetSec) => {
                      closeFullscreen();
                      onMoveNoteToSection(id, targetSec);
                    }}
                    onMoveNoteIntoNote={(srcId, targetId) => {
                      closeFullscreen();
                      onMoveNoteIntoNote(srcId, targetId);
                    }}
                    onMoveNoteIntoNewNoteInSection={(srcId, targetSec) => {
                      closeFullscreen();
                      onMoveNoteIntoNewNoteInSection(srcId, targetSec);
                    }}
                    onCopyNoteToSection={onCopyNoteToSection}
                    onCopyNoteIntoNote={(srcId, targetId) => {
                      closeFullscreen();
                      onCopyNoteIntoNote(srcId, targetId);
                    }}
                    onCopyNoteIntoNewNoteInSection={(srcId, targetSec) => {
                      closeFullscreen();
                      onCopyNoteIntoNewNoteInSection(srcId, targetSec);
                    }}
                    onOpenLinkSync={
                      onOpenLinkSync
                        ? (n) => {
                            closeFullscreen();
                            onOpenLinkSync(n);
                          }
                        : undefined
                    }
                    onPatchNote={onPatchNote}
                    onRequestDeleteNote={(n) => {
                      closeFullscreen();
                      onRequestDeleteNote(n);
                    }}
                  />
                  <button
                    type="button"
                    className="pill-btn tonal"
                    style={{ height: 26, fontSize: 11.5, padding: '0 10px' }}
                    onClick={closeFullscreen}
                    title="Esci da tutto schermo (Esc)"
                  >
                    <Minimize2 size={12} /> Chiudi tutto schermo
                  </button>
                </div>
              </div>

              <div className="giornata-fullscreen-header">
                {fsNote.linkedEvent && originalFsEvent ? (
                  <div className="giornata-event-head-left" style={{ marginBottom: 4 }}>
                    <EditableTimeChip
                      startTime={fsStartTime}
                      endTime={fsEndTime}
                      readOnly
                    />
                    {(() => {
                      const badge = resolveCalendarBadge(
                        originalFsEvent || fsNote.linkedEvent,
                        availableGoogleCalendars
                      );
                      return (
                        <span
                          className={`provider-badge ${fsNote.linkedEvent.provider}`}
                          style={badge.style}
                        >
                          {badge.isOfficialTeams ? (
                            <Video size={11} />
                          ) : badge.dotColor ? (
                            <span
                              className="provider-badge-dot"
                              style={{ background: badge.dotColor }}
                            />
                          ) : (
                            <Video size={11} />
                          )}
                          {badge.label}
                        </span>
                      );
                    })()}
                    <EventPeopleBadge
                      organizer={originalFsEvent?.organizer || fsNote.linkedEvent.organizer}
                      attendees={
                        originalFsEvent?.attendees?.length
                          ? originalFsEvent.attendees
                          : fsNote.linkedEvent.attendees
                      }
                      optionalAttendees={
                        originalFsEvent?.optionalAttendees?.length
                          ? originalFsEvent.optionalAttendees
                          : fsNote.linkedEvent.optionalAttendees
                      }
                    />
                    <input
                      type="text"
                      className="editor-title-input"
                      style={{ flex: 1, minWidth: 180, fontSize: 21 }}
                      value={fsEventTitle}
                      placeholder={originalFsEvent.title}
                      title="Modifica il titolo solo in Giorno (non modifica Google Calendar / Teams)"
                      onChange={(e) =>
                        handleEventTitleChange(originalFsEvent, e.target.value, fsNote)
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                          e.preventDefault();
                          activeEditor?.commands.focus('start');
                        }
                      }}
                      onBlur={(e) =>
                        handleEventTitleBlur(originalFsEvent, e.target.value, fsNote)
                      }
                    />
                  </div>
                ) : (
                  <input
                    className="editor-title-input"
                    value={fsNote.title}
                    placeholder="Titolo della nota..."
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                        e.preventDefault();
                        activeEditor?.commands.focus('start');
                      }
                    }}
                    onChange={(e) => onPatchNote(fsNote.id, { title: e.target.value })}
                  />
                )}

                {/* Formatting toolbar inside fullscreen */}
                <div className="m3-toolbar" style={{ marginTop: 6 }}>
                  <div ref={fsFontFamilyAnchorRef} className="m3-dropdown-anchor">
                    <button
                      type="button"
                      className={`m3-dropdown-trigger ${fsOpenMenu === 'fontFamily' ? 'open' : ''} ${
                        selectionFontFamily !== defaultNoteFontFamily ? 'tonal' : ''
                      }`}
                      aria-label="Carattere testo selezionato"
                      title="Carattere (font) del testo selezionato"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() =>
                        setFsOpenMenu((m) => (m === 'fontFamily' ? null : 'fontFamily'))
                      }
                    >
                      <span style={{ maxWidth: 88, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {(
                          FONT_FAMILY_OPTIONS.find((o) => o.value === selectionFontFamily) ||
                          FONT_FAMILY_OPTIONS[0]
                        ).label}
                      </span>
                      <ChevronDown
                        size={12}
                        className={`m3-dropdown-chevron ${
                          fsOpenMenu === 'fontFamily' ? 'open' : ''
                        }`}
                      />
                    </button>

                    <ToolbarPopover
                      open={fsOpenMenu === 'fontFamily'}
                      anchorRef={fsFontFamilyAnchorRef}
                      onClose={() => setFsOpenMenu((m) => (m === 'fontFamily' ? null : m))}
                      className="m3-dropdown-menu"
                      style={{ minWidth: 175 }}
                    >
                      <div className="m3-dropdown-header">Carattere</div>
                      <div className="m3-dropdown-list">
                        {FONT_FAMILY_OPTIONS.map((opt) => {
                          const isSelected = selectionFontFamily === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              className={`m3-dropdown-item ${isSelected ? 'active' : ''}`}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                applySelectionFontFamily(opt.value);
                                setFsOpenMenu(null);
                              }}
                            >
                              <span className="m3-dropdown-item-main">
                                <span style={{ fontFamily: opt.cssFamily }}>{opt.label}</span>
                                {opt.value === defaultNoteFontFamily && (
                                  <span className="m3-dropdown-badge">Default</span>
                                )}
                              </span>
                              {isSelected && <Check size={12} />}
                            </button>
                          );
                        })}
                      </div>
                    </ToolbarPopover>
                  </div>

                  <span className="tb-divider" />

                  <button
                    type="button"
                    className="tb-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applySelectionFontSize(selectionFontSize - 2)}
                    title="Riduci dimensione testo"
                  >
                    <Minus size={12} />
                  </button>

                  <div ref={fsFontSizeAnchorRef} className="m3-dropdown-anchor">
                    <button
                      type="button"
                      className={`m3-dropdown-trigger ${fsOpenMenu === 'fontSize' ? 'open' : ''}`}
                      aria-label="Dimensione testo selezionato"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setFsOpenMenu((m) => (m === 'fontSize' ? null : 'fontSize'))}
                    >
                      <span>{selectionFontSize}</span>
                      <ChevronDown
                        size={12}
                        className={`m3-dropdown-chevron ${fsOpenMenu === 'fontSize' ? 'open' : ''}`}
                      />
                    </button>

                    <ToolbarPopover
                      open={fsOpenMenu === 'fontSize'}
                      anchorRef={fsFontSizeAnchorRef}
                      onClose={() => setFsOpenMenu((m) => (m === 'fontSize' ? null : m))}
                      className="m3-dropdown-menu font-size-menu"
                    >
                      <div className="m3-dropdown-header">Dimensione testo</div>
                      <div className="m3-dropdown-scroll" style={{ maxHeight: 220 }}>
                        {FONT_SIZES.map((sz) => {
                          const isSelected = selectionFontSize === sz;
                          return (
                            <button
                              key={sz}
                              type="button"
                              className={`m3-dropdown-item ${isSelected ? 'active' : ''}`}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                applySelectionFontSize(sz);
                                setFsOpenMenu(null);
                              }}
                            >
                              <span className="m3-dropdown-item-main">
                                <span style={{ fontWeight: 700 }}>{sz} px</span>
                                {sz === defaultNoteFontSize && (
                                  <span className="m3-dropdown-badge">Default</span>
                                )}
                              </span>
                              {isSelected && <Check size={12} />}
                            </button>
                          );
                        })}
                      </div>
                    </ToolbarPopover>
                  </div>

                  <button
                    type="button"
                    className="tb-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applySelectionFontSize(selectionFontSize + 2)}
                    title="Aumenta dimensione testo"
                  >
                    <Plus size={12} />
                  </button>

                  <div ref={fsLineHeightAnchorRef} className="m3-dropdown-anchor">
                    <button
                      type="button"
                      className={`m3-dropdown-trigger ${fsOpenMenu === 'lineHeight' ? 'open' : ''}`}
                      aria-label="Interlinea testo selezionato"
                      title="Interlinea"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() =>
                        setFsOpenMenu((m) => (m === 'lineHeight' ? null : 'lineHeight'))
                      }
                    >
                      <ArrowUpDown size={11} />
                      <span>
                        {(
                          LINE_HEIGHT_OPTIONS.find((o) => o.value === selectionLineHeight) ||
                          LINE_HEIGHT_OPTIONS[0]
                        ).label}
                      </span>
                      <ChevronDown
                        size={11}
                        className={`m3-dropdown-chevron ${
                          fsOpenMenu === 'lineHeight' ? 'open' : ''
                        }`}
                      />
                    </button>

                    <ToolbarPopover
                      open={fsOpenMenu === 'lineHeight'}
                      anchorRef={fsLineHeightAnchorRef}
                      onClose={() => setFsOpenMenu((m) => (m === 'lineHeight' ? null : m))}
                      className="m3-dropdown-menu line-height-menu"
                    >
                      <div className="m3-dropdown-header">Interlinea</div>
                      {LINE_HEIGHT_OPTIONS.map((opt) => {
                        const isSelected = selectionLineHeight === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            className={`m3-dropdown-item ${isSelected ? 'active' : ''}`}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              applySelectionLineHeight(opt.value);
                              setFsOpenMenu(null);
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
                    </ToolbarPopover>
                  </div>

                  <span className="tb-divider" />
                  <button
                    type="button"
                    className={`tb-btn ${editorReady && activeEditor?.isActive('bold') ? 'active' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => toggleActiveMark('bold')}
                    title="Grassetto"
                  >
                    <Bold size={14} />
                  </button>
                  <button
                    type="button"
                    className={`tb-btn ${editorReady && activeEditor?.isActive('italic') ? 'active' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => toggleActiveMark('italic')}
                    title="Corsivo"
                  >
                    <Italic size={14} />
                  </button>
                  <button
                    type="button"
                    className={`tb-btn ${editorReady && activeEditor?.isActive('underline') ? 'active' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => toggleActiveMark('underline')}
                    title="Sottolineato"
                  >
                    <UnderlineIcon size={14} />
                  </button>
                  <button
                    type="button"
                    className={`tb-btn ${editorReady && activeEditor?.isActive('strike') ? 'active' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => toggleActiveMark('strike')}
                    title="Barrato"
                  >
                    <Strikethrough size={14} />
                  </button>
                  <TextColorButtons
                    editor={activeEditor}
                    iconSize={14}
                    onApplied={() => setToolbarTick((t) => t + 1)}
                  />
                  <TextAlignButton
                    editor={activeEditor}
                    iconSize={14}
                    onApplied={() => setToolbarTick((t) => t + 1)}
                  />
                  <span className="tb-divider" />
                  <button
                    type="button"
                    className={`tb-btn ${editorReady && activeEditor?.isActive('taskList') ? 'active' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => activeEditor?.chain().focus().toggleTaskList().run()}
                    title="Checkbox"
                  >
                    <CheckSquare size={14} />
                  </button>
                  <BulletListButton
                    editor={activeEditor}
                    iconSize={14}
                    onApplied={() => setToolbarTick((t) => t + 1)}
                  />
                  <SymbolPickerButton editor={activeEditor} />
                  <span className="tb-divider" />
                  <button
                    type="button"
                    className="tb-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={openImagePicker}
                    title="Inserisci immagine (oppure incolla con Ctrl+V o trascina)"
                  >
                    <ImagePlus size={14} />
                  </button>
                  <TableMenuButton editor={activeEditor} />
                  <button
                    type="button"
                    className={`tb-btn ${
                      editorReady &&
                      activeEditor?.isActive('resizableTextBox') &&
                      !activeEditor?.isActive('resizableTextBox', { isCode: true })
                        ? 'active'
                        : ''
                    }`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insertTextBoxIntoEditor(activeEditor)}
                    title="Inserisci box di testo posizionabile"
                  >
                    <SquarePen size={14} />
                  </button>
                  <button
                    type="button"
                    className={`tb-btn ${
                      editorReady && activeEditor?.isActive('resizableTextBox', { isCode: true })
                        ? 'active'
                        : ''
                    }`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insertCodeBoxIntoEditor(activeEditor)}
                    title="Inserisci sezione di codice (Inconsolata)"
                  >
                    <Code2 size={14} />
                  </button>
                </div>
              </div>

              <div className="giornata-fullscreen-body">
                <FeedNoteBody
                  key={`fs_${fsNote.id}`}
                  note={fsNote}
                  defaultNoteFontSize={defaultNoteFontSize}
                  defaultNoteFontFamily={defaultNoteFontFamily}
                  defaultNoteLineHeight={defaultNoteLineHeight}
                  autoFocus
                  onPatchNote={onPatchNote}
                  onEditorFocus={handleEditorFocus}
                  onSelectionStateChange={syncSelectionState}
                />
              </div>
            </div>
          </div>
        );
      })()}
    </main>
  );
};
