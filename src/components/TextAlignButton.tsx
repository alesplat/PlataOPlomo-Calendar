import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  Check,
  ChevronDown,
} from 'lucide-react';
import type { TextAlignment } from '../extensions/TextAlign';
import type { CellVerticalAlign } from '../extensions/ResizableTable';
import { hasMultiSelection, setTextAlignAcrossSelections } from '../extensions/editorExtensions';

interface TextAlignButtonProps {
  editor: Editor | null;
  iconSize?: number;
  onApplied?: () => void;
}

function getActiveCellVerticalAlign(editor: Editor | null): CellVerticalAlign {
  if (!editor || editor.isDestroyed) return 'top';
  const cellAttrs = editor.getAttributes('tableCell');
  if (cellAttrs?.verticalAlign === 'middle' || cellAttrs?.verticalAlign === 'bottom') {
    return cellAttrs.verticalAlign;
  }
  const headerAttrs = editor.getAttributes('tableHeader');
  if (headerAttrs?.verticalAlign === 'middle' || headerAttrs?.verticalAlign === 'bottom') {
    return headerAttrs.verticalAlign;
  }
  return 'top';
}

export const TextAlignButton: React.FC<TextAlignButtonProps> = ({
  editor,
  iconSize = 14,
  onApplied,
}) => {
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

  const ready = Boolean(editor && !editor.isDestroyed);
  const activeAlign: TextAlignment = ready
    ? ((editor!.getAttributes('paragraph')?.textAlign as TextAlignment) || 'left')
    : 'left';
  const isInTable = ready && editor!.isActive('table');
  const activeVAlign = isInTable ? getActiveCellVerticalAlign(editor) : 'top';

  const toggleMenu = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next && wrapRef.current) {
        const rect = wrapRef.current.getBoundingClientRect();
        setAlignRight(rect.left + 210 > window.innerWidth - 12);
      }
      return next;
    });
  };

  const applyHorizontal = (alignment: TextAlignment) => {
    if (!editor || editor.isDestroyed) return;
    if (hasMultiSelection(editor)) {
      setTextAlignAcrossSelections(editor, alignment);
    } else {
      editor.chain().focus().setTextAlign(alignment).run();
    }
    setOpen(false);
    onApplied?.();
  };

  const applyVertical = (vAlign: CellVerticalAlign) => {
    if (!editor || editor.isDestroyed) return;
    editor.chain().focus().setCellAttribute('verticalAlign', vAlign).run();
    setOpen(false);
    onApplied?.();
  };

  const ActiveIcon =
    activeAlign === 'center' ? AlignCenter : activeAlign === 'right' ? AlignRight : AlignLeft;

  return (
    <div ref={wrapRef} className="m3-dropdown-anchor">
      <button
        type="button"
        className={`tb-btn tb-align-trigger ${
          open || activeAlign !== 'left' || (isInTable && activeVAlign !== 'top') ? 'active' : ''
        }`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggleMenu}
        title={
          isInTable
            ? 'Allineamento testo e allineamento verticale cella'
            : 'Allineamento testo (sinistra, centro, destra)'
        }
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <ActiveIcon size={iconSize} />
        <ChevronDown size={10} style={{ opacity: 0.7, marginLeft: 1 }} />
      </button>

      {open && (
        <div
          className={`m3-dropdown-menu align-picker-menu ${alignRight ? 'right-aligned' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="m3-dropdown-header">Allineamento testo</div>
          <div className="m3-dropdown-list">
            <button
              type="button"
              className={`m3-dropdown-item ${activeAlign === 'left' ? 'active' : ''}`}
              onClick={() => applyHorizontal('left')}
            >
              <span className="m3-dropdown-item-main">
                <AlignLeft size={13} />
                <span>Sinistra</span>
              </span>
              {activeAlign === 'left' && <Check size={12} />}
            </button>
            <button
              type="button"
              className={`m3-dropdown-item ${activeAlign === 'center' ? 'active' : ''}`}
              onClick={() => applyHorizontal('center')}
            >
              <span className="m3-dropdown-item-main">
                <AlignCenter size={13} />
                <span>Centro</span>
              </span>
              {activeAlign === 'center' && <Check size={12} />}
            </button>
            <button
              type="button"
              className={`m3-dropdown-item ${activeAlign === 'right' ? 'active' : ''}`}
              onClick={() => applyHorizontal('right')}
            >
              <span className="m3-dropdown-item-main">
                <AlignRight size={13} />
                <span>Destra</span>
              </span>
              {activeAlign === 'right' && <Check size={12} />}
            </button>
          </div>

          {isInTable && (
            <>
              <div className="sync-copies-divider" />
              <div className="m3-dropdown-header">Verticale nella cella</div>
              <div className="m3-dropdown-list">
                <button
                  type="button"
                  className={`m3-dropdown-item ${activeVAlign === 'top' ? 'active' : ''}`}
                  onClick={() => applyVertical('top')}
                >
                  <span className="m3-dropdown-item-main">
                    <AlignVerticalJustifyStart size={13} />
                    <span>In alto</span>
                  </span>
                  {activeVAlign === 'top' && <Check size={12} />}
                </button>
                <button
                  type="button"
                  className={`m3-dropdown-item ${activeVAlign === 'middle' ? 'active' : ''}`}
                  onClick={() => applyVertical('middle')}
                >
                  <span className="m3-dropdown-item-main">
                    <AlignVerticalJustifyCenter size={13} />
                    <span>Al centro</span>
                  </span>
                  {activeVAlign === 'middle' && <Check size={12} />}
                </button>
                <button
                  type="button"
                  className={`m3-dropdown-item ${activeVAlign === 'bottom' ? 'active' : ''}`}
                  onClick={() => applyVertical('bottom')}
                >
                  <span className="m3-dropdown-item-main">
                    <AlignVerticalJustifyEnd size={13} />
                    <span>In basso</span>
                  </span>
                  {activeVAlign === 'bottom' && <Check size={12} />}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
