import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import {
  AlignCenter,
  AlignHorizontalDistributeCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalDistributeCenter,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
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
export type CellVerticalAlign = 'top' | 'middle' | 'bottom';

const MIN_TABLE_WIDTH = 180;
const MIN_TABLE_HEIGHT = 60;
const MIN_COL_PCT = 7;
const MIN_ROW_HEIGHT = 28;

type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

function equalColWidths(count: number): number[] {
  if (count <= 0) return [];
  const pct = 100 / count;
  return Array.from({ length: count }, () => pct);
}

function normalizeColWidths(raw: number[] | null | undefined, colCount: number): number[] {
  if (colCount <= 0) return [];
  if (!Array.isArray(raw) || raw.length !== colCount) {
    return equalColWidths(colCount);
  }
  const clean = raw.map((v) => (Number.isFinite(v) && v > 0 ? v : 100 / colCount));
  const sum = clean.reduce((a, b) => a + b, 0);
  if (sum <= 0) return equalColWidths(colCount);
  return clean.map((v) => (v / sum) * 100);
}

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
  const storedColWidths = Array.isArray(node.attrs.colWidths)
    ? (node.attrs.colWidths as number[])
    : null;
  const align = (node.attrs.align as TableAlign) || 'left';
  const storedX = typeof node.attrs.x === 'number' ? node.attrs.x : 0;
  const storedY = typeof node.attrs.y === 'number' ? node.attrs.y : 0;

  const colCount = useMemo(() => {
    let maxCols = 0;
    node.forEach((row) => {
      let c = 0;
      row.forEach((cell) => {
        const span = typeof cell.attrs.colspan === 'number' ? cell.attrs.colspan : 1;
        c += span;
      });
      if (c > maxCols) maxCols = c;
    });
    return Math.max(1, maxCols);
  }, [node]);

  const rowCount = node.childCount;

  const frameRef = useRef<HTMLDivElement | null>(null);
  const tableWrapperRef = useRef<HTMLDivElement | null>(null);

  const [liveWidth, setLiveWidth] = useState<number | null>(storedWidth);
  const [liveHeight, setLiveHeight] = useState<number | null>(storedHeight);
  const [liveColWidths, setLiveColWidths] = useState<number[]>(() =>
    normalizeColWidths(storedColWidths, colCount)
  );
  const [rowDividerYs, setRowDividerYs] = useState<number[]>([]);
  const [livePos, setLivePos] = useState<{ x: number; y: number }>({ x: storedX, y: storedY });
  const [isResizing, setIsResizing] = useState(false);
  const [isResizingInner, setIsResizingInner] = useState(false);
  const [isMovingFree, setIsMovingFree] = useState(false);
  const [isFocusedInside, setIsFocusedInside] = useState(false);

  useEffect(() => {
    if (!isResizing) {
      setLiveWidth(storedWidth);
      setLiveHeight(storedHeight);
    }
  }, [storedWidth, storedHeight, isResizing]);

  useEffect(() => {
    if (!isResizingInner) {
      setLiveColWidths(normalizeColWidths(storedColWidths, colCount));
    }
  }, [storedColWidths, colCount, isResizingInner]);

  useEffect(() => {
    if (!isMovingFree && !isResizing) {
      setLivePos({ x: storedX, y: storedY });
    }
  }, [storedX, storedY, isMovingFree, isResizing]);

  // Sync <colgroup> directly onto the real <table> element so columns always fill 100% of table width
  useLayoutEffect(() => {
    const wrapper = tableWrapperRef.current;
    if (!wrapper) return;
    const tableEl = wrapper.querySelector('table');
    if (!tableEl) return;

    let colgroup = tableEl.querySelector<HTMLTableColElement>('colgroup[data-giorno-colgroup="true"]');
    if (!colgroup) {
      colgroup = document.createElement('colgroup');
      colgroup.setAttribute('data-giorno-colgroup', 'true');
      tableEl.insertBefore(colgroup, tableEl.firstChild);
    }

    const widths = normalizeColWidths(liveColWidths, colCount);
    while (colgroup.children.length > widths.length) {
      colgroup.removeChild(colgroup.lastChild!);
    }
    while (colgroup.children.length < widths.length) {
      colgroup.appendChild(document.createElement('col'));
    }
    widths.forEach((pct, idx) => {
      const colEl = colgroup!.children[idx] as HTMLElement;
      colEl.style.width = `${pct.toFixed(3)}%`;
    });
  }, [liveColWidths, colCount]);

  // Measure live row bottom offsets for interactive row-height resize handles
  const measureRowDividers = useCallback(() => {
    const wrapper = tableWrapperRef.current;
    if (!wrapper) return;
    const rows = Array.from(wrapper.querySelectorAll<HTMLTableRowElement>('tbody > tr'));
    if (rows.length === 0) {
      setRowDividerYs([]);
      return;
    }
    const wrapperRect = wrapper.getBoundingClientRect();
    const ys = rows.map((tr) => {
      const r = tr.getBoundingClientRect();
      return Math.round(r.bottom - wrapperRect.top);
    });
    setRowDividerYs((prev) =>
      prev.length === ys.length && prev.every((v, i) => Math.abs(v - ys[i]) <= 1) ? prev : ys
    );
  }, []);

  useEffect(() => {
    const wrapper = tableWrapperRef.current;
    if (!wrapper) return;
    const raf = requestAnimationFrame(measureRowDividers);
    const ro = new ResizeObserver(() => measureRowDividers());
    ro.observe(wrapper);
    const tableEl = wrapper.querySelector('table');
    if (tableEl) ro.observe(tableEl);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [measureRowDividers, rowCount, colCount, liveWidth, liveHeight, liveColWidths, node.textContent]);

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
  }, [align, livePos.x, livePos.y, liveWidth, liveHeight, rowCount]);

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
    if (isResizing || isResizingInner || e.button !== 0) return;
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

  // Drag vertical divider between column `colIdx` and `colIdx + 1`
  const startColResize = (colIdx: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const wrapper = tableWrapperRef.current;
    if (!wrapper) return;
    const tableWidth = wrapper.getBoundingClientRect().width;
    if (tableWidth <= 0) return;

    const startClientX = e.clientX;
    const startWidths = normalizeColWidths(liveColWidths, colCount);
    const pairSum = startWidths[colIdx] + startWidths[colIdx + 1];
    const minPct = Math.min(MIN_COL_PCT, pairSum / 3);

    setIsResizingInner(true);
    let latestWidths = [...startWidths];

    const onMove = (ev: PointerEvent) => {
      const deltaPct = ((ev.clientX - startClientX) / tableWidth) * 100;
      const nextLeft = Math.max(minPct, Math.min(pairSum - minPct, startWidths[colIdx] + deltaPct));
      const nextRight = pairSum - nextLeft;
      latestWidths = [...startWidths];
      latestWidths[colIdx] = Number(nextLeft.toFixed(2));
      latestWidths[colIdx + 1] = Number(nextRight.toFixed(2));
      setLiveColWidths(latestWidths);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setIsResizingInner(false);
      updateAttributes({ colWidths: latestWidths });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Drag horizontal divider at the bottom of row `rowIdx`
  const startRowResize = (rowIdx: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const wrapper = tableWrapperRef.current;
    if (!wrapper) return;
    const rows = Array.from(wrapper.querySelectorAll<HTMLTableRowElement>('tbody > tr'));
    const rowEl = rows[rowIdx];
    if (!rowEl) return;

    const startClientY = e.clientY;
    const startHeight = Math.round(rowEl.getBoundingClientRect().height);
    setIsResizingInner(true);
    let latestHeight = startHeight;

    const onMove = (ev: PointerEvent) => {
      latestHeight = Math.round(Math.max(MIN_ROW_HEIGHT, startHeight + (ev.clientY - startClientY)));
      rowEl.style.height = `${latestHeight}px`;
      measureRowDividers();
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setIsResizingInner(false);

      if (!editor.isDestroyed && typeof getPos === 'function') {
        const tablePos = getPos();
        if (typeof tablePos === 'number') {
          let rowOffset = tablePos + 1;
          for (let i = 0; i < node.childCount; i++) {
            const child = node.child(i);
            if (i === rowIdx) {
              const tr = editor.state.tr.setNodeMarkup(rowOffset, undefined, {
                ...child.attrs,
                height: latestHeight,
              });
              editor.view.dispatch(tr);
              break;
            }
            rowOffset += child.nodeSize;
          }
        }
      }
      requestAnimationFrame(measureRowDividers);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Equalize all column widths across current table width
  const handleEqualizeColumns = () => {
    const eq = equalColWidths(colCount);
    setLiveColWidths(eq);
    updateAttributes({ colWidths: null });
  };

  // Equalize all row heights cleanly (distributes fixed table height if set, or resets to balanced auto height)
  const handleEqualizeRows = () => {
    if (editor.isDestroyed || typeof getPos !== 'function') return;
    const tablePos = getPos();
    if (typeof tablePos !== 'number') return;

    const targetRowHeight =
      liveHeight && rowCount > 0 ? Math.max(MIN_ROW_HEIGHT, Math.round(liveHeight / rowCount)) : null;

    let tr = editor.state.tr;
    let rowOffset = tablePos + 1;
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      tr = tr.setNodeMarkup(rowOffset, undefined, {
        ...child.attrs,
        height: targetRowHeight,
      });
      rowOffset += child.nodeSize;
    }
    editor.view.dispatch(tr);
    requestAnimationFrame(measureRowDividers);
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
  const showControls = selected || isFocusedInside || isResizing || isResizingInner || isMovingFree;
  const activeAlignBtn = (target: TableAlign) =>
    `note-img-tb-btn ${align === target ? 'active' : ''}`;

  const { placement: toolbarPlacement, recalc: recalcToolbar } = useFloatingToolbarPlacement(
    frameRef,
    showControls,
    490,
    [align, livePos.x, livePos.y, liveWidth, liveHeight, rowCount]
  );

  // Cumulative percentages for column resize handles
  const colDividerLefts = useMemo(() => {
    const widths = normalizeColWidths(liveColWidths, colCount);
    const out: number[] = [];
    let acc = 0;
    for (let i = 0; i < widths.length - 1; i++) {
      acc += widths[i];
      out.push(acc);
    }
    return out;
  }, [liveColWidths, colCount]);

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
    width: liveWidth
      ? `${liveWidth}px`
      : align === 'float-left' || align === 'float-right'
        ? '55%'
        : '100%',
    maxWidth: '100%',
  };

  return (
    <NodeViewWrapper
      className={`note-table-node align-${align} ${showControls ? 'is-selected' : ''} ${
        isResizing || isResizingInner ? 'is-resizing' : ''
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

        {/* Floating toolbar at table height (positioning + row/col/equalize/delete controls) */}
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
            className="note-img-tb-btn"
            title="Rendi tutte le colonne della stessa larghezza"
            onClick={handleEqualizeColumns}
          >
            <AlignHorizontalDistributeCenter size={12} />
          </button>
          <button
            type="button"
            className="note-img-tb-btn"
            title="Rendi tutte le righe della stessa altezza"
            onClick={handleEqualizeRows}
          >
            <AlignVerticalDistributeCenter size={12} />
          </button>

          <span className="note-img-tb-sep" />

          <button
            type="button"
            className={`note-img-tb-btn ${
              isFocusedInside &&
              (editor.getAttributes('tableCell')?.verticalAlign ||
                editor.getAttributes('tableHeader')?.verticalAlign ||
                'top') === 'top'
                ? 'active'
                : ''
            }`}
            title="Allinea testo in alto nella cella"
            onClick={() =>
              runTableCommand(() =>
                editor.chain().focus().setCellAttribute('verticalAlign', 'top').run()
              )
            }
          >
            <AlignVerticalJustifyStart size={12} />
          </button>
          <button
            type="button"
            className={`note-img-tb-btn ${
              isFocusedInside &&
              (editor.getAttributes('tableCell')?.verticalAlign === 'middle' ||
                editor.getAttributes('tableHeader')?.verticalAlign === 'middle')
                ? 'active'
                : ''
            }`}
            title="Allinea testo al centro verticalmente nella cella"
            onClick={() =>
              runTableCommand(() =>
                editor.chain().focus().setCellAttribute('verticalAlign', 'middle').run()
              )
            }
          >
            <AlignVerticalJustifyCenter size={12} />
          </button>
          <button
            type="button"
            className={`note-img-tb-btn ${
              isFocusedInside &&
              (editor.getAttributes('tableCell')?.verticalAlign === 'bottom' ||
                editor.getAttributes('tableHeader')?.verticalAlign === 'bottom')
                ? 'active'
                : ''
            }`}
            title="Allinea testo in basso nella cella"
            onClick={() =>
              runTableCommand(() =>
                editor.chain().focus().setCellAttribute('verticalAlign', 'bottom').run()
              )
            }
          >
            <AlignVerticalJustifyEnd size={12} />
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

        {/* Editable full-width table + interactive column & row resize dividers */}
        <div className="tableWrapper note-table-inner" ref={tableWrapperRef}>
          <NodeViewContent
            as="table"
            className="note-table-el"
            style={liveHeight ? { minHeight: `${liveHeight}px` } : undefined}
          />

          {/* Interactive column width resize dividers */}
          {colDividerLefts.map((leftPct, idx) => (
            <div
              key={`col-resizer-${idx}`}
              className="note-table-col-resizer"
              contentEditable={false}
              style={{ left: `${leftPct}%` }}
              title="Trascina per regolare la larghezza della colonna"
              onPointerDown={(e) => startColResize(idx, e)}
            />
          ))}

          {/* Interactive row height resize dividers */}
          {rowDividerYs.map((topPx, rIdx) => (
            <div
              key={`row-resizer-${rIdx}`}
              className="note-table-row-resizer"
              contentEditable={false}
              style={{ top: `${topPx}px` }}
              title="Trascina per regolare l'altezza della riga"
              onPointerDown={(e) => startRowResize(rIdx, e)}
            />
          ))}
        </div>

        {/* 8-direction outer table resize handles */}
        {showControls && (
          <>
            <div
              className="note-image-resize-handle handle-left"
              contentEditable={false}
              title="Trascina per ridimensionare la tabella"
              onPointerDown={(e) => startResize('w', e)}
            />
            <div
              className="note-image-resize-handle handle-right"
              contentEditable={false}
              title="Trascina per ridimensionare la tabella"
              onPointerDown={(e) => startResize('e', e)}
            />
            <div
              className="note-textbox-resize-v handle-top"
              contentEditable={false}
              title="Trascina per ridimensionare la tabella in altezza"
              onPointerDown={(e) => startResize('n', e)}
            />
            <div
              className="note-textbox-resize-v handle-bottom"
              contentEditable={false}
              title="Trascina per ridimensionare la tabella in altezza"
              onPointerDown={(e) => startResize('s', e)}
            />
            <div
              className="note-image-resize-corner corner-tl"
              contentEditable={false}
              title="Trascina per ridimensionare la tabella"
              onPointerDown={(e) => startResize('nw', e)}
            />
            <div
              className="note-image-resize-corner corner-tr"
              contentEditable={false}
              title="Trascina per ridimensionare la tabella"
              onPointerDown={(e) => startResize('ne', e)}
            />
            <div
              className="note-image-resize-corner corner-bl"
              contentEditable={false}
              title="Trascina per ridimensionare la tabella"
              onPointerDown={(e) => startResize('sw', e)}
            />
            <div
              className="note-image-resize-corner corner-br"
              contentEditable={false}
              title="Trascina per ridimensionare la tabella"
              onPointerDown={(e) => startResize('se', e)}
            />
          </>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const ResizableTableRow = TableRow.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      height: {
        default: null,
        parseHTML: (el) => {
          const h = el.getAttribute('data-row-height') || el.style.height;
          if (!h) return null;
          const n = parseInt(h, 10);
          return Number.isNaN(n) || n <= 0 ? null : n;
        },
        renderHTML: (attrs) =>
          typeof attrs.height === 'number' && attrs.height > 0
            ? { 'data-row-height': String(attrs.height), style: `height: ${attrs.height}px` }
            : {},
      },
    };
  },
});

const verticalAlignAttr = {
  default: 'top' as CellVerticalAlign,
  parseHTML: (el: HTMLElement) => {
    const v = el.getAttribute('data-valign') || el.style.verticalAlign;
    if (v === 'middle' || v === 'bottom' || v === 'top') return v;
    return 'top';
  },
  renderHTML: (attrs: Record<string, unknown>) => {
    const v = attrs.verticalAlign;
    if (v === 'middle' || v === 'bottom') {
      return { 'data-valign': v, style: `vertical-align: ${v}` };
    }
    return {};
  },
};

export const ResizableTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      verticalAlign: verticalAlignAttr,
    };
  },
});

export const ResizableTableHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      verticalAlign: verticalAlignAttr,
    };
  },
});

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
      colWidths: {
        default: null,
        parseHTML: (el) => {
          const raw = el.getAttribute('data-col-widths');
          if (!raw) return null;
          const parsed = raw
            .split(',')
            .map((s) => parseFloat(s.trim()))
            .filter((n) => Number.isFinite(n) && n > 0);
          return parsed.length > 0 ? parsed : null;
        },
        renderHTML: (attrs) =>
          Array.isArray(attrs.colWidths) && attrs.colWidths.length > 0
            ? {
                'data-col-widths': (attrs.colWidths as number[])
                  .map((n) => Number(n).toFixed(2))
                  .join(','),
              }
            : {},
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
    return ReactNodeViewRenderer(ResizableTableNodeView, {
      contentDOMElementTag: 'tbody',
    });
  },
});
