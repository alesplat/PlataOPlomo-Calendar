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
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [winnerKey, setWinnerKey] = useState<string>(source.key);
  const [submitting, setSubmitting] = useState(false);

  const sectionMap = useMemo(() => {
    const m = new Map<string, Section>();
    sections.forEach((s) => m.set(s.id, s));
    return m;
  }, [sections]);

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

  const selectedItems = useMemo(() => {
    const map = new Map(candidates.map((c) => [c.key, c]));
    return selectedKeys.map((k) => map.get(k)).filter((x): x is SyncLinkItem => Boolean(x));
  }, [candidates, selectedKeys]);

  const allInvolved = useMemo(() => [source, ...selectedItems], [source, selectedItems]);

  const toggleSelect = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleConfirm = async () => {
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
                  const alreadySameGroup = Boolean(
                    source.syncGroupId && item.syncGroupId === source.syncGroupId
                  );
                  const isChecked = selectedKeys.includes(item.key);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      disabled={alreadySameGroup}
                      className={`link-sync-item ${isChecked ? 'selected' : ''} ${
                        alreadySameGroup ? 'already-linked' : ''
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
                          {alreadySameGroup && (
                            <span className="m3-dropdown-badge" style={{ color: 'var(--accent)' }}>
                              Già collegato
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
                {selectedItems.length === 0
                  ? 'Seleziona una o più note / box data da collegare'
                  : `${selectedItems.length} ${
                      selectedItems.length === 1 ? 'elemento selezionato' : 'elementi selezionati'
                    }`}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="pill-btn" onClick={onClose}>
                  Annulla
                </button>
                <button
                  type="button"
                  className="pill-btn primary"
                  disabled={selectedItems.length === 0}
                  onClick={() => {
                    setWinnerKey(source.key);
                    setStep('compare');
                  }}
                >
                  Confronta versioni ({allInvolved.length})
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
