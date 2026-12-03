import React, { useEffect, useRef, useState } from 'react';
import Table from '@tiptap/extension-table';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Columns3,
  GripHorizontal,
  Move,
  PanelLeft,
  PanelRight,
  Rows3,
  Table2,
  Trash2,
} from 'lucide-react';
import {
  getPositioningContainer,
  syncEditorMinHeightForFreeImages,
  useFloatingToolbarPlacement,
  type ImageAlign,
} from './ResizableImage';

export type TableAlign = ImageAlign;

const MIN_TABLE_WIDTH = 180;
const MIN_TABLE_HEIGHT = 60;

type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const ResizableTableNodeView: React.FC<NodeViewProps> = ({
  node,
  selected,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
}) => {
  const storedWidth = typeof node.attrs.width === 'number' ? node.attrs.width : null;
  const storedHeight = typeof node.attrs.height === 'number' ? node.attrs.height : null;
  const align = (node.attrs.align as TableAlign) || 'left';
  const storedX = typeof node.attrs.x === 'number' ? node.attrs.x : 0;
  const storedY = typeof node.attrs.y === 'number' ? node.attrs.y : 0;

  const frameRef = useRef<HTMLDivElement | null>(null);

  const [liveWidth, setLiveWidth] = useState<number | null>(storedWidth);
  const [liveHeight, setLiveHeight] = useState<number | null>(storedHeight);
  const [livePos, setLivePos] = useState<{ x: number; y: number }>({ x: storedX, y: storedY });
  const [isResizing, setIsResizing] = useState(false);
  const [isMovingFree, setIsMovingFree] = useState(false);
  const [isFocusedInside, setIsFocusedInside] = useState(false);

  useEffect(() => {
    if (!isResizing) {
      setLiveWidth(storedWidth);
      setLiveHeight(storedHeight);
    }
  }, [storedWidth, storedHeight, isResizing]);

  useEffect(() => {
    if (!isMovingFree && !isResizing) {
      setLivePos({ x: storedX, y: storedY });
    }
  }, [storedX, storedY, isMovingFree, isResizing]);

  // Track whether editor selection is currently inside this table
  useEffect(() => {
    const updateFocus = () => {
      if (editor.isDestroyed || typeof getPos !== 'function') {
        setIsFocusedInside(false);
        return;
      }
      const pos = getPos();
      if (typeof pos !== 'number') {
        setIsFocusedInside(false);
        return;
      }
      const { from, to } = editor.state.selection;
      const end = pos + node.nodeSize;
      setIsFocusedInside(from >= pos && to <= end);
    };
    const handleBlur = () => setIsFocusedInside(false);
    updateFocus();
    editor.on('selectionUpdate', updateFocus);
    editor.on('focus', updateFocus);
    editor.on('blur', handleBlur);
    return () => {
      editor.off('selectionUpdate', updateFocus);
      editor.off('focus', updateFocus);
      editor.off('blur', handleBlur);
    };
  }, [editor, getPos, node.nodeSize]);

  // Keep parent container tall enough for freely positioned tables
  useEffect(() => {
    const containerEl = getPositioningContainer(frameRef.current);
    const raf = requestAnimationFrame(() => syncEditorMinHeightForFreeImages(containerEl));
    return () => {
      cancelAnimationFrame(raf);
      requestAnimationFrame(() => syncEditorMinHeightForFreeImages(containerEl));
    };
  }, [align, livePos.x, livePos.y, liveWidth, liveHeight, node.childCount]);

  const getContainerInnerWidth = (containerEl: HTMLElement): number => {
    const style = window.getComputedStyle(containerEl);
    const padL = parseFloat(style.paddingLeft) || 0;
    const padR = parseFloat(style.paddingRight) || 0;
    return Math.max(MIN_TABLE_WIDTH, Math.floor(containerEl.clientWidth - padL - padR));
  };

  const enableFreePosition = () => {
    const frameEl = frameRef.current;
    const containerEl = getPositioningContainer(frameEl);
    if (!frameEl || !containerEl) {
      updateAttributes({ align: 'free', x: 0, y: 0 });
      return;
    }
    const frameRect = frameEl.getBoundingClientRect();
    const containerRect = containerEl.getBoundingClientRect();
    const innerW = getContainerInnerWidth(containerEl);
    const curW = Math.min(innerW, Math.max(MIN_TABLE_WIDTH, Math.round(frameRect.width)));
    const curX = Math.max(
      0,
      Math.min(innerW - curW, Math.round(frameRect.left - containerRect.left))
    );
    const curY = Math.max(0, Math.round(frameRect.top - containerRect.top));
    setLivePos({ x: curX, y: curY });
    setLiveWidth(curW);
    updateAttributes({ align: 'free', x: curX, y: curY, width: curW });
  };

  const startBorderOrFreeMove = (e: React.PointerEvent<HTMLElement>) => {
    if (isResizing || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const frameEl = frameRef.current;
    const containerEl = getPositioningContainer(frameEl);
    if (!frameEl || !containerEl) return;

    const frameRect = frameEl.getBoundingClientRect();
    const containerRect = containerEl.getBoundingClientRect();
    const innerW = getContainerInnerWidth(containerEl);
    const clampedW = Math.min(innerW, Math.max(MIN_TABLE_WIDTH, Math.round(frameRect.width)));

    const initX =
      align === 'free'
        ? Math.max(0, Math.min(innerW - clampedW, livePos.x))
        : Math.max(0, Math.min(innerW - clampedW, Math.round(frameRect.left - containerRect.left)));
    const initY =
      align === 'free'
        ? Math.max(0, livePos.y)
        : Math.max(0, Math.round(frameRect.top - containerRect.top));

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const maxX = Math.max(0, innerW - clampedW);

    let moved = align === 'free';
    let latestX = initX;
    let latestY = initY;

    if (align === 'free') {
      setIsMovingFree(true);
    }

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      if (!moved) {
        if (Math.hypot(dx, dy) < 4) return;
        moved = true;
        setIsMovingFree(true);
        setLiveWidth(clampedW);
        setLivePos({ x: initX, y: initY });
        updateAttributes({ align: 'free', x: initX, y: initY, width: clampedW });
      }
      latestX = Math.round(Math.min(maxX, Math.max(0, initX + dx)));
      latestY = Math.round(Math.max(0, initY + dy));
      setLivePos({ x: latestX, y: latestY });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setIsMovingFree(false);
      if (moved) {
        updateAttributes({ align: 'free', x: latestX, y: latestY, width: clampedW });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startResize = (dir: ResizeDirection, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const frameEl = frameRef.current;
    const containerEl = getPositioningContainer(frameEl);
    if (!frameEl) return;

    const rect = frameEl.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const initW = Math.round(rect.width);
    const initH = Math.round(rect.height);
    const initX = livePos.x;
    const initY = livePos.y;
    const innerW = containerEl ? getContainerInnerWidth(containerEl) : 800;

    const resizeE = dir.includes('e');
    const resizeW = dir.includes('w');
    const resizeS = dir.includes('s');
    const resizeN = dir.includes('n');

    setIsResizing(true);
    let latestW = initW;
    let latestH: number | null = liveHeight;
    let latestX = initX;
    let latestY = initY;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;

      if (resizeE) {
        const maxW = align === 'free' ? Math.max(MIN_TABLE_WIDTH, innerW - initX) : innerW;
        latestW = Math.round(Math.min(maxW, Math.max(MIN_TABLE_WIDTH, initW + dx)));
        setLiveWidth(latestW);
      } else if (resizeW) {
        if (align === 'free') {
          const rightEdge = initX + initW;
          const nextX = Math.round(
            Math.max(0, Math.min(rightEdge - MIN_TABLE_WIDTH, initX + dx))
          );
          latestX = nextX;
          latestW = Math.round(Math.min(innerW - nextX, rightEdge - nextX));
          setLivePos((p) => ({ ...p, x: latestX }));
          setLiveWidth(latestW);
        } else {
          latestW = Math.round(Math.min(innerW, Math.max(MIN_TABLE_WIDTH, initW - dx)));
          setLiveWidth(latestW);
        }
      }

      if (resizeS) {
        latestH = Math.round(Math.max(MIN_TABLE_HEIGHT, initH + dy));
        setLiveHeight(latestH);
      } else if (resizeN) {
        if (align === 'free') {
          const bottomEdge = initY + initH;
          const nextY = Math.round(
            Math.max(0, Math.min(bottomEdge - MIN_TABLE_HEIGHT, initY + dy))
          );
          latestY = nextY;
          latestH = Math.round(Math.max(MIN_TABLE_HEIGHT, bottomEdge - nextY));
          setLivePos((p) => ({ ...p, y: latestY }));
          setLiveHeight(latestH);
        } else {
          latestH = Math.round(Math.max(MIN_TABLE_HEIGHT, initH - dy));
          setLiveHeight(latestH);
        }
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setIsResizing(false);
      const attrs: Record<string, unknown> = { width: latestW };
      if (resizeS || resizeN) attrs.height = latestH;
      if (align === 'free') {
        attrs.x = latestX;
        attrs.y = latestY;
      }
      updateAttributes(attrs);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Ensure cursor is inside this table before running a ProseMirror table command
  const runTableCommand = (action: () => void) => {
    if (editor.isDestroyed) return;
    if (!isFocusedInside && typeof getPos === 'function') {
      const pos = getPos();
      if (typeof pos === 'number') {
        const innerPos = Math.min(pos + 3, editor.state.doc.content.size);
        editor.view.dispatch(
          editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(innerPos)))
        );
      }
    }
    action();
  };

  const hasHeaderRow = (() => {
    const firstRow = node.firstChild;
    if (!firstRow || firstRow.childCount === 0) return false;
    for (let i = 0; i < firstRow.childCount; i++) {
      if (firstRow.child(i).type.name === 'tableHeader') return true;
    }
    return false;
  })();

  const isFree = align === 'free';
  const showControls = selected || isFocusedInside || isResizing || isMovingFree;
  const activeAlignBtn = (target: TableAlign) =>
    `note-img-tb-btn ${align === target ? 'active' : ''}`;

  const { placement: toolbarPlacement, recalc: recalcToolbar } = useFloatingToolbarPlacement(
    frameRef,
    showControls,
    430,
    [align, livePos.x, livePos.y, liveWidth, liveHeight, node.childCount]
  );

  const wrapperStyle: React.CSSProperties | undefined = isFree
    ? {
        position: 'absolute',
        left: `${livePos.x}px`,
        top: `${livePos.y}px`,
        maxWidth: `calc(100% - ${livePos.x}px)`,
        zIndex: isMovingFree || showControls ? 16 : 6,
      }
    : undefined;

  const frameStyle: React.CSSProperties = {
    width: liveWidth ? `${liveWidth}px` : align === 'float-left' || align === 'float-right' ? '55%' : '100%',
    maxWidth: '100%',
  };

  return (
    <NodeViewWrapper
      className={`note-table-node align-${align} ${showControls ? 'is-selected' : ''} ${
        isResizing ? 'is-resizing' : ''
      } ${isMovingFree ? 'is-moving-free' : ''}`}
      style={wrapperStyle}
      data-align={align}
    >
      <div
        ref={frameRef}
        className="note-table-frame"
        style={frameStyle}
        onMouseEnter={recalcToolbar}
      >
        {/* Invisible border grab zones to drag/reposition the table freely */}
        <div
          className="note-textbox-border-grab border-top"
          contentEditable={false}
          title="Trascina la tabella"
          onPointerDown={startBorderOrFreeMove}
        />
        <div
          className="note-textbox-border-grab border-bottom"
          contentEditable={false}
          title="Trascina la tabella"
          onPointerDown={startBorderOrFreeMove}
        />
        <div
          className="note-textbox-border-grab border-left"
          contentEditable={false}
          title="Trascina la tabella"
          onPointerDown={startBorderOrFreeMove}
        />
        <div
          className="note-textbox-border-grab border-right"
          contentEditable={false}
          title="Trascina la tabella"
          onPointerDown={startBorderOrFreeMove}
        />

        {/* Floating toolbar at table height (positioning + table editing controls) */}
        <div
          className={`note-table-toolbar note-image-toolbar ${showControls ? 'visible' : ''} ${
            toolbarPlacement.below ? 'toolbar-below' : ''
          } toolbar-align-${toolbarPlacement.align}`}
          contentEditable={false}
          onMouseDown={(e) => e.preventDefault()}
        >
          <span
            className="note-img-drag-grip"
            title="Trascina la tabella ovunque nella nota"
            onPointerDown={startBorderOrFreeMove}
          >
            <GripHorizontal size={13} />
          </span>

          <span className="note-img-tb-sep" />

          <button
            type="button"
            className={activeAlignBtn('left')}
            title="Allinea a sinistra"
            onClick={() => updateAttributes({ align: 'left', x: null, y: null })}
          >
            <AlignLeft size={12} />
          </button>
          <button
            type="button"
            className={activeAlignBtn('center')}
            title="Centra"
            onClick={() => updateAttributes({ align: 'center', x: null, y: null })}
          >
            <AlignCenter size={12} />
          </button>
          <button
            type="button"
            className={activeAlignBtn('right')}
            title="Allinea a destra"
            onClick={() => updateAttributes({ align: 'right', x: null, y: null })}
          >
            <AlignRight size={12} />
          </button>
          <button
            type="button"
            className={activeAlignBtn('float-left')}
            title="Affianca a sinistra (il testo scorre a destra)"
            onClick={() => updateAttributes({ align: 'float-left', x: null, y: null })}
          >
            <PanelLeft size={12} />
          </button>
          <button
            type="button"
            className={activeAlignBtn('float-right')}
            title="Affianca a destra (il testo scorre a sinistra)"
            onClick={() => updateAttributes({ align: 'float-right', x: null, y: null })}
          >
            <PanelRight size={12} />
          </button>
          <button
            type="button"
            className={activeAlignBtn('free')}
            title="Posizione libera: trascina la tabella ovunque nella nota"
            onClick={() => {
              if (!isFree) enableFreePosition();
            }}
          >
            <Move size={12} />
          </button>

          <span className="note-img-tb-sep" />

          <button
            type="button"
            className="note-img-tb-btn"
            title="Aggiungi riga sopra"
            onClick={() => runTableCommand(() => editor.chain().focus().addRowBefore().run())}
          >
            <ArrowUpToLine size={12} />
          </button>
          <button
            type="button"
            className="note-img-tb-btn"
            title="Aggiungi riga sotto"
            onClick={() => runTableCommand(() => editor.chain().focus().addRowAfter().run())}
          >
            <ArrowDownToLine size={12} />
          </button>
          <button
            type="button"
            className="note-img-tb-btn"
            title="Aggiungi colonna a sinistra"
            onClick={() => runTableCommand(() => editor.chain().focus().addColumnBefore().run())}
          >
            <ArrowLeftToLine size={12} />
          </button>
          <button
            type="button"
            className="note-img-tb-btn"
            title="Aggiungi colonna a destra"
            onClick={() => runTableCommand(() => editor.chain().focus().addColumnAfter().run())}
          >
            <ArrowRightToLine size={12} />
          </button>
          <button
            type="button"
            className={`note-img-tb-btn ${hasHeaderRow ? 'active' : ''}`}
            title="Attiva/disattiva riga di intestazione"
            onClick={() => runTableCommand(() => editor.chain().focus().toggleHeaderRow().run())}
          >
            <Table2 size={12} />
          </button>

          <span className="note-img-tb-sep" />

          <button
            type="button"
            className="note-img-tb-btn danger"
            title="Elimina riga corrente"
            onClick={() => runTableCommand(() => editor.chain().focus().deleteRow().run())}
          >
            <Rows3 size={12} />
          </button>
          <button
            type="button"
            className="note-img-tb-btn danger"
            title="Elimina colonna corrente"
            onClick={() => runTableCommand(() => editor.chain().focus().deleteColumn().run())}
          >
            <Columns3 size={12} />
          </button>
          <button
            type="button"
            className="note-img-tb-btn danger"
            title="Elimina tabella"
            onClick={() => deleteNode()}
          >
            <Trash2 size={12} />
          </button>
        </div>

        {/* Editable table body */}
        <div className="tableWrapper">
          <table
            className="note-table-el"
            style={liveHeight ? { minHeight: `${liveHeight}px` } : undefined}
          >
            <NodeViewContent as="tbody" />
          </table>
        </div>

        {/* 8-direction resize handles */}
        {showControls && (
          <>
            <div
              className="note-image-resize-handle handle-left"
              contentEditable={false}
              title="Trascina per ridimensionare"
              onPointerDown={(e) => startResize('w', e)}
            />
            <div
              className="note-image-resize-handle handle-right"
              contentEditable={false}
              title="Trascina per ridimensionare"
              onPointerDown={(e) => startResize('e', e)}
            />
            <div
              className="note-textbox-resize-v handle-top"
              contentEditable={false}
              title="Trascina per ridimensionare in altezza"
              onPointerDown={(e) => startResize('n', e)}
            />
            <div
              className="note-textbox-resize-v handle-bottom"
              contentEditable={false}
              title="Trascina per ridimensionare in altezza"
              onPointerDown={(e) => startResize('s', e)}
            />
            <div
              className="note-image-resize-corner corner-tl"
              contentEditable={false}
              title="Trascina per ridimensionare"
              onPointerDown={(e) => startResize('nw', e)}
            />
            <div
              className="note-image-resize-corner corner-tr"
              contentEditable={false}
              title="Trascina per ridimensionare"
              onPointerDown={(e) => startResize('ne', e)}
            />
            <div
              className="note-image-resize-corner corner-bl"
              contentEditable={false}
              title="Trascina per ridimensionare"
              onPointerDown={(e) => startResize('sw', e)}
            />
            <div
              className="note-image-resize-corner corner-br"
              contentEditable={false}
              title="Trascina per ridimensionare"
              onPointerDown={(e) => startResize('se', e)}
            />
          </>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const ResizableTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (el) => {
          const w = el.getAttribute('data-width');
          if (!w) return null;
          const n = parseInt(w, 10);
          return Number.isNaN(n) ? null : n;
        },
        renderHTML: (attrs) => (attrs.width ? { 'data-width': String(attrs.width) } : {}),
      },
      height: {
        default: null,
        parseHTML: (el) => {
          const h = el.getAttribute('data-height');
          if (!h) return null;
          const n = parseInt(h, 10);
          return Number.isNaN(n) ? null : n;
        },
        renderHTML: (attrs) => (attrs.height ? { 'data-height': String(attrs.height) } : {}),
      },
      align: {
        default: 'left',
        parseHTML: (el) => (el.getAttribute('data-align') as TableAlign) || 'left',
        renderHTML: (attrs) => ({ 'data-align': attrs.align || 'left' }),
      },
      x: {
        default: null,
        parseHTML: (el) => {
          const v = el.getAttribute('data-x');
          if (v === null || v === '') return null;
          const n = parseFloat(v);
          return Number.isNaN(n) ? null : n;
        },
        renderHTML: (attrs) =>
          typeof attrs.x === 'number' ? { 'data-x': String(Math.round(attrs.x)) } : {},
      },
      y: {
        default: null,
        parseHTML: (el) => {
          const v = el.getAttribute('data-y');
          if (v === null || v === '') return null;
          const n = parseFloat(v);
          return Number.isNaN(n) ? null : n;
        },
        renderHTML: (attrs) =>
          typeof attrs.y === 'number' ? { 'data-y': String(Math.round(attrs.y)) } : {},
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(ResizableTableNodeView);
  },
});
