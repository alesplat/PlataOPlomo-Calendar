import React, { useEffect, useRef, useState } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { DOMSerializer } from '@tiptap/pm/model';
import { format, isValid, parseISO } from 'date-fns';
import { it } from 'date-fns/locale';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FolderInput,
  Link2,
  Maximize2,
  Minimize2,
  Plus,
  Trash2,
  Unlink,
} from 'lucide-react';
import { SECTION_PALETTES } from '../theme';
import {
  exportSingleNoteMarkdown,
  exportSingleNoteTxt,
  exportSingleNoteWord,
} from '../utils/exportNotes';
import { useDateBlockContext } from '../utils/dateBlockContext';
import { EditableTimeChip } from '../components/EditableTimeChip';
import type { Note } from '../types';

export interface DeleteDateBlockEventDetail {
  dateIso: string;
  dateHeading: string;
  title: string;
  syncGroupId: string | null;
  startTime?: string | null;
  endTime?: string | null;
  blockIndex: number;
  contentHtml: string;
  onConfirmRemove: () => void;
}

export interface DateBlockActionEventDetail {
  action: 'move-to-section' | 'move-into-note' | 'copy-to-section' | 'copy-into-note';
  targetSectionId?: string;
  targetNoteId?: string;
  dateIso: string;
  title: string;
  contentHtml: string;
  syncGroupId: string | null;
  startTime?: string | null;
  endTime?: string | null;
  onAttachSyncGroup: (groupId: string) => void;
  onRemoveBlock: () => void;
}

function todayIsoString(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

function formatDateHeadingIt(iso: string): string {
  try {
    const parsed = parseISO(iso);
    if (!isValid(parsed)) return iso;
    return format(parsed, 'EEEE d MMMM yyyy', { locale: it });
  } catch {
    return iso;
  }
}

const DateSectionNodeView: React.FC<NodeViewProps> = ({
  node,
  editor,
  getPos,
  updateAttributes,
  deleteNode,
}) => {
  const { sections, notes: allNotes, activeSectionId, activeNoteId } = useDateBlockContext();

  const dateIso =
    typeof node.attrs.dateIso === 'string' && node.attrs.dateIso
      ? node.attrs.dateIso
      : todayIsoString();
  const title = typeof node.attrs.title === 'string' ? node.attrs.title : '';
  const syncGroupId =
    typeof node.attrs.syncGroupId === 'string' && node.attrs.syncGroupId
      ? node.attrs.syncGroupId
      : null;
  const startTime =
    typeof node.attrs.startTime === 'string' && node.attrs.startTime
      ? node.attrs.startTime
      : null;
  const endTime =
    typeof node.attrs.endTime === 'string' && node.attrs.endTime
      ? node.attrs.endTime
      : null;

  const isToday = dateIso === todayIsoString();
  const dateHeading = formatDateHeadingIt(dateIso);
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const actionsWrapRef = useRef<HTMLDivElement | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [menu, setMenu] = useState<'move' | 'copy' | 'export' | null>(null);
  const [moveSectionId, setMoveSectionId] = useState<string | null>(null);
  const [copySectionId, setCopySectionId] = useState<string | null>(null);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isFullscreen]);

  useEffect(() => {
    if (!menu) {
      setMoveSectionId(null);
      setCopySectionId(null);
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      if (actionsWrapRef.current && !actionsWrapRef.current.contains(e.target as globalThis.Node)) {
        setMenu(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menu]);

  const serializeInnerHtml = (): string => {
    try {
      const serializer = DOMSerializer.fromSchema(editor.schema);
      const frag = serializer.serializeFragment(node.content);
      const wrap = document.createElement('div');
      wrap.appendChild(frag);
      return wrap.innerHTML;
    } catch {
      return '';
    }
  };

  const openDatePicker = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const input = dateInputRef.current;
    if (!input) return;
    if (typeof input.showPicker === 'function') {
      try {
        input.showPicker();
        return;
      } catch {
        // fallback below
      }
    }
    input.focus();
    input.click();
  };

  const handleRequestDelete = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsFullscreen(false);

    let blockIndex = -1;
    try {
      if (typeof getPos === 'function') {
        const pos = getPos();
        if (typeof pos === 'number') {
          blockIndex = editor.state.doc.resolve(pos).index(0);
        }
      }
    } catch {
      blockIndex = -1;
    }

    const detail: DeleteDateBlockEventDetail = {
      dateIso,
      dateHeading,
      title,
      syncGroupId,
      startTime,
      endTime,
      blockIndex,
      contentHtml: serializeInnerHtml(),
      onConfirmRemove: () => deleteNode(),
    };
    window.dispatchEvent(
      new CustomEvent<DeleteDateBlockEventDetail>('giorno:delete-date-block', { detail })
    );
  };

  const dispatchAction = (
    action: DateBlockActionEventDetail['action'],
    targets: { targetSectionId?: string; targetNoteId?: string }
  ) => {
    setMenu(null);
    setMoveSectionId(null);
    setCopySectionId(null);
    if (action === 'move-to-section' || action === 'move-into-note') setIsFullscreen(false);
    const detail: DateBlockActionEventDetail = {
      action,
      ...targets,
      dateIso,
      title,
      contentHtml: serializeInnerHtml(),
      syncGroupId,
      startTime,
      endTime,
      onAttachSyncGroup: (groupId: string) => updateAttributes({ syncGroupId: groupId }),
      onRemoveBlock: () => deleteNode(),
    };
    window.dispatchEvent(
      new CustomEvent<DateBlockActionEventDetail>('giorno:date-block-action', { detail })
    );
  };

  const handleExport = (fmt: 'txt' | 'md' | 'word', e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu(null);
    const currentSec = sections.find((s) => s.id === activeSectionId) || sections[0];
    const now = new Date().toISOString();
    const pseudoNote: Note = {
      id: 'date-block-export',
      sectionId: currentSec?.id || activeSectionId,
      dateIso,
      title: title.trim() || `Blocco data · ${dateHeading}`,
      contentHtml: serializeInnerHtml(),
      linkedEvent: startTime
        ? {
            id: 'date-block-event',
            provider: 'google',
            title: title.trim() || 'Appuntamento',
            dateIso,
            startTime,
            endTime: endTime || '',
            attendees: [],
          }
        : null,
      createdAt: now,
      updatedAt: now,
    };
    if (fmt === 'word') exportSingleNoteWord(pseudoNote, currentSec);
    else if (fmt === 'md') exportSingleNoteMarkdown(pseudoNote, currentSec);
    else exportSingleNoteTxt(pseudoNote, currentSec);
  };

  const handleUnlinkBlock = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const prevGroup = syncGroupId;
    updateAttributes({ syncGroupId: null });
    if (prevGroup) {
      window.dispatchEvent(
        new CustomEvent('giorno:date-block-unlinked', { detail: { syncGroupId: prevGroup } })
      );
    }
  };

  const handleJumpToSyncedSource = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!syncGroupId) return;
    setIsFullscreen(false);
    window.dispatchEvent(
      new CustomEvent('giorno:jump-sync-group', { detail: { syncGroupId } })
    );
  };

  const selectedMoveSection = moveSectionId
    ? sections.find((s) => s.id === moveSectionId) || null
    : null;
  const notesInSelectedMoveSection = selectedMoveSection
    ? allNotes.filter(
        (n) => !n.deleted && n.sectionId === selectedMoveSection.id && n.id !== activeNoteId
      )
    : [];
  const selectedCopySection = copySectionId
    ? sections.find((s) => s.id === copySectionId) || null
    : null;
  const notesInSelectedCopySection = selectedCopySection
    ? allNotes.filter(
        (n) => !n.deleted && n.sectionId === selectedCopySection.id && n.id !== activeNoteId
      )
    : [];

  return (
    <NodeViewWrapper
      className={`note-date-block ${isToday ? 'is-today' : ''} ${
        isFullscreen ? 'is-fullscreen' : ''
      }`}
      data-type="date-section"
      data-date={dateIso}
      data-title={title || undefined}
      data-sync-group={syncGroupId || undefined}
      data-start-time={startTime || undefined}
      data-end-time={endTime || undefined}
    >
      {isFullscreen && (
        <div
          className="note-date-fs-backdrop"
          contentEditable={false}
          onClick={() => setIsFullscreen(false)}
        />
      )}

      <div className="note-date-block-inner">
        <div className="note-date-block-header" contentEditable={false}>
          <div className="note-date-block-left">
            <button
              type="button"
              className="note-date-block-trigger"
              onClick={openDatePicker}
              title="Clicca per cambiare la data di questo blocco"
            >
              {isToday && <span className="note-date-today-chip">Oggi</span>}
              <CalendarDays size={13} className="note-date-block-icon" />
              <span className="note-date-block-heading">{dateHeading}</span>
            </button>
            <input
              ref={dateInputRef}
              type="date"
              className="note-date-hidden-input"
              value={dateIso}
              aria-label="Modifica data del blocco"
              onChange={(e) => {
                if (e.target.value) {
                  updateAttributes({ dateIso: e.target.value });
                }
              }}
            />

            {startTime && (
              <EditableTimeChip
                startTime={startTime}
                endTime={endTime || ''}
                onChangeTime={(nextStart, nextEnd) =>
                  updateAttributes({
                    startTime: nextStart || null,
                    endTime: nextEnd || null,
                  })
                }
              />
            )}

            <input
              type="text"
              className="note-date-title-input"
              value={title}
              placeholder="Titolo..."
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  editor.commands.focus();
                }
              }}
              onChange={(e) => updateAttributes({ title: e.target.value })}
            />
          </div>

          <div className="note-date-block-actions" ref={actionsWrapRef}>
            {syncGroupId && (
              <div className="note-date-sync-group">
                <button
                  type="button"
                  className="note-date-sync-pill"
                  title="Sincronizzato — clicca per aprire la nota collegata"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleJumpToSyncedSource}
                >
                  <Link2 size={10} />
                  <span>Sync</span>
                </button>
                <button
                  type="button"
                  className="note-date-unlink-btn"
                  title="Scollega questo box dalla sincronizzazione"
                  aria-label="Scollega questo box dalla sincronizzazione"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleUnlinkBlock}
                >
                  <Unlink size={11} />
                </button>
              </div>
            )}

            {/* Fullscreen toggle */}
            <button
              type="button"
              className={`icon-btn-sm ${isFullscreen ? 'active-tonal' : ''}`}
              title={isFullscreen ? 'Esci da tutto schermo (Esc)' : 'Apri box a tutto schermo'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                setIsFullscreen((v) => !v);
              }}
            >
              {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            </button>

            {/* Move to another section or into another note */}
            <div className="m3-dropdown-anchor">
              <button
                type="button"
                className={`icon-btn-sm ${menu === 'move' ? 'active-tonal' : ''}`}
                title="Sposta in un'altra sezione o dentro una nota"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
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
                        onClick={() =>
                          dispatchAction('move-to-section', {
                            targetSectionId: selectedMoveSection.id,
                          })
                        }
                      >
                        <span className="m3-dropdown-item-main">
                          <Plus size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          <span style={{ fontWeight: 600 }}>
                            Sposta come nota in «{selectedMoveSection.name}»
                          </span>
                        </span>
                      </button>
                      {notesInSelectedMoveSection.length > 0 && (
                        <>
                          <div className="sync-copies-divider" />
                          <div className="m3-dropdown-header">Sposta come box data in:</div>
                          <div className="m3-dropdown-scroll">
                            {notesInSelectedMoveSection.map((target) => (
                              <button
                                key={target.id}
                                type="button"
                                role="menuitem"
                                className="m3-dropdown-item"
                                onClick={() =>
                                  dispatchAction('move-into-note', { targetNoteId: target.id })
                                }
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
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="m3-dropdown-header">Sposta blocco in...</div>
                      <div className="m3-dropdown-scroll">
                        {sections.map((sec) => {
                          const secPal = SECTION_PALETTES[sec.color] || SECTION_PALETTES.slate;
                          const isPinned = sec.isDefault || sec.id === 'giornata';
                          const secNotesCount = allNotes.filter(
                            (n) => !n.deleted && n.sectionId === sec.id && n.id !== activeNoteId
                          ).length;
                          const canDrillIn = !isPinned && secNotesCount > 0;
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
                                  dispatchAction('move-to-section', { targetSectionId: sec.id });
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

            {/* Copy to section or into another note */}
            <div className="m3-dropdown-anchor">
              <button
                type="button"
                className={`icon-btn-sm ${menu === 'copy' ? 'active-tonal' : ''}`}
                title="Copia in un'altra sezione o dentro una nota"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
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
                        onClick={() =>
                          dispatchAction('copy-to-section', {
                            targetSectionId: selectedCopySection.id,
                          })
                        }
                      >
                        <span className="m3-dropdown-item-main">
                          <Plus size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          <span style={{ fontWeight: 600 }}>
                            Nuova nota in «{selectedCopySection.name}»
                          </span>
                        </span>
                      </button>
                      {notesInSelectedCopySection.length > 0 && (
                        <>
                          <div className="sync-copies-divider" />
                          <div className="m3-dropdown-header">Inserisci come box data in:</div>
                          <div className="m3-dropdown-scroll">
                            {notesInSelectedCopySection.map((target) => (
                              <button
                                key={target.id}
                                type="button"
                                role="menuitem"
                                className="m3-dropdown-item"
                                onClick={() =>
                                  dispatchAction('copy-into-note', { targetNoteId: target.id })
                                }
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
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="m3-dropdown-header">Copia blocco in...</div>
                      <div className="m3-dropdown-scroll">
                        {sections.map((sec) => {
                          const secPal = SECTION_PALETTES[sec.color] || SECTION_PALETTES.slate;
                          const isPinned = sec.isDefault || sec.id === 'giornata';
                          const secNotesCount = allNotes.filter(
                            (n) => !n.deleted && n.sectionId === sec.id && n.id !== activeNoteId
                          ).length;
                          const canDrillIn = !isPinned && secNotesCount > 0;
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
                                  dispatchAction('copy-to-section', { targetSectionId: sec.id });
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

            {/* Export (.doc Word, .md, .txt) */}
            <div className="m3-dropdown-anchor">
              <button
                type="button"
                className={`icon-btn-sm ${menu === 'export' ? 'active-tonal' : ''}`}
                title="Esporta blocco (.doc Word, .md, .txt)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  setMenu((m) => (m === 'export' ? null : 'export'));
                }}
              >
                <Download size={12} />
              </button>
              {menu === 'export' && (
                <div className="m3-dropdown-menu section-action-menu right-aligned" role="menu">
                  <div className="m3-dropdown-header">Esporta blocco come...</div>
                  <button
                    type="button"
                    role="menuitem"
                    className="m3-dropdown-item"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => handleExport('word', e)}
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
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => handleExport('md', e)}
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
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => handleExport('txt', e)}
                  >
                    <span className="m3-dropdown-item-main">
                      <span>Testo semplice</span>
                      <span className="m3-dropdown-badge">.txt</span>
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Move to Trash */}
            <button
              type="button"
              className="note-date-block-delete"
              title="Sposta blocco data nel Cestino"
              aria-label="Sposta blocco data nel Cestino"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleRequestDelete}
            >
              <Trash2 size={12} />
            </button>
          </div>
        </div>

        <NodeViewContent className="note-date-block-content" />
      </div>
    </NodeViewWrapper>
  );
};

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    dateSectionBlock: {
      insertDateSection: (
        dateIso?: string,
        title?: string,
        syncGroupId?: string | null
      ) => ReturnType;
    };
  }
}

export const DateSectionBlock = Node.create({
  name: 'dateSectionBlock',

  group: 'block',
  content: 'block+',
  defining: true,
  isolating: true,

  addAttributes() {
    return {
      dateIso: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-date') || todayIsoString(),
        renderHTML: (attributes) => ({
          'data-date': attributes.dateIso || todayIsoString(),
        }),
      },
      title: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-title') || '',
        renderHTML: (attributes) => (attributes.title ? { 'data-title': attributes.title } : {}),
      },
      syncGroupId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-sync-group') || null,
        renderHTML: (attributes) =>
          attributes.syncGroupId ? { 'data-sync-group': attributes.syncGroupId } : {},
      },
      startTime: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-start-time') || null,
        renderHTML: (attributes) =>
          attributes.startTime ? { 'data-start-time': attributes.startTime } : {},
      },
      endTime: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-end-time') || null,
        renderHTML: (attributes) =>
          attributes.endTime ? { 'data-end-time': attributes.endTime } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="date-section"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'date-section',
        class: 'giorno-date-section',
      }),
      0,
    ];
  },

  addCommands() {
    return {
      insertDateSection:
        (dateIso?: string, title = '', syncGroupId: string | null = null) =>
        ({ editor, state }) => {
          const targetIso = dateIso || todayIsoString();
          const { $from } = state.selection;
          let targetInsertPos: number | null = null;
          for (let d = $from.depth; d > 0; d--) {
            if ($from.node(d).type.name === this.name) {
              targetInsertPos = $from.after(d);
              break;
            }
          }

          const content = [
            {
              type: this.name,
              attrs: { dateIso: targetIso, title, syncGroupId },
              content: [{ type: 'paragraph' }],
            },
            { type: 'paragraph' },
          ];

          if (targetInsertPos !== null) {
            return editor
              .chain()
              .focus()
              .insertContentAt(targetInsertPos, content)
              .setTextSelection(targetInsertPos + 2)
              .run();
          }

          const basePos = state.selection.from;
          return editor
            .chain()
            .focus()
            .insertContent(content)
            .setTextSelection(Math.min(basePos + 2, editor.state.doc.content.size))
            .run();
        },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(DateSectionNodeView);
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('dateSectionSpacingParagraphs'),
        // Always ensure an editable paragraph exists:
        // 1) between any two consecutive dateSectionBlocks
        // 2) after a trailing dateSectionBlock at the end of the document
        appendTransaction(_transactions, _oldState, newState) {
          const paragraphType = newState.schema.nodes.paragraph;
          if (!paragraphType) return null;

          const insertPositions: number[] = [];
          const doc = newState.doc;
          let offset = 0;

          for (let i = 0; i < doc.childCount; i++) {
            const child = doc.child(i);
            const nextOffset = offset + child.nodeSize;
            if (child.type.name === 'dateSectionBlock') {
              const nextChild = i + 1 < doc.childCount ? doc.child(i + 1) : null;
              if (!nextChild || nextChild.type.name === 'dateSectionBlock') {
                insertPositions.push(nextOffset);
              }
            }
            offset = nextOffset;
          }

          if (insertPositions.length === 0) return null;

          let tr = newState.tr;
          // Insert from back to front so earlier positions remain exact
          for (let i = insertPositions.length - 1; i >= 0; i--) {
            tr = tr.insert(insertPositions[i], paragraphType.create());
          }
          return tr.setMeta('addToHistory', false);
        },
      }),
    ];
  },
});
