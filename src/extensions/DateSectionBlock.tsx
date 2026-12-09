import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { DOMSerializer } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  isValid,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import { it } from 'date-fns/locale';
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FolderInput,
  GripVertical,
  Link2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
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
import { hasSyncedDateBlock } from '../utils/dateBlockSync';
import { EditableTimeChip } from '../components/EditableTimeChip';
import { AiAssistButton } from '../components/AiAssistButton';
import { htmlToPlainText } from '../services/aiService';
import type { Note, Section } from '../types';

const dateBlockDragPluginKey = new PluginKey<{ dropPos: number | null }>('dateBlockDragReorder');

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
  action:
    | 'move-to-section'
    | 'move-into-note'
    | 'move-into-new-note'
    | 'copy-to-section'
    | 'copy-into-note'
    | 'copy-into-new-note';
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

export interface OpenDateBlockLinkSyncEventDetail {
  parentNoteId: string;
  blockIndex: number;
  dateIso: string;
  title: string;
  contentHtml: string;
  syncGroupId: string | null;
  startTime?: string | null;
  endTime?: string | null;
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

function formatDateHeadingShortIt(iso: string): string {
  try {
    const parsed = parseISO(iso);
    if (!isValid(parsed)) return iso;
    return format(parsed, 'EEE d MMM yyyy', { locale: it });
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
  const rawTitle = typeof node.attrs.title === 'string' ? node.attrs.title : '';
  const syncGroupId =
    typeof node.attrs.syncGroupId === 'string' && node.attrs.syncGroupId
      ? node.attrs.syncGroupId
      : null;
  const fallbackSyncedTitle = useMemo(() => {
    if (rawTitle.trim() || !syncGroupId) return '';
    const sibling = allNotes.find((n) => !n.deleted && n.syncGroupId === syncGroupId);
    return sibling?.title?.trim() || sibling?.linkedEvent?.title?.trim() || '';
  }, [rawTitle, syncGroupId, allNotes]);
  const title = rawTitle || fallbackSyncedTitle;
  const startTime =
    typeof node.attrs.startTime === 'string' && node.attrs.startTime
      ? node.attrs.startTime
      : null;
  const endTime =
    typeof node.attrs.endTime === 'string' && node.attrs.endTime
      ? node.attrs.endTime
      : null;

  const todayIso = todayIsoString();
  const isToday = dateIso === todayIso;
  const dateHeading = formatDateHeadingIt(dateIso);
  const dateHeadingShort = formatDateHeadingShortIt(dateIso);
  const datePopoverRef = useRef<HTMLDivElement | null>(null);
  const actionsWrapRef = useRef<HTMLDivElement | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [menu, setMenu] = useState<'move' | 'copy' | 'export' | 'sync' | 'date' | null>(null);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const [moveSectionId, setMoveSectionId] = useState<string | null>(null);
  const [copySectionId, setCopySectionId] = useState<string | null>(null);
  const [datePickerMonthDate, setDatePickerMonthDate] = useState<Date>(() => {
    const parsed = parseISO(dateIso);
    return isValid(parsed) ? parsed : new Date();
  });

  const datePickerMonthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(datePickerMonthDate), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(datePickerMonthDate), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [datePickerMonthDate]);

  const currentSection = sections.find((s) => s.id === activeSectionId);
  const isGiornataSection = Boolean(
    activeSectionId === 'giornata' || currentSection?.isDefault
  );

  const sectionMap = useMemo(() => {
    const m = new Map<string, Section>();
    for (const s of sections) m.set(s.id, s);
    return m;
  }, [sections]);

  const otherSyncedCopies = useMemo(() => {
    if (!syncGroupId) return [];
    return allNotes
      .filter(
        (n) =>
          !n.deleted &&
          n.id !== activeNoteId &&
          (n.syncGroupId === syncGroupId || hasSyncedDateBlock(n.contentHtml, syncGroupId))
      )
      .map((n) => ({
        note: n,
        isEmbeddedBlock: n.syncGroupId !== syncGroupId,
      }));
  }, [allNotes, activeNoteId, syncGroupId]);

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
    }
    if (!menu && !mobileActionsOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as globalThis.Node;
      const inActions = Boolean(actionsWrapRef.current?.contains(target));
      const inDatePop = Boolean(datePopoverRef.current?.contains(target));
      if (!inActions && !inDatePop) {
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

  const toggleDatePicker = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (menu === 'date') {
      setMenu(null);
    } else {
      const parsed = parseISO(dateIso);
      setDatePickerMonthDate(isValid(parsed) ? parsed : new Date());
      setMenu('date');
    }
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
    if (
      action === 'move-to-section' ||
      action === 'move-into-note' ||
      action === 'move-into-new-note'
    ) {
      setIsFullscreen(false);
    }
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

  const handleOpenLinkSync = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu(null);
    setIsFullscreen(false);

    let blockIndex = 0;
    try {
      const myPos = typeof getPos === 'function' ? getPos() : undefined;
      if (typeof myPos === 'number') {
        let count = 0;
        editor.state.doc.descendants((n, pos) => {
          if (n.type.name === 'dateSectionBlock' && pos < myPos) {
            count += 1;
          }
          return true;
        });
        blockIndex = count;
      }
    } catch {
      blockIndex = 0;
    }

    const detail: OpenDateBlockLinkSyncEventDetail = {
      parentNoteId: activeNoteId || '',
      blockIndex,
      dateIso,
      title,
      contentHtml: serializeInnerHtml(),
      syncGroupId,
      startTime,
      endTime,
    };
    window.dispatchEvent(
      new CustomEvent<OpenDateBlockLinkSyncEventDetail>('giorno:open-link-sync', { detail })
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

  const handleJumpToSyncedCopy = (targetNoteId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu(null);
    setIsFullscreen(false);
    window.dispatchEvent(
      new CustomEvent('giorno:jump-sync-note', { detail: { noteId: targetNoteId, syncGroupId } })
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
      } ${isDragging ? 'is-dragging' : ''}`}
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
            {!isGiornataSection && !isFullscreen && (
              <span
                className="note-date-drag-handle"
                role="button"
                tabIndex={-1}
                title="Tieni premuto e trascina per spostare il box sopra o sotto il testo"
                aria-label="Trascina blocco data"
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (typeof getPos !== 'function' || editor.isDestroyed) return;
                  const fromPos = getPos();
                  if (typeof fromPos !== 'number') return;

                  setMenu(null);
                  setIsDragging(true);
                  const prevCursor = document.body.style.cursor;
                  const prevUserSelect = document.body.style.userSelect;
                  document.body.style.cursor = 'grabbing';
                  document.body.style.userSelect = 'none';

                  let currentDropPos: number | null = null;

                  const computeDropPos = (clientY: number): number => {
                    const doc = editor.state.doc;
                    let offset = 0;
                    for (let i = 0; i < doc.childCount; i++) {
                      const child = doc.child(i);
                      const dom = editor.view.nodeDOM(offset);
                      if (dom instanceof HTMLElement) {
                        const rect = dom.getBoundingClientRect();
                        if (clientY < rect.top + rect.height / 2) {
                          return offset;
                        }
                      }
                      offset += child.nodeSize;
                    }
                    return doc.content.size;
                  };

                  const onPointerMove = (moveEv: PointerEvent) => {
                    if (editor.isDestroyed) return;
                    const nextDropPos = computeDropPos(moveEv.clientY);
                    if (nextDropPos !== currentDropPos) {
                      currentDropPos = nextDropPos;
                      editor.view.dispatch(
                        editor.state.tr.setMeta(dateBlockDragPluginKey, { dropPos: nextDropPos })
                      );
                    }
                  };

                  const cleanup = () => {
                    window.removeEventListener('pointermove', onPointerMove);
                    window.removeEventListener('pointerup', onPointerUp);
                    window.removeEventListener('pointercancel', onPointerCancel);
                    document.body.style.cursor = prevCursor;
                    document.body.style.userSelect = prevUserSelect;
                    setIsDragging(false);
                  };

                  const onPointerCancel = () => {
                    cleanup();
                    if (!editor.isDestroyed) {
                      editor.view.dispatch(
                        editor.state.tr.setMeta(dateBlockDragPluginKey, { dropPos: null })
                      );
                    }
                  };

                  const onPointerUp = (upEv: PointerEvent) => {
                    cleanup();
                    if (editor.isDestroyed) return;
                    const finalDropPos = currentDropPos ?? computeDropPos(upEv.clientY);
                    const doc = editor.state.doc;
                    const draggedNode =
                      fromPos >= 0 && fromPos < doc.content.size ? doc.nodeAt(fromPos) : null;

                    if (
                      !draggedNode ||
                      draggedNode.type.name !== 'dateSectionBlock' ||
                      finalDropPos === fromPos ||
                      finalDropPos === fromPos + draggedNode.nodeSize
                    ) {
                      editor.view.dispatch(
                        editor.state.tr.setMeta(dateBlockDragPluginKey, { dropPos: null })
                      );
                      return;
                    }

                    // Find nearest scrollable ancestor so the viewport stays where the block was dropped
                    let scrollContainer: HTMLElement | null = editor.view.dom.parentElement;
                    while (scrollContainer && scrollContainer !== document.body) {
                      const style = window.getComputedStyle(scrollContainer);
                      const overflowY = style.overflowY;
                      if (
                        (overflowY === 'auto' || overflowY === 'scroll') &&
                        scrollContainer.scrollHeight > scrollContainer.clientHeight
                      ) {
                        break;
                      }
                      scrollContainer = scrollContainer.parentElement;
                    }
                    const prevScrollTop = scrollContainer ? scrollContainer.scrollTop : window.scrollY;

                    let tr = editor.state.tr.setMeta(dateBlockDragPluginKey, { dropPos: null });
                    tr = tr.delete(fromPos, fromPos + draggedNode.nodeSize);
                    const mappedTarget = tr.mapping.map(finalDropPos);
                    tr = tr.insert(mappedTarget, draggedNode);
                    const selPos = Math.min(mappedTarget + 1, tr.doc.content.size);
                    tr = tr.setSelection(TextSelection.near(tr.doc.resolve(selPos)));
                    editor.view.dispatch(tr);

                    // Restore viewport position immediately and keep dropped block visible without jumping back
                    if (scrollContainer && scrollContainer !== document.body) {
                      scrollContainer.scrollTop = prevScrollTop;
                    } else {
                      window.scrollTo({ top: prevScrollTop });
                    }
                    window.requestAnimationFrame(() => {
                      if (editor.isDestroyed) return;
                      if (scrollContainer && scrollContainer !== document.body) {
                        scrollContainer.scrollTop = prevScrollTop;
                      }
                      const droppedDom = editor.view.nodeDOM(mappedTarget);
                      if (droppedDom instanceof HTMLElement) {
                        droppedDom.scrollIntoView({ block: 'nearest' });
                      }
                    });
                  };

                  window.addEventListener('pointermove', onPointerMove);
                  window.addEventListener('pointerup', onPointerUp);
                  window.addEventListener('pointercancel', onPointerCancel);
                }}
              >
                <GripVertical size={13} />
              </span>
            )}

            <div className="m3-dropdown-anchor" ref={datePopoverRef}>
              <button
                type="button"
                className={`note-date-block-trigger ${menu === 'date' ? 'open' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={toggleDatePicker}
                title="Clicca per cambiare la data di questo blocco"
                aria-haspopup="dialog"
                aria-expanded={menu === 'date'}
              >
                {isToday && <span className="note-date-today-chip">Oggi</span>}
                <CalendarDays size={13} className="note-date-block-icon" />
                <span className="note-date-block-heading">
                  <span className="date-full">{dateHeading}</span>
                  <span className="date-short">{dateHeadingShort}</span>
                </span>
              </button>

              {menu === 'date' && (
                <div
                  className="m3-dropdown-menu date-block-cal-popover"
                  role="dialog"
                  aria-label="Modifica data del blocco"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="mini-cal-header">
                    <div className="cal-nav-group">
                      <button
                        type="button"
                        className="icon-btn-sm"
                        title="Mese precedente"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setDatePickerMonthDate((d) => subMonths(d, 1))}
                      >
                        <ChevronLeft size={15} />
                      </button>
                      <span className="cal-month-title">
                        {format(datePickerMonthDate, 'MMMM yyyy', { locale: it })}
                      </span>
                      <button
                        type="button"
                        className="icon-btn-sm"
                        title="Mese successivo"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setDatePickerMonthDate((d) => addMonths(d, 1))}
                      >
                        <ChevronRight size={15} />
                      </button>
                    </div>
                    <button
                      type="button"
                      className="oggi-btn"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        updateAttributes({ dateIso: todayIso });
                        setMenu(null);
                      }}
                    >
                      Oggi
                    </button>
                  </div>

                  <div className="cal-weekdays">
                    {['L', 'M', 'M', 'G', 'V', 'S', 'D'].map((d, idx) => (
                      <span key={idx}>{d}</span>
                    ))}
                  </div>

                  <div className="cal-grid">
                    {datePickerMonthDays.map((day) => {
                      const iso = format(day, 'yyyy-MM-dd');
                      const isSelected = iso === dateIso;
                      const isTodayDay = iso === todayIso;
                      const inMonth = isSameMonth(day, datePickerMonthDate);
                      return (
                        <button
                          key={iso}
                          type="button"
                          className={`cal-day ${!inMonth ? 'other-month' : ''} ${
                            isTodayDay ? 'is-today' : ''
                          } ${isSelected ? 'selected' : ''}`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            updateAttributes({ dateIso: iso });
                            setMenu(null);
                          }}
                        >
                          <span>{format(day, 'd')}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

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
            <button
              type="button"
              className={`icon-btn-sm mobile-card-more-btn ${mobileActionsOpen ? 'active-tonal' : ''}`}
              title="Azioni box data (Sposta, Copia, Collega, Esporta, Elimina)"
              aria-label="Azioni box data"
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
            {syncGroupId && otherSyncedCopies.length > 0 && (
              <div className="m3-dropdown-anchor">
                <button
                  type="button"
                  className={`note-date-sync-pill ${menu === 'sync' ? 'open' : ''}`}
                  title="Vedi dove si trovano le altre copie sincronizzate o scollega questo box"
                  aria-haspopup="menu"
                  aria-expanded={menu === 'sync'}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenu((m) => (m === 'sync' ? null : 'sync'));
                  }}
                >
                  <Link2 size={10} />
                  <span>Sync ({otherSyncedCopies.length})</span>
                  <ChevronDown
                    size={10}
                    className={`m3-dropdown-chevron ${menu === 'sync' ? 'open' : ''}`}
                  />
                </button>

                {menu === 'sync' && (
                  <div
                    className="m3-dropdown-menu sync-copies-menu right-aligned"
                    role="menu"
                    aria-label="Copie sincronizzate"
                  >
                    <div className="m3-dropdown-header">
                      Altre copie sincronizzate ({otherSyncedCopies.length})
                    </div>
                    <div className="m3-dropdown-scroll">
                      {otherSyncedCopies.map(({ note: copy, isEmbeddedBlock }) => {
                        const sec = sectionMap.get(copy.sectionId);
                        const isPinned = Boolean(
                          sec && (sec.isDefault || sec.id === 'giornata')
                        );
                        const pal = sec
                          ? SECTION_PALETTES[sec.color] || SECTION_PALETTES.slate
                          : SECTION_PALETTES.slate;
                        return (
                          <button
                            key={copy.id}
                            type="button"
                            role="menuitem"
                            className="m3-dropdown-item"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={(e) => handleJumpToSyncedCopy(copy.id, e)}
                          >
                            <span className="m3-dropdown-item-main" style={{ minWidth: 0 }}>
                              {isPinned ? (
                                <CalendarDays size={12} style={{ flexShrink: 0 }} />
                              ) : (
                                <span
                                  className="section-dot"
                                  style={{ background: pal.dot, width: 8, height: 8 }}
                                />
                              )}
                              <span
                                style={{
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {isEmbeddedBlock
                                  ? `${sec?.name || 'Sezione'} › ${copy.title.trim() || 'Nota senza titolo'}`
                                  : sec?.name || 'Sezione'}
                              </span>
                            </span>
                            <span
                              className="m3-dropdown-badge"
                              style={{ textTransform: 'capitalize' }}
                            >
                              {isEmbeddedBlock
                                ? 'Box data'
                                : format(parseISO(copy.dateIso), 'd MMM', { locale: it })}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="sync-copies-divider" />

                    <button
                      type="button"
                      role="menuitem"
                      className="m3-dropdown-item sync-unlink-btn"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        setMenu(null);
                        handleUnlinkBlock(e);
                      }}
                    >
                      <span className="m3-dropdown-item-main">
                        <Unlink size={12} />
                        <span>Scollega questo box</span>
                      </span>
                    </button>
                  </div>
                )}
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
                      <div className="sync-copies-divider" />
                      <div className="m3-dropdown-header">Sposta come box data in:</div>
                      <button
                        type="button"
                        role="menuitem"
                        className="m3-dropdown-item"
                        onClick={() =>
                          dispatchAction('move-into-new-note', {
                            targetSectionId: selectedMoveSection.id,
                          })
                        }
                      >
                        <span className="m3-dropdown-item-main">
                          <Plus size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          <span style={{ fontWeight: 600 }}>Nuova nota vuota (box data)</span>
                        </span>
                      </button>
                      {notesInSelectedMoveSection.length > 0 && (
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
                      )}
                    </>
                  ) : (
                    <>
                      <div className="m3-dropdown-header">Sposta blocco in...</div>
                      <div className="m3-dropdown-scroll">
                        {sections.map((sec) => {
                          const secPal = SECTION_PALETTES[sec.color] || SECTION_PALETTES.slate;
                          const isPinned = sec.isDefault || sec.id === 'giornata';
                          const canDrillIn = !isPinned;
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
                      <div className="sync-copies-divider" />
                      <div className="m3-dropdown-header">Inserisci come box data in:</div>
                      <button
                        type="button"
                        role="menuitem"
                        className="m3-dropdown-item"
                        onClick={() =>
                          dispatchAction('copy-into-new-note', {
                            targetSectionId: selectedCopySection.id,
                          })
                        }
                      >
                        <span className="m3-dropdown-item-main">
                          <Plus size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          <span style={{ fontWeight: 600 }}>Nuova nota vuota (box data)</span>
                        </span>
                      </button>
                      {notesInSelectedCopySection.length > 0 && (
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
                      )}
                    </>
                  ) : (
                    <>
                      <div className="m3-dropdown-header">Copia blocco in...</div>
                      <div className="m3-dropdown-scroll">
                        {sections.map((sec) => {
                          const secPal = SECTION_PALETTES[sec.color] || SECTION_PALETTES.slate;
                          const isPinned = sec.isDefault || sec.id === 'giornata';
                          const canDrillIn = !isPinned;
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

            {/* Link & Sync (shown only when not already synced) */}
            {!(syncGroupId && otherSyncedCopies.length > 0) && (
              <button
                type="button"
                className="icon-btn-sm"
                title="Collega e sincronizza questo box data con un'altra nota o box data"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleOpenLinkSync}
              >
                <Link2 size={12} />
              </button>
            )}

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

            {/* AI Assist for this Date Block */}
            <AiAssistButton
              variant="icon"
              contextLabel={`Box data: ${title.trim() ? `${title.trim()} (${dateHeadingShort})` : dateHeadingShort}`}
              onBeforeOpen={() => {
                setMenu(null);
                setMobileActionsOpen(false);
              }}
              getSourceText={() => htmlToPlainText(serializeInnerHtml())}
              onApplyHtml={(html, mode) => {
                if (editor.isDestroyed) return;
                const pos = typeof getPos === 'function' ? getPos() : undefined;
                if (typeof pos !== 'number' || pos < 0) return;
                const from = pos + 1;
                const to = pos + node.nodeSize - 1;
                if (mode === 'replace') {
                  editor.chain().focus().insertContentAt({ from, to }, html).run();
                } else {
                  editor.chain().focus().insertContentAt(to, html).run();
                }
              }}
            />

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
      syncUpdatedAt: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-sync-updated-at') || null,
        renderHTML: (attributes) =>
          attributes.syncUpdatedAt ? { 'data-sync-updated-at': attributes.syncUpdatedAt } : {},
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
          const doc = state.doc;
          const content = [
            {
              type: this.name,
              attrs: { dateIso: targetIso, title, syncGroupId },
              content: [{ type: 'paragraph' }],
            },
            { type: 'paragraph' },
          ];

          // If the note is completely empty, replace the single empty paragraph cleanly
          const isDocEmpty =
            doc.childCount === 1 &&
            doc.firstChild?.type.name === 'paragraph' &&
            doc.firstChild.content.size === 0;

          if (isDocEmpty) {
            return editor
              .chain()
              .focus()
              .insertContentAt({ from: 0, to: doc.content.size }, content)
              .setTextSelection(2)
              .run();
          }

          // Always append after existing text/content; replace a trailing empty paragraph if present
          const lastChild = doc.lastChild;
          const hasTrailingEmptyP =
            doc.childCount > 1 &&
            lastChild?.type.name === 'paragraph' &&
            lastChild.content.size === 0;

          const insertFrom = hasTrailingEmptyP
            ? doc.content.size - lastChild.nodeSize
            : doc.content.size;
          const insertTo = doc.content.size;

          return editor
            .chain()
            .focus()
            .insertContentAt({ from: insertFrom, to: insertTo }, content)
            .setTextSelection(insertFrom + 2)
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
      new Plugin<{ dropPos: number | null }>({
        key: dateBlockDragPluginKey,
        state: {
          init: () => ({ dropPos: null }),
          apply(tr, value) {
            const meta = tr.getMeta(dateBlockDragPluginKey) as
              | { dropPos: number | null }
              | undefined;
            if (meta !== undefined) return meta;
            if (tr.docChanged) return { dropPos: null };
            return value;
          },
        },
        props: {
          decorations(state) {
            const pluginState = dateBlockDragPluginKey.getState(state);
            if (!pluginState || pluginState.dropPos === null) return null;
            const pos = Math.max(0, Math.min(pluginState.dropPos, state.doc.content.size));
            const deco = Decoration.widget(
              pos,
              () => {
                const line = document.createElement('div');
                line.className = 'note-date-drop-indicator';
                return line;
              },
              { side: -1 }
            );
            return DecorationSet.create(state.doc, [deco]);
          },
        },
      }),
    ];
  },
});
