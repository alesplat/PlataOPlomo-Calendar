import React, { useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Code2,
  ImagePlus,
  Plus,
  SquarePen,
  Table2,
} from 'lucide-react';
import {
  CODE_LANGUAGE_OPTIONS,
  insertCodeBoxIntoEditor,
  insertTextBoxIntoEditor,
  type CodeLanguage,
} from '../extensions/editorExtensions';
import { ToolbarPopover } from './ToolbarPopover';

interface InsertMenuButtonProps {
  editor: Editor | null;
  onPickImage: () => void;
  onApplied?: () => void;
}

const MAX_ROWS = 6;
const MAX_COLS = 6;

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

export const InsertMenuButton: React.FC<InsertMenuButtonProps> = ({
  editor,
  onPickImage,
  onApplied,
}) => {
  const [open, setOpen] = useState(false);
  const [subView, setSubView] = useState<'main' | 'table' | 'code' | 'symbols'>('main');
  const [hoverRows, setHoverRows] = useState(3);
  const [hoverCols, setHoverCols] = useState(3);
  const anchorRef = useRef<HTMLDivElement | null>(null);

  const ready = Boolean(editor && !editor.isDestroyed);
  const isInInsertedBlock =
    ready &&
    (editor!.isActive('table') || editor!.isActive('resizableTextBox'));

  const handleClose = () => {
    setOpen(false);
    setSubView('main');
  };

  const handleToggle = () => {
    if (open) {
      handleClose();
    } else {
      setSubView('main');
      setOpen(true);
    }
  };

  const insertGrid = (rows: number, cols: number) => {
    if (!editor || editor.isDestroyed) return;
    editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();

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

    handleClose();
    onApplied?.();
  };

  const insertSymbol = (sym: string) => {
    if (!editor || editor.isDestroyed) return;
    editor.chain().focus().insertContent(sym).run();
    handleClose();
    onApplied?.();
  };

  return (
    <div ref={anchorRef} className="m3-dropdown-anchor">
      <button
        type="button"
        className={`m3-dropdown-trigger tb-insert-trigger ${open ? 'open' : ''} ${
          isInInsertedBlock ? 'tonal' : ''
        }`}
        aria-label="Inserisci elemento (immagine, tabella, box testo, codice, simboli)"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Inserisci (immagine, tabella, box di testo, codice, simboli)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleToggle}
      >
        <Plus size={14} />
        <ChevronDown size={11} className={`m3-dropdown-chevron ${open ? 'open' : ''}`} />
      </button>

      <ToolbarPopover
        open={open}
        anchorRef={anchorRef}
        onClose={handleClose}
        className={`m3-dropdown-menu tb-insert-popover ${
          subView === 'symbols' ? 'symbol-picker-menu' : ''
        }`}
        role="menu"
        ariaLabel="Inserisci elemento"
      >
        {subView === 'main' ? (
          <>
            <div className="m3-dropdown-header">Inserisci</div>
            <div className="tb-insert-list">
              <button
                type="button"
                role="menuitem"
                className="tb-insert-item"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  handleClose();
                  onPickImage();
                }}
              >
                <span className="tb-insert-icon">
                  <ImagePlus size={15} />
                </span>
                <span className="tb-insert-text">
                  <span className="tb-insert-label">Immagine</span>
                  <span className="tb-insert-desc">Carica file o incolla con Ctrl+V</span>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className={`tb-insert-item ${ready && editor!.isActive('table') ? 'active' : ''}`}
                disabled={!ready}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setSubView('table')}
              >
                <span className="tb-insert-icon">
                  <Table2 size={15} />
                </span>
                <span className="tb-insert-text">
                  <span className="tb-insert-label">Tabella</span>
                  <span className="tb-insert-desc">Scegli righe e colonne</span>
                </span>
                <ChevronRight size={14} className="tb-insert-arrow" />
              </button>

              <button
                type="button"
                role="menuitem"
                className={`tb-insert-item ${
                  ready &&
                  editor!.isActive('resizableTextBox') &&
                  !editor!.isActive('resizableTextBox', { isCode: true })
                    ? 'active'
                    : ''
                }`}
                disabled={!ready}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  insertTextBoxIntoEditor(editor);
                  handleClose();
                  onApplied?.();
                }}
              >
                <span className="tb-insert-icon">
                  <SquarePen size={15} />
                </span>
                <span className="tb-insert-text">
                  <span className="tb-insert-label">Box di testo</span>
                  <span className="tb-insert-desc">Riquadro libero posizionabile</span>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className={`tb-insert-item ${
                  ready && editor!.isActive('resizableTextBox', { isCode: true }) ? 'active' : ''
                }`}
                disabled={!ready}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setSubView('code')}
              >
                <span className="tb-insert-icon">
                  <Code2 size={15} />
                </span>
                <span className="tb-insert-text">
                  <span className="tb-insert-label">Blocco codice</span>
                  <span className="tb-insert-desc">Python, C, C++, SQL in Inconsolata</span>
                </span>
                <ChevronRight size={14} className="tb-insert-arrow" />
              </button>

              <button
                type="button"
                role="menuitem"
                className="tb-insert-item"
                disabled={!ready}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setSubView('symbols')}
              >
                <span className="tb-insert-icon tb-insert-omega">Ω</span>
                <span className="tb-insert-text">
                  <span className="tb-insert-label">Simboli e frecce</span>
                  <span className="tb-insert-desc">Frecce, spunte, matematica, valute</span>
                </span>
                <ChevronRight size={14} className="tb-insert-arrow" />
              </button>
            </div>
          </>
        ) : subView === 'code' ? (
          <div className="tb-insert-sub">
            <button
              type="button"
              className="tb-insert-back"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSubView('main')}
            >
              <ArrowLeft size={13} />
              <span>Linguaggio blocco codice</span>
            </button>
            <div className="tb-insert-list">
              {CODE_LANGUAGE_OPTIONS.map((opt) => {
                const desc =
                  opt.value === 'python'
                    ? 'Evidenziazione Python (.py)'
                    : opt.value === 'c'
                      ? 'Evidenziazione linguaggio C (.c / .h)'
                      : opt.value === 'cpp'
                        ? 'Evidenziazione C++ (.cpp / STL)'
                        : opt.value === 'sql'
                          ? 'Evidenziazione query SQL (.sql)'
                          : 'Monospace Inconsolata senza colori';
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitem"
                    className="tb-insert-item"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      insertCodeBoxIntoEditor(editor, opt.value as CodeLanguage);
                      handleClose();
                      onApplied?.();
                    }}
                  >
                    <span className="tb-insert-icon">
                      <Code2 size={14} />
                    </span>
                    <span className="tb-insert-text">
                      <span className="tb-insert-label">{opt.label}</span>
                      <span className="tb-insert-desc">{desc}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : subView === 'table' ? (
          <div className="tb-insert-sub">
            <button
              type="button"
              className="tb-insert-back"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSubView('main')}
            >
              <ArrowLeft size={13} />
              <span>
                Inserisci tabella ({hoverRows} × {hoverCols})
              </span>
            </button>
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
        ) : (
          <div className="tb-insert-sub">
            <button
              type="button"
              className="tb-insert-back"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSubView('main')}
            >
              <ArrowLeft size={13} />
              <span>Simboli e frecce</span>
            </button>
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
      </ToolbarPopover>
    </div>
  );
};
