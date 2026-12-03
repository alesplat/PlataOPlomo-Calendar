import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { Baseline, Highlighter, X } from 'lucide-react';
import {
  hasMultiSelection,
  setTextColorAcrossSelections,
  setTextHighlightAcrossSelections,
} from '../extensions/editorExtensions';

export const TEXT_COLOR_SWATCHES: Array<{ label: string; value: string | null }> = [
  { label: 'Predefinito', value: null },
  { label: 'Grigio scuro', value: '#475569' },
  { label: 'Rosso', value: '#dc2626' },
  { label: 'Arancione', value: '#ea580c' },
  { label: 'Ambra', value: '#b45309' },
  { label: 'Verde', value: '#15803d' },
  { label: 'Ottanio', value: '#0f766e' },
  { label: 'Blu', value: '#2563eb' },
  { label: 'Indaco', value: '#4f46e5' },
  { label: 'Viola', value: '#9333ea' },
  { label: 'Rosa', value: '#db2777' },
];

export const HIGHLIGHT_COLOR_SWATCHES: Array<{ label: string; value: string | null }> = [
  { label: 'Nessuno', value: null },
  { label: 'Giallo', value: '#fef08a' },
  { label: 'Verde menta', value: '#bbf7d0' },
  { label: 'Azzurro', value: '#bae6fd' },
  { label: 'Rosa', value: '#fbcfe8' },
  { label: 'Lavanda', value: '#e9d5ff' },
  { label: 'Pesca', value: '#fed7aa' },
  { label: 'Rosso chiaro', value: '#fecaca' },
  { label: 'Grigio', value: '#e2e8f0' },
];

interface TextColorButtonsProps {
  editor: Editor | null;
  iconSize?: number;
  onApplied?: () => void;
}

export const TextColorButtons: React.FC<TextColorButtonsProps> = ({
  editor,
  iconSize = 14,
  onApplied,
}) => {
  const [open, setOpen] = useState<'color' | 'highlight' | null>(null);
  const [alignRight, setAlignRight] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const ready = Boolean(editor && !editor.isDestroyed);
  const activeTextColor: string | null = ready
    ? (editor!.getAttributes('textColor')?.color as string) || null
    : null;
  const activeHighlightColor: string | null = ready
    ? (editor!.getAttributes('textHighlight')?.color as string) || null
    : null;

  const toggle = (which: 'color' | 'highlight') => {
    setOpen((prev) => {
      const next = prev === which ? null : which;
      if (next && wrapRef.current) {
        const rect = wrapRef.current.getBoundingClientRect();
        setAlignRight(rect.left + 210 > window.innerWidth - 12);
      }
      return next;
    });
  };

  const applyTextColor = (color: string | null) => {
    if (!editor || editor.isDestroyed) return;
    if (hasMultiSelection(editor)) {
      setTextColorAcrossSelections(editor, color);
    } else if (color) {
      editor.chain().focus().setTextColor(color).run();
    } else {
      editor.chain().focus().unsetTextColor().run();
    }
    setOpen(null);
    onApplied?.();
  };

  const applyHighlight = (color: string | null) => {
    if (!editor || editor.isDestroyed) return;
    if (hasMultiSelection(editor)) {
      setTextHighlightAcrossSelections(editor, color);
    } else if (color) {
      editor.chain().focus().setTextHighlight(color).run();
    } else {
      editor.chain().focus().unsetTextHighlight().run();
    }
    setOpen(null);
    onApplied?.();
  };

  return (
    <div ref={wrapRef} style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
      {/* Text Color */}
      <div className="m3-dropdown-anchor">
        <button
          type="button"
          className={`tb-btn tb-color-btn ${open === 'color' || activeTextColor ? 'active' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => toggle('color')}
          title="Colore del testo"
          aria-haspopup="menu"
          aria-expanded={open === 'color'}
        >
          <Baseline size={iconSize} />
          <span
            className="tb-color-indicator"
            style={{ background: activeTextColor || 'var(--text-primary)' }}
          />
        </button>

        {open === 'color' && (
          <div
            className={`m3-dropdown-menu color-swatch-menu ${alignRight ? 'right-aligned' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="m3-dropdown-header">Colore testo</div>
            <div className="color-swatch-grid">
              {TEXT_COLOR_SWATCHES.map((sw) => {
                const isSelected = (activeTextColor || null) === sw.value;
                return (
                  <button
                    key={sw.label}
                    type="button"
                    className={`color-swatch-btn ${isSelected ? 'selected' : ''} ${
                      sw.value === null ? 'is-reset' : ''
                    }`}
                    title={sw.label}
                    aria-label={sw.label}
                    style={sw.value ? { background: sw.value } : undefined}
                    onClick={() => applyTextColor(sw.value)}
                  >
                    {sw.value === null && <X size={11} />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Text Highlight */}
      <div className="m3-dropdown-anchor">
        <button
          type="button"
          className={`tb-btn tb-color-btn ${
            open === 'highlight' || activeHighlightColor ? 'active' : ''
          }`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => toggle('highlight')}
          title="Evidenzia testo"
          aria-haspopup="menu"
          aria-expanded={open === 'highlight'}
        >
          <Highlighter size={iconSize} />
          <span
            className="tb-color-indicator"
            style={{ background: activeHighlightColor || '#fef08a' }}
          />
        </button>

        {open === 'highlight' && (
          <div
            className={`m3-dropdown-menu color-swatch-menu ${alignRight ? 'right-aligned' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="m3-dropdown-header">Evidenzia testo</div>
            <div className="color-swatch-grid">
              {HIGHLIGHT_COLOR_SWATCHES.map((sw) => {
                const isSelected = (activeHighlightColor || null) === sw.value;
                return (
                  <button
                    key={sw.label}
                    type="button"
                    className={`color-swatch-btn ${isSelected ? 'selected' : ''} ${
                      sw.value === null ? 'is-reset' : ''
                    }`}
                    title={sw.label}
                    aria-label={sw.label}
                    style={sw.value ? { background: sw.value } : undefined}
                    onClick={() => applyHighlight(sw.value)}
                  >
                    {sw.value === null && <X size={11} />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
