import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { Table2 } from 'lucide-react';

interface TableMenuButtonProps {
  editor: Editor | null;
  disabled?: boolean;
}

const MAX_ROWS = 6;
const MAX_COLS = 6;

export const TableMenuButton: React.FC<TableMenuButtonProps> = ({ editor, disabled = false }) => {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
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

  const toggleMenu = () => {
    if (!editor || editor.isDestroyed) return;
    setOpen((prev) => {
      const next = !prev;
      if (next && wrapRef.current) {
        const rect = wrapRef.current.getBoundingClientRect();
        setAlignRight(rect.left + 230 > window.innerWidth - 12);
      }
      return next;
    });
  };

  const insertGrid = (rows: number, cols: number) => {
    if (!editor || editor.isDestroyed) return;
    editor
      .chain()
      .focus()
      .insertTable({ rows, cols, withHeaderRow: true })
      .run();

    // Ensure there is always a writable paragraph below the table,
    // and also above the table if it is the first block in the note or date block.
    const { state } = editor;
    const paragraphType = state.schema.nodes.paragraph;
    if (paragraphType) {
      const { $from } = state.selection;
      for (let d = $from.depth; d > 0; d--) {
        const node = $from.node(d);
        if (node.type.name === 'table') {
          const tablePos = $from.before(d);
          const parentDepth = d - 1;
          const parent = $from.node(parentDepth);
          const indexInParent = $from.index(parentDepth);

          const needsBelow =
            indexInParent + 1 >= parent.childCount ||
            parent.child(indexInParent + 1).type.name !== 'paragraph';
          const needsAbove = indexInParent === 0;

          if (needsBelow || needsAbove) {
            let tr = state.tr;
            if (needsBelow) {
              tr = tr.insert(tablePos + node.nodeSize, paragraphType.create());
            }
            if (needsAbove) {
              tr = tr.insert(tablePos, paragraphType.create());
            }
            editor.view.dispatch(tr);
          }
          break;
        }
      }
    }

    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="m3-dropdown-anchor">
      <button
        type="button"
        className={`tb-btn ${isInTable || open ? 'active' : ''}`}
        disabled={disabled || !editor || editor.isDestroyed}
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggleMenu}
        title="Inserisci tabella nella nota o nel box data"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Table2 size={14} />
      </button>

      {open && editor && !editor.isDestroyed && (
        <div
          className={`m3-dropdown-menu table-picker-menu ${alignRight ? 'right-aligned' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
        >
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
            Clicca per inserire (le opzioni di modifica appaiono sulla tabella)
          </div>
        </div>
      )}
    </div>
  );
};
