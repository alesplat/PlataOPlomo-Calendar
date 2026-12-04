import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';

const SYMBOL_GROUPS: Array<{ title: string; symbols: string[] }> = [
  {
    title: 'Frecce',
    symbols: ['→', '←', '↑', '↓', '↔', '⇒', '⇐', '⇔', '↗', '↘', '↵', '↻'],
  },
  {
    title: 'Stato & Punti',
    symbols: ['✓', '✔', '✗', '★', '☆', '●', '○', '▪', '▸', '⚠', 'ℹ', '⚡'],
  },
  {
    title: 'Matematica & Valute',
    symbols: ['±', '×', '÷', '≈', '≠', '≤', '≥', '∞', '°', '€', '$', '£'],
  },
  {
    title: 'Testo & Simboli',
    symbols: ['•', '·', '—', '–', '…', '§', '©', '®', '™', '«', '»', '¶'],
  },
];

interface SymbolPickerButtonProps {
  editor: Editor | null;
}

export const SymbolPickerButton: React.FC<SymbolPickerButtonProps> = ({ editor }) => {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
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

  const toggleMenu = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next && wrapRef.current) {
        const rect = wrapRef.current.getBoundingClientRect();
        setAlignRight(rect.left + 260 > window.innerWidth - 12);
      }
      return next;
    });
  };

  const insertSymbol = (sym: string) => {
    if (!editor || editor.isDestroyed) return;
    editor.chain().focus().insertContent(sym).run();
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="m3-dropdown-anchor">
      <button
        type="button"
        className={`tb-btn ${open ? 'active' : ''}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggleMenu}
        title="Inserisci simbolo (frecce, check, matematica, valute...)"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span style={{ fontSize: 14, fontWeight: 700, lineHeight: 1 }}>Ω</span>
      </button>

      {open && (
        <div
          className={`m3-dropdown-menu symbol-picker-menu ${alignRight ? 'right-aligned' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
        >
          {SYMBOL_GROUPS.map((grp) => (
            <div key={grp.title} className="symbol-picker-group">
              <div className="m3-dropdown-header">{grp.title}</div>
              <div className="symbol-picker-grid">
                {grp.symbols.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    className="symbol-picker-cell"
                    title={`Inserisci ${sym}`}
                    onClick={() => insertSymbol(sym)}
                  >
                    {sym}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
