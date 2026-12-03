import React, { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { it } from 'date-fns/locale';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  FileText,
  Link2,
  Search,
  X,
} from 'lucide-react';
import { SECTION_PALETTES } from '../theme';
import { extractAllDateBlocksWithIndex } from '../utils/dateBlockSync';
import type { Note, Section, SectionColorKey } from '../types';

export interface SyncLinkItem {
  key: string; // 'note:<id>' or 'block:<noteId>:<blockIndex>'
  kind: 'note' | 'date-block';
  noteId: string;
  blockIndex?: number;
  sectionId: string;
  sectionName: string;
  sectionColor: SectionColorKey;
  isPinnedSection: boolean;
  parentNoteTitle?: string;
  dateIso: string;
  title: string;
  contentHtml: string;
  syncGroupId: string | null;
  startTime?: string | null;
  endTime?: string | null;
}

interface LinkSyncModalProps {
  source: SyncLinkItem;
  allNotes: Note[];
  sections: Section[];
  onClose: () => void;
  onConfirmLink: (items: SyncLinkItem[], winner: SyncLinkItem) => Promise<void> | void;
}

function htmlSnippet(html: string): string {
  const plain = (html || '')
    .replace(/<div[^>]*data-type="date-section"[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return '(Nessun testo)';
  return plain.length > 90 ? `${plain.slice(0, 90)}…` : plain;
}

function safeFormatDate(iso: string): string {
  if (!iso) return '';
  try {
    const d = parseISO(iso);
    if (!Number.isNaN(d.getTime())) {
      return format(d, 'd MMM yyyy', { locale: it });
    }
  } catch {
    // ignore
  }
  return iso;
}

export const LinkSyncModal: React.FC<LinkSyncModalProps> = ({
  source,
  allNotes,
  sections,
  onClose,
  onConfirmLink,
}) => {
  const [step, setStep] = useState<'pick' | 'compare'>('pick');
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [winnerKey, setWinnerKey] = useState<string>(source.key);
  const [submitting, setSubmitting] = useState(false);

  const sectionMap = useMemo(() => {
    const m = new Map<string, Section>();
    sections.forEach((s) => m.set(s.id, s));
    return m;
  }, [sections]);

  // Count active members per syncGroupId so we can detect items already synced 1-to-1
  const syncGroupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of allNotes) {
      if (n.deleted) continue;
      if (n.syncGroupId) {
        counts.set(n.syncGroupId, (counts.get(n.syncGroupId) || 0) + 1);
      }
      const blocks = extractAllDateBlocksWithIndex(n.contentHtml);
      for (const blk of blocks) {
        if (blk.syncGroupId) {
          counts.set(blk.syncGroupId, (counts.get(blk.syncGroupId) || 0) + 1);
        }
      }
    }
    return counts;
  }, [allNotes]);

  // Build list of all linkable candidates (notes + embedded date blocks) across all sections
  const candidates = useMemo<SyncLinkItem[]>(() => {
    const list: SyncLinkItem[] = [];
    for (const n of allNotes) {
      if (n.deleted) continue;
      const sec = sectionMap.get(n.sectionId);
      const secName = sec?.name || 'Giornata';
      const secColor: SectionColorKey = sec?.color || 'slate';
      const isPinned = Boolean(sec && (sec.isDefault || sec.id === 'giornata'));

      // Standalone note candidate (exclude self, and exclude parent note of a date-block source to avoid recursion)
      const noteKey = `note:${n.id}`;
      const isParentOfSourceBlock = source.kind === 'date-block' && source.noteId === n.id;
      if (noteKey !== source.key && !isParentOfSourceBlock) {
        list.push({
          key: noteKey,
          kind: 'note',
          noteId: n.id,
          sectionId: n.sectionId,
          sectionName: secName,
          sectionColor: secColor,
          isPinnedSection: isPinned,
          dateIso: n.dateIso,
          title: n.title.trim() || n.linkedEvent?.title || '',
          contentHtml: n.contentHtml || '',
          syncGroupId: n.syncGroupId || null,
          startTime: n.linkedEvent?.startTime || null,
          endTime: n.linkedEvent?.endTime || null,
        });
      }

      // Embedded DateSectionBlock candidates inside this note
      // (exclude child blocks if source is this note itself to prevent self-nesting recursion)
      const isChildOfSourceNote = source.kind === 'note' && source.noteId === n.id;
      if (!isChildOfSourceNote) {
        const blocks = extractAllDateBlocksWithIndex(n.contentHtml);
        for (const blk of blocks) {
          const blkKey = `block:${n.id}:${blk.blockIndex}`;
          if (blkKey === source.key) continue;
          list.push({
            key: blkKey,
            kind: 'date-block',
            noteId: n.id,
            blockIndex: blk.blockIndex,
            sectionId: n.sectionId,
            sectionName: secName,
            sectionColor: secColor,
            isPinnedSection: isPinned,
            parentNoteTitle: n.title.trim() || 'Nota senza titolo',
            dateIso: blk.dateIso || n.dateIso,
            title: blk.title || '',
            contentHtml: blk.innerHtml || '',
            syncGroupId: blk.syncGroupId || null,
            startTime: blk.startTime || null,
            endTime: blk.endTime || null,
          });
        }
      }
    }
    return list;
  }, [allNotes, sectionMap, source]);

  const filteredCandidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((item) => {
      const hay = [
        item.title,
        item.sectionName,
        item.parentNoteTitle || '',
        safeFormatDate(item.dateIso),
        htmlSnippet(item.contentHtml),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [candidates, query]);

  const selectedItem = useMemo(
    () => (selectedKey ? candidates.find((c) => c.key === selectedKey) || null : null),
    [candidates, selectedKey]
  );

  const allInvolved = useMemo(
    () => (selectedItem ? [source, selectedItem] : [source]),
    [source, selectedItem]
  );

  const toggleSelect = (key: string) => {
    setSelectedKey((prev) => (prev === key ? null : key));
  };

  const handleConfirm = async () => {
    if (!selectedItem) return;
    const winner = allInvolved.find((i) => i.key === winnerKey) || source;
    setSubmitting(true);
    try {
      await onConfirmLink(allInvolved, winner);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const renderBadgeLabel = (item: SyncLinkItem) => {
    if (item.kind === 'date-block') {
      return `${item.sectionName} › ${item.parentNoteTitle || 'Nota'} · Box data`;
    }
    return `${item.sectionName} · Nota`;
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-card link-sync-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: step === 'compare' ? 780 : 560 }}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {step === 'compare' && (
              <button
                type="button"
                className="icon-btn-sm"
                title="Torna alla selezione"
                onClick={() => setStep('pick')}
              >
                <ArrowLeft size={15} />
              </button>
            )}
            <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Link2 size={16} />
              {step === 'pick'
                ? 'Collega e sincronizza con...'
                : 'Confronta e scegli quale versione tenere'}
            </h2>
          </div>
          <button type="button" className="icon-btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {step === 'pick' ? (
          <>
            <div className="link-sync-source-pill">
              <span className="link-sync-source-label">Elemento di partenza:</span>
              <strong>{source.title.trim() || 'Senza titolo'}</strong>
              <span className="link-sync-source-meta">
                ({renderBadgeLabel(source)} · {safeFormatDate(source.dateIso)})
              </span>
            </div>

            <div className="link-sync-search-box">
              <Search size={14} style={{ opacity: 0.6, flexShrink: 0 }} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cerca note o box data per titolo, sezione, data o testo..."
                autoFocus
              />
            </div>

            <div className="link-sync-list">
              {filteredCandidates.length === 0 ? (
                <div className="m3-dropdown-empty" style={{ textAlign: 'center', padding: 20 }}>
                  Nessuna nota o box data trovato.
                </div>
              ) : (
                filteredCandidates.map((item) => {
                  const pal = SECTION_PALETTES[item.sectionColor] || SECTION_PALETTES.slate;
                  const alreadySynced = Boolean(
                    item.syncGroupId && (syncGroupCounts.get(item.syncGroupId) || 0) >= 2
                  );
                  const isChecked = selectedKey === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      disabled={alreadySynced}
                      className={`link-sync-item ${isChecked ? 'selected' : ''} ${
                        alreadySynced ? 'already-linked' : ''
                      }`}
                      onClick={() => toggleSelect(item.key)}
                    >
                      <div className={`link-sync-check ${isChecked ? 'checked' : ''}`}>
                        {isChecked && <Check size={11} strokeWidth={3} />}
                      </div>
                      <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                        <div className="link-sync-item-top">
                          <span
                            className="section-dot"
                            style={{ background: pal.dot, width: 8, height: 8 }}
                          />
                          <span className="link-sync-item-title">
                            {item.title.trim() || 'Senza titolo'}
                          </span>
                          <span className="m3-dropdown-badge">
                            {item.kind === 'date-block' ? (
                              <>
                                <CalendarDays size={10} style={{ marginRight: 3 }} />
                                Box data
                              </>
                            ) : (
                              <>
                                <FileText size={10} style={{ marginRight: 3 }} />
                                Nota
                              </>
                            )}
                          </span>
                          {alreadySynced && (
                            <span className="m3-dropdown-badge" style={{ color: 'var(--accent)' }}>
                              Già sincronizzato
                            </span>
                          )}
                        </div>
                        <div className="link-sync-item-meta">
                          {item.sectionName}
                          {item.parentNoteTitle ? ` › ${item.parentNoteTitle}` : ''} ·{' '}
                          {safeFormatDate(item.dateIso)}
                        </div>
                        <div className="link-sync-item-snippet">
                          {htmlSnippet(item.contentHtml)}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="link-sync-footer">
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {selectedItem
                  ? `Selezionato: ${selectedItem.title.trim() || 'Senza titolo'}`
                  : 'Seleziona una nota o un box data da collegare'}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="pill-btn" onClick={onClose}>
                  Annulla
                </button>
                <button
                  type="button"
                  className="pill-btn primary"
                  disabled={!selectedItem}
                  onClick={() => {
                    setWinnerKey(source.key);
                    setStep('compare');
                  }}
                >
                  Confronta le 2 versioni
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <p
              style={{
                margin: 0,
                fontSize: 12.5,
                color: 'var(--text-secondary)',
                lineHeight: 1.45,
              }}
            >
              Confronta i contenuti qui sotto e seleziona <strong>la versione da mantenere</strong>.
              Tutti gli elementi collegati diventeranno uguali a quella versione e resteranno
              sincronizzati ad ogni modifica futura.
            </p>

            <div className="link-sync-compare-grid">
              {allInvolved.map((item, idx) => {
                const isWinner = winnerKey === item.key;
                const pal = SECTION_PALETTES[item.sectionColor] || SECTION_PALETTES.slate;
                return (
                  <div
                    key={item.key}
                    className={`link-sync-compare-card ${isWinner ? 'selected' : ''}`}
                    onClick={() => setWinnerKey(item.key)}
                    role="radio"
                    aria-checked={isWinner}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setWinnerKey(item.key);
                      }
                    }}
                  >
                    <div className="link-sync-compare-head">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="link-sync-compare-role">
                          <span
                            className="section-dot"
                            style={{ background: pal.dot, width: 8, height: 8 }}
                          />
                          <span>{idx === 0 ? 'Versione di partenza' : `Versione ${idx + 1}`}</span>
                          <span className="m3-dropdown-badge">{renderBadgeLabel(item)}</span>
                        </div>
                        <div className="link-sync-compare-title">
                          {item.title.trim() || 'Senza titolo'}
                        </div>
                        <div className="link-sync-compare-date">{safeFormatDate(item.dateIso)}</div>
                      </div>

                      <span
                        className={`pill-btn ${isWinner ? 'primary' : ''}`}
                        style={{ flexShrink: 0, pointerEvents: 'none' }}
                      >
                        {isWinner ? (
                          <>
                            <Check size={12} /> Versione scelta
                          </>
                        ) : (
                          'Tieni questa'
                        )}
                      </span>
                    </div>

                    <div
                      className="link-sync-compare-body tiptap"
                      dangerouslySetInnerHTML={{
                        __html: item.contentHtml?.trim()
                          ? item.contentHtml
                          : '<p style="opacity:0.55;font-style:italic">(Contenuto vuoto)</p>',
                      }}
                    />
                  </div>
                );
              })}
            </div>

            <div className="link-sync-footer">
              <button type="button" className="pill-btn" onClick={() => setStep('pick')}>
                <ArrowLeft size={13} /> Indietro
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="pill-btn" onClick={onClose}>
                  Annulla
                </button>
                <button
                  type="button"
                  className="pill-btn primary"
                  disabled={submitting}
                  onClick={handleConfirm}
                >
                  <Link2 size={13} />
                  {submitting ? 'Sincronizzazione...' : 'Collega e sincronizza'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
