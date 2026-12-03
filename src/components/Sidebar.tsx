import React, { useEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  Plus,
  Trash2,
  Download,
  ArrowUpDown,
  ArrowDownAZ,
  ArrowUpZA,
  Clock,
  Check,
  GripVertical,
  MoreVertical,
  Palette,
  Pencil,
  X,
} from 'lucide-react';
import { SECTION_COLOR_LIST, SECTION_PALETTES } from '../theme';
import { exportSectionMarkdown, exportSectionTxt } from '../utils/exportNotes';
import { NOTE_DRAG_MIME } from './CalendarColumn';
import type { AuthStatus, Note, Section, SectionColorKey, SectionSortMode } from '../types';

const SECTION_DRAG_MIME = 'application/x-giorno-section-id';

interface SidebarProps {
  sections: Section[];
  notes: Note[];
  activeSectionId: string;
  isTrashView: boolean;
  trashCount: number;
  sortMode: SectionSortMode;
  onSortSections: (mode: Exclude<SectionSortMode, 'manual'>) => void;
  onReorderSections: (draggedId: string, targetId: string, position: 'before' | 'after') => void;
  onMoveNoteToSection: (noteId: string, targetSectionId: string) => void;
  onCopyNoteToSection: (noteId: string, targetSectionId: string) => void;
  onSelectSection: (id: string) => void;
  onSelectTrash: () => void;
  onNewSection: () => void;
  onRenameSection: (sectionId: string, nextName: string) => void;
  onChangeSectionColor: (sectionId: string, color: SectionColorKey) => void;
  onRequestDeleteSection: (section: Section) => void;
  auth: AuthStatus;
  onOpenSettings: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  sections,
  notes,
  activeSectionId,
  isTrashView,
  trashCount,
  sortMode,
  onSortSections,
  onReorderSections,
  onMoveNoteToSection,
  onCopyNoteToSection,
  onSelectSection,
  onSelectTrash,
  onNewSection,
  onRenameSection,
  onChangeSectionColor,
  onRequestDeleteSection,
  auth,
  onOpenSettings,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [colorMenuSectionId, setColorMenuSectionId] = useState<string | null>(null);
  const [renamingSectionId, setRenamingSectionId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    position: 'before' | 'after';
  } | null>(null);
  const [noteDropSectionId, setNoteDropSectionId] = useState<string | null>(null);

  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  const colorMenuRef = useRef<HTMLDivElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showSortMenu && !colorMenuSectionId && !showExportMenu) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (showSortMenu && sortMenuRef.current && !sortMenuRef.current.contains(target)) {
        setShowSortMenu(false);
      }
      if (colorMenuSectionId && colorMenuRef.current && !colorMenuRef.current.contains(target)) {
        setColorMenuSectionId(null);
      }
      if (showExportMenu && exportMenuRef.current && !exportMenuRef.current.contains(target)) {
        setShowExportMenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowSortMenu(false);
        setColorMenuSectionId(null);
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showSortMenu, colorMenuSectionId, showExportMenu]);

  const countFor = (sectionId: string) =>
    notes.filter((n) => n.sectionId === sectionId && !n.deleted).length;

  const activeSection = sections.find((s) => s.id === activeSectionId) || sections[0];
  const activeSectionNotes = notes.filter(
    (n) => n.sectionId === activeSectionId && !n.deleted
  );

  return (
    <>
      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="sidebar-header-row" ref={sortMenuRef}>
          <div className="sidebar-label">Sezioni</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button
              type="button"
              className={`icon-btn-sm sidebar-sort-btn ${showSortMenu || sortMode !== 'manual' ? 'active' : ''}`}
              title="Ordina sezioni (Giornata resta sempre in alto)"
              aria-label="Ordina sezioni"
              onClick={() => setShowSortMenu((v) => !v)}
            >
              <ArrowUpDown size={13} />
            </button>
            {onCloseMobile && (
              <button
                type="button"
                className="icon-btn-sm sidebar-close-btn"
                title="Chiudi menu"
                aria-label="Chiudi menu sezioni"
                onClick={onCloseMobile}
              >
                <X size={15} />
              </button>
            )}
          </div>

        {showSortMenu && (
          <div className="sort-popover" role="menu" aria-label="Opzioni ordinamento sezioni">
            <div className="sort-popover-header">Ordina sezioni</div>
            <button
              type="button"
              role="menuitem"
              className={`sort-popover-item ${sortMode === 'name-asc' ? 'active' : ''}`}
              onClick={() => {
                onSortSections('name-asc');
                setShowSortMenu(false);
              }}
            >
              <span className="sort-popover-item-left">
                <ArrowDownAZ size={13} />
                <span>Nome (A → Z)</span>
              </span>
              {sortMode === 'name-asc' && <Check size={12} />}
            </button>
            <button
              type="button"
              role="menuitem"
              className={`sort-popover-item ${sortMode === 'name-desc' ? 'active' : ''}`}
              onClick={() => {
                onSortSections('name-desc');
                setShowSortMenu(false);
              }}
            >
              <span className="sort-popover-item-left">
                <ArrowUpZA size={13} />
                <span>Nome (Z → A)</span>
              </span>
              {sortMode === 'name-desc' && <Check size={12} />}
            </button>
            <button
              type="button"
              role="menuitem"
              className={`sort-popover-item ${sortMode === 'created-desc' ? 'active' : ''}`}
              onClick={() => {
                onSortSections('created-desc');
                setShowSortMenu(false);
              }}
            >
              <span className="sort-popover-item-left">
                <Clock size={13} />
                <span>Data (più recenti)</span>
              </span>
              {sortMode === 'created-desc' && <Check size={12} />}
            </button>
            <button
              type="button"
              role="menuitem"
              className={`sort-popover-item ${sortMode === 'created-asc' ? 'active' : ''}`}
              onClick={() => {
                onSortSections('created-asc');
                setShowSortMenu(false);
              }}
            >
              <span className="sort-popover-item-left">
                <Clock size={13} />
                <span>Data (meno recenti)</span>
              </span>
              {sortMode === 'created-asc' && <Check size={12} />}
            </button>
            <div className="sort-popover-hint">
              Trascina le sezioni per riordinarle. «Giornata» resta sempre in alto.
            </div>
          </div>
        )}
      </div>

      <div className="section-list">
        {sections.map((section) => {
          const isPinned = section.isDefault || section.id === 'giornata';
          const isActive = !isTrashView && section.id === activeSectionId;
          const palette = SECTION_PALETTES[section.color] || SECTION_PALETTES.sage;
          const count = countFor(section.id);
          const isDragging = draggedId === section.id;
          const isDropBefore = dropTarget?.id === section.id && dropTarget.position === 'before';
          const isDropAfter = dropTarget?.id === section.id && dropTarget.position === 'after';
          const isNoteDropTarget = noteDropSectionId === section.id;

          return (
            <div
              key={section.id}
              draggable={!isPinned}
              className={`section-item ${isActive ? 'active' : ''} ${!isPinned ? 'draggable' : ''} ${
                isDragging ? 'dragging' : ''
              } ${isDropBefore ? 'drop-before' : ''} ${isDropAfter ? 'drop-after' : ''} ${
                isNoteDropTarget ? 'note-drop-target' : ''
              }`}
              onDragStart={(e) => {
                if (isPinned) {
                  e.preventDefault();
                  return;
                }
                setDraggedId(section.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData(SECTION_DRAG_MIME, section.id);
                e.dataTransfer.setData('text/plain', section.id);
              }}
              onDragOver={(e) => {
                const types = Array.from(e.dataTransfer.types);
                const isNoteDrag = types.includes(NOTE_DRAG_MIME);
                if (isNoteDrag) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect =
                    e.altKey || e.ctrlKey || e.metaKey ? 'copy' : 'move';
                  if (noteDropSectionId !== section.id) {
                    setNoteDropSectionId(section.id);
                  }
                  return;
                }

                if (isPinned || !draggedId || draggedId === section.id) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                const rect = e.currentTarget.getBoundingClientRect();
                const midY = rect.top + rect.height / 2;
                const position = e.clientY < midY ? 'before' : 'after';
                setDropTarget((prev) =>
                  prev?.id === section.id && prev.position === position
                    ? prev
                    : { id: section.id, position }
                );
              }}
              onDragLeave={() => {
                setDropTarget((prev) => (prev?.id === section.id ? null : prev));
                setNoteDropSectionId((prev) => (prev === section.id ? null : prev));
              }}
              onDrop={(e) => {
                const droppedNoteId = e.dataTransfer.getData(NOTE_DRAG_MIME);
                if (droppedNoteId) {
                  e.preventDefault();
                  setNoteDropSectionId(null);
                  setDropTarget(null);
                  if (e.altKey || e.ctrlKey || e.metaKey) {
                    onCopyNoteToSection(droppedNoteId, section.id);
                  } else {
                    onMoveNoteToSection(droppedNoteId, section.id);
                  }
                  return;
                }

                if (isPinned) return;
                e.preventDefault();
                const sourceId =
                  draggedId ||
                  e.dataTransfer.getData(SECTION_DRAG_MIME) ||
                  e.dataTransfer.getData('text/plain');
                const position = dropTarget?.id === section.id ? dropTarget.position : 'before';
                setDraggedId(null);
                setDropTarget(null);
                if (sourceId && sourceId !== section.id) {
                  onReorderSections(sourceId, section.id, position);
                }
              }}
              onDragEnd={() => {
                setDraggedId(null);
                setDropTarget(null);
                setNoteDropSectionId(null);
              }}
              onClick={() => {
                onSelectSection(section.id);
                setShowExportMenu(false);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onSelectSection(section.id);
              }}
            >
              {isPinned ? (
                <CalendarDays size={15} style={{ flexShrink: 0, color: palette.dot }} />
              ) : (
                <>
                  <GripVertical size={12} className="section-drag-handle" aria-hidden="true" />
                  <span className="section-dot" style={{ background: palette.dot }} />
                </>
              )}
              {renamingSectionId === section.id && !isPinned ? (
                <input
                  type="text"
                  className="section-rename-input"
                  value={renameDraft}
                  autoFocus
                  aria-label="Rinomina sezione"
                  onClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => {
                    const trimmed = renameDraft.trim();
                    if (trimmed && trimmed !== section.name) {
                      onRenameSection(section.id, trimmed);
                    }
                    setRenamingSectionId(null);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const trimmed = renameDraft.trim();
                      if (trimmed && trimmed !== section.name) {
                        onRenameSection(section.id, trimmed);
                      }
                      setRenamingSectionId(null);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setRenamingSectionId(null);
                    }
                  }}
                />
              ) : (
                <span className="section-name">{section.name}</span>
              )}

              {isPinned ? (
                <button
                  type="button"
                  className={`section-color-btn ${colorMenuSectionId === section.id ? 'open' : ''}`}
                  title="Cambia colore sezione"
                  aria-label={`Cambia colore per ${section.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setColorMenuSectionId((cur) => (cur === section.id ? null : section.id));
                  }}
                >
                  <Palette size={12} />
                </button>
              ) : (
                <button
                  type="button"
                  className={`section-color-btn ${colorMenuSectionId === section.id ? 'open' : ''}`}
                  title="Opzioni sezione (rinomina, colore, cestino)"
                  aria-label={`Opzioni per ${section.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setColorMenuSectionId((cur) => (cur === section.id ? null : section.id));
                  }}
                >
                  <MoreVertical size={13} />
                </button>
              )}
              {!isPinned && <span className="section-count">{count}</span>}

              {colorMenuSectionId === section.id && (
                <div
                  ref={colorMenuRef}
                  className="section-color-popover"
                  role="dialog"
                  aria-label={`Opzioni per ${section.name}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  {!isPinned && (
                    <button
                      type="button"
                      className="m3-dropdown-item"
                      style={{ marginBottom: 6 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setColorMenuSectionId(null);
                        setRenameDraft(section.name);
                        setRenamingSectionId(section.id);
                      }}
                    >
                      <span className="m3-dropdown-item-main">
                        <Pencil size={12} />
                        <span>Rinomina sezione</span>
                      </span>
                    </button>
                  )}

                  <div className="section-color-popover-title">Colore «{section.name}»</div>
                  <div className="section-color-grid">
                    {SECTION_COLOR_LIST.map((pal) => {
                      const isSelected = section.color === pal.key;
                      return (
                        <button
                          key={pal.key}
                          type="button"
                          className={`section-color-swatch ${isSelected ? 'selected' : ''}`}
                          style={{ background: pal.dot }}
                          title={pal.label}
                          aria-label={pal.label}
                          aria-pressed={isSelected}
                          onClick={(e) => {
                            e.stopPropagation();
                            onChangeSectionColor(section.id, pal.key);
                            setColorMenuSectionId(null);
                          }}
                        >
                          {isSelected && <Check size={11} strokeWidth={3} color="#ffffff" />}
                        </button>
                      );
                    })}
                  </div>

                  {!isPinned && (
                    <>
                      <div className="table-menu-sep" style={{ margin: '8px 0 6px' }} />
                      <button
                        type="button"
                        className="m3-dropdown-item danger"
                        onClick={(e) => {
                          e.stopPropagation();
                          setColorMenuSectionId(null);
                          onRequestDeleteSection(section);
                        }}
                      >
                        <span className="m3-dropdown-item-main">
                          <Trash2 size={12} />
                          <span>Sposta nel Cestino</span>
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}

        <button type="button" className="new-section-btn" onClick={onNewSection}>
          <Plus size={15} />
          <span>Nuova sezione</span>
        </button>

        {!isTrashView && activeSection && (
          <div ref={exportMenuRef} style={{ position: 'relative', marginTop: 4 }}>
            <button
              type="button"
              className="new-section-btn"
              style={{
                width: '100%',
                background: 'var(--surface-container-low)',
                border: '1px solid var(--outline-subtle)',
              }}
              onClick={() => setShowExportMenu((v) => !v)}
              disabled={activeSectionNotes.length === 0}
              title={`Esporta tutte le note di ${activeSection.name}`}
            >
              <Download size={14} />
              <span>Esporta sezione</span>
            </button>

            {showExportMenu && (
              <div
                style={{
                  marginTop: 5,
                  padding: 6,
                  borderRadius: 14,
                  background: 'var(--surface-sheet)',
                  border: '1px solid var(--outline)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <button
                  type="button"
                  className="cmd-item"
                  style={{ padding: '7px 9px', fontSize: 12, fontWeight: 600 }}
                  onClick={() => {
                    exportSectionMarkdown(activeSection, activeSectionNotes);
                    setShowExportMenu(false);
                  }}
                >
                  <span>Markdown (.md)</span>
                  <span style={{ fontSize: 10, color: 'var(--accent)' }}>Consigliato</span>
                </button>
                <button
                  type="button"
                  className="cmd-item"
                  style={{ padding: '7px 9px', fontSize: 12, fontWeight: 600 }}
                  onClick={() => {
                    exportSectionTxt(activeSection, activeSectionNotes);
                    setShowExportMenu(false);
                  }}
                >
                  <span>Testo (.txt)</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="sidebar-footer">
        {/* Cestino at bottom of sidebar */}
        <div
          className={`section-item trash-item ${isTrashView ? 'active' : ''}`}
          onClick={() => {
            onSelectTrash();
            setShowExportMenu(false);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onSelectTrash();
          }}
          style={{ marginBottom: 4 }}
        >
          <Trash2 size={15} style={{ flexShrink: 0 }} />
          <span className="section-name">Cestino</span>
          <span className="section-count">{trashCount}</span>
        </div>

        <button type="button" className="provider-mini" onClick={onOpenSettings}>
          <span className="provider-mini-left">
            <span className={`status-dot ${auth.google.connected ? 'online' : ''}`} />
            Google Calendar
          </span>
          <span style={{ fontSize: 10.5, opacity: 0.75 }}>
            {auth.google.connected ? 'Attivo' : 'Collega'}
          </span>
        </button>
        <button type="button" className="provider-mini" onClick={onOpenSettings}>
          <span className="provider-mini-left">
            <span className={`status-dot ${auth.microsoft.connected ? 'online' : ''}`} />
            Microsoft Teams
          </span>
          <span style={{ fontSize: 10.5, opacity: 0.75 }}>
            {auth.microsoft.connected ? 'Attivo' : 'Collega'}
          </span>
        </button>
      </div>
      </aside>
    </>
  );
};
