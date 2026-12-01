import React, { useState } from 'react';
import { CalendarDays, Plus, Trash2, Download } from 'lucide-react';
import { SECTION_PALETTES } from '../theme';
import { exportSectionMarkdown, exportSectionTxt } from '../utils/exportNotes';
import type { AuthStatus, Note, Section } from '../types';

interface SidebarProps {
  sections: Section[];
  notes: Note[];
  activeSectionId: string;
  isTrashView: boolean;
  trashCount: number;
  onSelectSection: (id: string) => void;
  onSelectTrash: () => void;
  onNewSection: () => void;
  onRequestDeleteSection: (section: Section) => void;
  auth: AuthStatus;
  onOpenSettings: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  sections,
  notes,
  activeSectionId,
  isTrashView,
  trashCount,
  onSelectSection,
  onSelectTrash,
  onNewSection,
  onRequestDeleteSection,
  auth,
  onOpenSettings,
}) => {
  const [showExportMenu, setShowExportMenu] = useState(false);

  const countFor = (sectionId: string) =>
    notes.filter((n) => n.sectionId === sectionId && !n.deleted).length;

  const activeSection = sections.find((s) => s.id === activeSectionId) || sections[0];
  const activeSectionNotes = notes.filter(
    (n) => n.sectionId === activeSectionId && !n.deleted
  );

  return (
    <aside className="sidebar">
      <div className="sidebar-label">Sezioni</div>

      <div className="section-list">
        {sections.map((section) => {
          const isActive = !isTrashView && section.id === activeSectionId;
          const palette = SECTION_PALETTES[section.color] || SECTION_PALETTES.sage;
          const count = countFor(section.id);

          return (
            <div
              key={section.id}
              className={`section-item ${isActive ? 'active' : ''}`}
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
              {section.isDefault ? (
                <CalendarDays size={15} style={{ flexShrink: 0 }} />
              ) : (
                <span className="section-dot" style={{ background: palette.dot }} />
              )}
              <span className="section-name">{section.name}</span>
              {!section.isDefault && (
                <button
                  type="button"
                  className="section-delete-btn"
                  title="Sposta sezione nel Cestino"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestDeleteSection(section);
                  }}
                >
                  <Trash2 size={12} />
                </button>
              )}
              <span className="section-count">{count}</span>
            </div>
          );
        })}

        <button type="button" className="new-section-btn" onClick={onNewSection}>
          <Plus size={15} />
          <span>Nuova sezione</span>
        </button>

        {!isTrashView && activeSection && (
          <div style={{ position: 'relative', marginTop: 4 }}>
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
          className={`section-item ${isTrashView ? 'active' : ''}`}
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
  );
};
