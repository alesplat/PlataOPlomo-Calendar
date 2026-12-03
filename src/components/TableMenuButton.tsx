import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Check,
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

function isCurrentTableHeaderActive(editor: Editor | null): boolean {
  if (!editor || editor.isDestroyed) return false;
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name === 'table') {
      const firstRow = node.firstChild;
      if (!firstRow || firstRow.childCount === 0) return false;
      for (let i = 0; i < firstRow.childCount; i++) {
        if (firstRow.child(i).type.name === 'tableHeader') {
          return true;
        }
      }
      return false;
    }
  }
  return editor.isActive('tableHeader');
}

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
  const headerActive = isInTable && isCurrentTableHeaderActive(editor);

  const toggleMenu = () => {
    if (!editor || editor.isDestroyed) return;
    setOpen((prev) => {
      const next = !prev;
      if (next && wrapRef.current) {
        const rect = wrapRef.current.getBoundingClientRect();
        // Flip menu to align right whenever opening leftward would overflow the viewport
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
          className={`m3-dropdown-menu table-picker-menu ${alignRight ? 'right-aligned' : ''}`}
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
                  className={`m3-dropdown-item ${headerActive ? 'active' : ''}`}
                  aria-pressed={headerActive}
                  onClick={() => {
                    editor.chain().focus().toggleHeaderRow().run();
                    setOpen(false);
                  }}
                >
                  <span className="m3-dropdown-item-main">
                    <Table2 size={13} />
                    <span>Attiva/disattiva intestazione</span>
                  </span>
                  {headerActive && <Check size={13} />}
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
