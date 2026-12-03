import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Columns3,
  Rows3,
  Table2,
  Trash2,
} from 'lucide-react';

interface TableMenuButtonProps {
  editor: Editor | null;
  disabled?: boolean;
}

const MAX_ROWS = 6;
const MAX_COLS = 6;

export const TableMenuButton: React.FC<TableMenuButtonProps> = ({ editor, disabled = false }) => {
  const [open, setOpen] = useState(false);
  const [hoverRows, setHoverRows] = useState(3);
  const [hoverCols, setHoverCols] = useState(3);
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

  const isInTable = Boolean(editor && !editor.isDestroyed && editor.isActive('table'));

  const insertGrid = (rows: number, cols: number) => {
    if (!editor || editor.isDestroyed) return;
    editor
      .chain()
      .focus()
      .insertTable({ rows, cols, withHeaderRow: true })
      .run();
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="m3-dropdown-anchor">
      <button
        type="button"
        className={`tb-btn ${isInTable || open ? 'active' : ''}`}
        disabled={disabled || !editor || editor.isDestroyed}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (!editor || editor.isDestroyed) return;
          setOpen((v) => !v);
        }}
        title={
          isInTable
            ? 'Modifica tabella (righe, colonne, elimina)'
            : 'Inserisci tabella nella nota o nel box data'
        }
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Table2 size={14} />
      </button>

      {open && editor && !editor.isDestroyed && (
        <div
          className="m3-dropdown-menu table-picker-menu"
          onMouseDown={(e) => e.preventDefault()}
        >
          {isInTable ? (
            <>
              <div className="m3-dropdown-header">Modifica tabella</div>
              <div className="m3-dropdown-list">
                <button
                  type="button"
                  className="m3-dropdown-item"
                  onClick={() => {
                    editor.chain().focus().addRowBefore().run();
                    setOpen(false);
                  }}
                >
                  <span className="m3-dropdown-item-main">
                    <ArrowUpToLine size={13} />
                    <span>Aggiungi riga sopra</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="m3-dropdown-item"
                  onClick={() => {
                    editor.chain().focus().addRowAfter().run();
                    setOpen(false);
                  }}
                >
                  <span className="m3-dropdown-item-main">
                    <ArrowDownToLine size={13} />
                    <span>Aggiungi riga sotto</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="m3-dropdown-item"
                  onClick={() => {
                    editor.chain().focus().addColumnBefore().run();
                    setOpen(false);
                  }}
                >
                  <span className="m3-dropdown-item-main">
                    <ArrowLeftToLine size={13} />
                    <span>Aggiungi colonna a sinistra</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="m3-dropdown-item"
                  onClick={() => {
                    editor.chain().focus().addColumnAfter().run();
                    setOpen(false);
                  }}
                >
                  <span className="m3-dropdown-item-main">
                    <ArrowRightToLine size={13} />
                    <span>Aggiungi colonna a destra</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="m3-dropdown-item"
                  onClick={() => {
                    editor.chain().focus().toggleHeaderRow().run();
                    setOpen(false);
                  }}
                >
                  <span className="m3-dropdown-item-main">
                    <Table2 size={13} />
                    <span>Attiva/disattiva intestazione</span>
                  </span>
                </button>
                <div className="table-menu-sep" />
                <button
                  type="button"
                  className="m3-dropdown-item"
                  onClick={() => {
                    editor.chain().focus().deleteRow().run();
                    setOpen(false);
                  }}
                >
                  <span className="m3-dropdown-item-main">
                    <Rows3 size={13} />
                    <span>Elimina riga</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="m3-dropdown-item"
                  onClick={() => {
                    editor.chain().focus().deleteColumn().run();
                    setOpen(false);
                  }}
                >
                  <span className="m3-dropdown-item-main">
                    <Columns3 size={13} />
                    <span>Elimina colonna</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="m3-dropdown-item danger"
                  onClick={() => {
                    editor.chain().focus().deleteTable().run();
                    setOpen(false);
                  }}
                >
                  <span className="m3-dropdown-item-main">
                    <Trash2 size={13} />
                    <span>Elimina tabella</span>
                  </span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="m3-dropdown-header">
                Inserisci tabella ({hoverRows} × {hoverCols})
              </div>
              <div
                className="table-grid-picker"
                onMouseLeave={() => {
                  setHoverRows(3);
                  setHoverCols(3);
                }}
              >
                {Array.from({ length: MAX_ROWS }).map((_, rIdx) => (
                  <div key={rIdx} className="table-grid-row">
                    {Array.from({ length: MAX_COLS }).map((__, cIdx) => {
                      const r = rIdx + 1;
                      const c = cIdx + 1;
                      const active = r <= hoverRows && c <= hoverCols;
                      return (
                        <button
                          key={cIdx}
                          type="button"
                          className={`table-grid-cell ${active ? 'active' : ''}`}
                          aria-label={`Inserisci tabella ${r} righe per ${c} colonne`}
                          onMouseEnter={() => {
                            setHoverRows(r);
                            setHoverCols(c);
                          }}
                          onClick={() => insertGrid(r, c)}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
              <div className="table-grid-hint">
                Clicca per inserire nella posizione del cursore
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
