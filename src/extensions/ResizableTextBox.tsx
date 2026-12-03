import React, { useEffect, useRef, useState } from 'react';
import { Node, mergeAttributes, type Editor } from '@tiptap/core';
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
  GripHorizontal,
  Move,
  PanelLeft,
  PanelRight,
  Trash2,
} from 'lucide-react';
import { getPositioningContainer, type ImageAlign } from './ResizableImage';

export type TextBoxAlign = ImageAlign;

const DEFAULT_TEXTBOX_WIDTH = 280;
const MIN_TEXTBOX_WIDTH = 120;
const MIN_TEXTBOX_HEIGHT = 44;

type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export function insertTextBoxIntoEditor(editor: Editor | null): void {
  if (!editor || editor.isDestroyed) return;

  const { state } = editor;
  const tbType = state.schema.nodes.resizableTextBox;
  const pType = state.schema.nodes.paragraph;
  if (!tbType || !pType) return;

  const textBoxNode = tbType.create(
    {
      width: DEFAULT_TEXTBOX_WIDTH,
      height: null,
      align: 'left',
      x: null,
      y: null,
    },
    pType.create()
  );

  editor.chain().focus().insertContent(textBoxNode.toJSON()).run();

  // Ensure a writable paragraph below (and above if first element in note/date block)
  // and place cursor inside the new text box so the user can type immediately.
  const nextState = editor.state;
  const { $from } = nextState.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name === 'resizableTextBox') {
      const boxPos = $from.before(d);
      const parentDepth = d - 1;
      const parent = $from.node(parentDepth);
      const indexInParent = $from.index(parentDepth);

      const needsBelow =
        indexInParent + 1 >= parent.childCount ||
        parent.child(indexInParent + 1).type.name !== 'paragraph';
      const needsAbove = indexInParent === 0;

      if (needsBelow || needsAbove) {
        let tr = nextState.tr;
        if (needsBelow) {
          tr = tr.insert(boxPos + node.nodeSize, pType.create());
        }
        if (needsAbove) {
          tr = tr.insert(boxPos, pType.create());
        }
        const shiftedBoxPos = needsAbove ? boxPos + 2 : boxPos;
        const innerPos = Math.min(shiftedBoxPos + 2, tr.doc.content.size);
        tr = tr.setSelection(TextSelection.near(tr.doc.resolve(innerPos)));
        editor.view.dispatch(tr);
      }
      break;
    }
  }
}

const ResizableTextBoxNodeView: React.FC<NodeViewProps> = ({
  node,
  selected,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
}) => {
  const storedWidth =
    typeof node.attrs.width === 'number' ? node.attrs.width : DEFAULT_TEXTBOX_WIDTH;
  const storedHeight = typeof node.attrs.height === 'number' ? node.attrs.height : null;
  const align = (node.attrs.align as TextBoxAlign) || 'left';
  const storedX = typeof node.attrs.x === 'number' ? node.attrs.x : 0;

  const frameRef = useRef<HTMLDivElement | null>(null);

  const [liveWidth, setLiveWidth] = useState<number>(storedWidth);
  const [liveHeight, setLiveHeight] = useState<number | null>(storedHeight);
  const [liveX, setLiveX] = useState<number>(storedX);
  const [containerInnerWidth, setContainerInnerWidth] = useState<number>(720);
  const [dragVisualOffset, setDragVisualOffset] = useState<{ dx: number; dy: number } | null>(null);
  const [isResizing, setIsResizing] = useState(false);
  const [isMovingFree, setIsMovingFree] = useState(false);
  const [isFocusedInside, setIsFocusedInside] = useState(false);

  const getContainerInnerWidth = (containerEl: HTMLElement | null): number => {
    if (!containerEl) return 720;
    const style = window.getComputedStyle(containerEl);
    const padL = parseFloat(style.paddingLeft) || 0;
    const padR = parseFloat(style.paddingRight) || 0;
    return Math.max(MIN_TEXTBOX_WIDTH, Math.floor(containerEl.clientWidth - padL - padR));
  };

  useEffect(() => {
    const containerEl = getPositioningContainer(frameRef.current);
    if (!containerEl) return;
    const measure = () => setContainerInnerWidth(getContainerInnerWidth(containerEl));
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(containerEl);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    if (!isResizing) {
      setLiveWidth(storedWidth);
      setLiveHeight(storedHeight);
    }
  }, [storedWidth, storedHeight, isResizing]);

  useEffect(() => {
    if (!isMovingFree && !isResizing) {
      setLiveX(storedX);
    }
  }, [storedX, isMovingFree, isResizing]);

  // Track whether editor selection is currently inside this text box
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

  /**
   * Computes the target ProseMirror insertion offset inside the same parent (doc or dateSectionBlock)
   * matching the pointer's vertical clientY, so the box moves vertically in the text flow and
   * surrounding text wraps cleanly around it without ever being covered.
   */
  const computeDropPosInParent = (fromPos: number, clientY: number): number => {
    const doc = editor.state.doc;
    const $pos = doc.resolve(fromPos);
    const parentDepth = $pos.depth;
    const parent = $pos.node(parentDepth);
    const parentStart = parentDepth === 0 ? 0 : $pos.start(parentDepth);

    let offset = parentStart;
    for (let i = 0; i < parent.childCount; i++) {
      const child = parent.child(i);
      if (offset !== fromPos) {
        const dom = editor.view.nodeDOM(offset);
        if (dom instanceof HTMLElement) {
          const rect = dom.getBoundingClientRect();
          if (clientY < rect.top + rect.height / 2) {
            return offset;
          }
        }
      }
      offset += child.nodeSize;
    }
    return parentStart + parent.content.size;
  };

  const enableFreePosition = () => {
    const frameEl = frameRef.current;
    const containerEl = getPositioningContainer(frameEl);
    if (!frameEl || !containerEl) {
      updateAttributes({ align: 'free', x: 0, y: null });
      return;
    }
    const frameRect = frameEl.getBoundingClientRect();
    const containerRect = containerEl.getBoundingClientRect();
    const innerW = getContainerInnerWidth(containerEl);
    const curW = Math.min(innerW, Math.max(MIN_TEXTBOX_WIDTH, Math.round(frameRect.width)));
    const curX = Math.max(
      0,
      Math.min(innerW - curW, Math.round(frameRect.left - containerRect.left))
    );
    setLiveX(curX);
    setLiveWidth(curW);
    updateAttributes({ align: 'free', x: curX, y: null, width: curW });
  };

  /**
   * Word-style "Square / Incorniciato" free drag:
   * - Dragging any border or the drag handle moves the box smoothly in 2D.
   * - On release, repositions the box in the document flow at the dropped line AND sets its
   *   horizontal float side/offset so surrounding text automatically wraps around it without
   *   ever being covered by the box.
   */
  const startBorderOrFreeMove = (e: React.PointerEvent<HTMLElement>) => {
    if (isResizing || e.button !== 0) return;
    if (typeof getPos !== 'function' || editor.isDestroyed) return;
    const fromPos = getPos();
    if (typeof fromPos !== 'number') return;

    e.preventDefault();
    e.stopPropagation();

    const frameEl = frameRef.current;
    const containerEl = getPositioningContainer(frameEl);
    if (!frameEl || !containerEl) return;

    const frameRect = frameEl.getBoundingClientRect();
    const containerRect = containerEl.getBoundingClientRect();
    const innerW = getContainerInnerWidth(containerEl);
    const clampedW = Math.min(innerW, Math.max(MIN_TEXTBOX_WIDTH, Math.round(frameRect.width)));
    const initX = Math.max(
      0,
      Math.min(innerW - clampedW, Math.round(frameRect.left - containerRect.left))
    );

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;

    let moved = false;
    let latestClientY = startClientY;
    let latestX = initX;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      if (!moved) {
        if (Math.hypot(dx, dy) < 4) return;
        moved = true;
        setIsMovingFree(true);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      }
      latestClientY = ev.clientY;
      latestX = Math.round(Math.min(Math.max(0, innerW - clampedW), Math.max(0, initX + dx)));
      setDragVisualOffset({ dx: latestX - initX, dy });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      setIsMovingFree(false);
      setDragVisualOffset(null);

      if (!moved || editor.isDestroyed) return;

      const freshPos = getPos();
      if (typeof freshPos !== 'number') return;
      const doc = editor.state.doc;
      const draggedNode =
        freshPos >= 0 && freshPos < doc.content.size ? doc.nodeAt(freshPos) : null;
      if (!draggedNode || draggedNode.type.name !== 'resizableTextBox') return;

      const updatedNode = draggedNode.type.create(
        {
          ...draggedNode.attrs,
          align: 'free',
          x: latestX,
          y: null,
          width: clampedW,
        },
        draggedNode.content,
        draggedNode.marks
      );

      const targetDropPos = computeDropPosInParent(freshPos, latestClientY);
      setLiveX(latestX);
      setLiveWidth(clampedW);

      // Preserve scroll container position when moving the node
      let scrollContainer: HTMLElement | null = editor.view.dom.parentElement;
      while (scrollContainer && scrollContainer !== document.body) {
        const ov = window.getComputedStyle(scrollContainer).overflowY;
        if (
          (ov === 'auto' || ov === 'scroll') &&
          scrollContainer.scrollHeight > scrollContainer.clientHeight
        ) {
          break;
        }
        scrollContainer = scrollContainer.parentElement;
      }
      const prevScrollTop = scrollContainer ? scrollContainer.scrollTop : window.scrollY;

      let tr = editor.state.tr;
      let finalNodePos = freshPos;
      if (targetDropPos === freshPos || targetDropPos === freshPos + draggedNode.nodeSize) {
        tr = tr.setNodeMarkup(freshPos, undefined, updatedNode.attrs);
      } else {
        tr = tr.delete(freshPos, freshPos + draggedNode.nodeSize);
        const mappedTarget = tr.mapping.map(targetDropPos);
        tr = tr.insert(mappedTarget, updatedNode);
        finalNodePos = mappedTarget;
      }
      const innerPos = Math.min(finalNodePos + 2, tr.doc.content.size);
      tr = tr.setSelection(TextSelection.near(tr.doc.resolve(innerPos)));
      editor.view.dispatch(tr);

      if (scrollContainer && scrollContainer !== document.body) {
        scrollContainer.scrollTop = prevScrollTop;
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  /**
   * 8-direction resize (horizontal, vertical, and corners) with strict container clamping
   * so the box can never overflow outside its parent note or date block.
   */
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
    const initX = liveX;
    const innerW = getContainerInnerWidth(containerEl);

    const resizeE = dir.includes('e');
    const resizeW = dir.includes('w');
    const resizeS = dir.includes('s');
    const resizeN = dir.includes('n');

    setIsResizing(true);
    let latestW = initW;
    let latestH: number | null = liveHeight;
    let latestX = initX;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;

      if (resizeE) {
        const maxW = align === 'free' ? Math.max(MIN_TEXTBOX_WIDTH, innerW - initX) : innerW;
        latestW = Math.round(Math.min(maxW, Math.max(MIN_TEXTBOX_WIDTH, initW + dx)));
        setLiveWidth(latestW);
      } else if (resizeW) {
        if (align === 'free') {
          const rightEdge = Math.min(innerW, initX + initW);
          const nextX = Math.round(
            Math.max(0, Math.min(rightEdge - MIN_TEXTBOX_WIDTH, initX + dx))
          );
          latestX = nextX;
          latestW = Math.round(Math.min(innerW - nextX, rightEdge - nextX));
          setLiveX(latestX);
          setLiveWidth(latestW);
        } else {
          latestW = Math.round(Math.min(innerW, Math.max(MIN_TEXTBOX_WIDTH, initW - dx)));
          setLiveWidth(latestW);
        }
      }

      if (resizeS) {
        latestH = Math.round(Math.max(MIN_TEXTBOX_HEIGHT, initH + dy));
        setLiveHeight(latestH);
      } else if (resizeN) {
        latestH = Math.round(Math.max(MIN_TEXTBOX_HEIGHT, initH - dy));
        setLiveHeight(latestH);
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
      }
      updateAttributes(attrs);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const isFree = align === 'free';
  const showControls = selected || isFocusedInside || isResizing || isMovingFree;
  const activeAlignBtn = (target: TextBoxAlign) =>
    `note-img-tb-btn ${align === target ? 'active' : ''}`;

  // Word-style non-overlapping float layout for `free` mode:
  // Surrounding text always flows cleanly beside & below the box — NEVER covered!
  const clampedFreeW = Math.min(liveWidth, containerInnerWidth);
  const clampedFreeX = Math.max(0, Math.min(containerInnerWidth - clampedFreeW, liveX));
  const freeOnRightSide = isFree && clampedFreeX + clampedFreeW / 2 > containerInnerWidth * 0.55;
  const freeRightGap = Math.max(0, containerInnerWidth - (clampedFreeX + clampedFreeW));

  const wrapperStyle: React.CSSProperties | undefined = isFree
    ? {
        float: freeOnRightSide ? 'right' : 'left',
        display: 'block',
        marginTop: '4px',
        marginBottom: '10px',
        marginLeft: freeOnRightSide ? '16px' : `${clampedFreeX}px`,
        marginRight: freeOnRightSide ? `${freeRightGap}px` : '16px',
        maxWidth: `calc(100% - ${freeOnRightSide ? freeRightGap : clampedFreeX}px)`,
        transform: dragVisualOffset
          ? `translate(${dragVisualOffset.dx}px, ${dragVisualOffset.dy}px)`
          : undefined,
        position: dragVisualOffset ? 'relative' : undefined,
        zIndex: dragVisualOffset ? 25 : undefined,
      }
    : dragVisualOffset
      ? {
          transform: `translate(${dragVisualOffset.dx}px, ${dragVisualOffset.dy}px)`,
          position: 'relative',
          zIndex: 25,
        }
      : undefined;

  const frameStyle: React.CSSProperties = {
    width: `${liveWidth}px`,
    maxWidth: '100%',
    minHeight: liveHeight ? `${liveHeight}px` : undefined,
  };

  return (
    <NodeViewWrapper
      className={`note-textbox-node align-${align} ${showControls ? 'is-selected' : ''} ${
        isResizing ? 'is-resizing' : ''
      } ${isMovingFree ? 'is-moving-free' : ''}`}
      style={wrapperStyle}
      data-align={align}
    >
      <div ref={frameRef} className="note-textbox-frame" style={frameStyle}>
        {/* Outer border grab strips: cursor turns into hand near the outer edge to drag the box */}
        <div
          className="note-textbox-border-grab border-top"
          contentEditable={false}
          title="Trascina il box di testo"
          onPointerDown={startBorderOrFreeMove}
        />
        <div
          className="note-textbox-border-grab border-bottom"
          contentEditable={false}
          title="Trascina il box di testo"
          onPointerDown={startBorderOrFreeMove}
        />
        <div
          className="note-textbox-border-grab border-left"
          contentEditable={false}
          title="Trascina il box di testo"
          onPointerDown={startBorderOrFreeMove}
        />
        <div
          className="note-textbox-border-grab border-right"
          contentEditable={false}
          title="Trascina il box di testo"
          onPointerDown={startBorderOrFreeMove}
        />

        {/* Top handle + floating positioning toolbar */}
        <div
          className={`note-textbox-toolbar note-image-toolbar ${showControls ? 'visible' : ''}`}
          contentEditable={false}
          onMouseDown={(e) => e.preventDefault()}
        >
          <span
            className={`note-img-drag-handle ${isFree ? 'is-free-handle' : ''}`}
            title="Trascina il box di testo (il testo circostante si adatta automaticamente)"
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
            title="Movimento libero stile Word: trascina ovunque e il testo si sposta intorno al box"
            onClick={() => {
              if (!isFree) enableFreePosition();
            }}
          >
            <Move size={12} />
          </button>

          <span className="note-img-tb-sep" />

          <button
            type="button"
            className="note-img-tb-btn danger"
            title="Elimina box di testo"
            onClick={() => deleteNode()}
          >
            <Trash2 size={12} />
          </button>
        </div>

        {/* Editable rich text body */}
        <NodeViewContent className="note-textbox-content" />

        {/* 8-direction resize handles (left, right, top, bottom + 4 corners) */}
        {showControls && (
          <>
            <div
              className="note-image-resize-handle handle-left"
              title="Ridimensiona larghezza"
              contentEditable={false}
              onPointerDown={(e) => startResize('w', e)}
            />
            <div
              className="note-image-resize-handle handle-right"
              title="Ridimensiona larghezza"
              contentEditable={false}
              onPointerDown={(e) => startResize('e', e)}
            />
            <div
              className="note-textbox-resize-v handle-top"
              title="Allunga o riduci verso l'alto"
              contentEditable={false}
              onPointerDown={(e) => startResize('n', e)}
            />
            <div
              className="note-textbox-resize-v handle-bottom"
              title="Allunga o riduci verso il basso"
              contentEditable={false}
              onPointerDown={(e) => startResize('s', e)}
            />
            <div
              className="note-image-resize-corner corner-tl"
              title="Ridimensiona"
              contentEditable={false}
              onPointerDown={(e) => startResize('nw', e)}
            />
            <div
              className="note-image-resize-corner corner-tr"
              title="Ridimensiona"
              contentEditable={false}
              onPointerDown={(e) => startResize('ne', e)}
            />
            <div
              className="note-image-resize-corner corner-bl"
              title="Ridimensiona"
              contentEditable={false}
              onPointerDown={(e) => startResize('sw', e)}
            />
            <div
              className="note-image-resize-corner corner-br"
              title="Ridimensiona"
              contentEditable={false}
              onPointerDown={(e) => startResize('se', e)}
            />
          </>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const ResizableTextBox = Node.create({
  name: 'resizableTextBox',
  group: 'block',
  content: 'block+',
  defining: true,
  draggable: false,
  isolating: true,

  addAttributes() {
    return {
      width: {
        default: DEFAULT_TEXTBOX_WIDTH,
        parseHTML: (element) => {
          const raw = element.getAttribute('data-width');
          const parsed = raw ? parseInt(raw, 10) : NaN;
          return Number.isFinite(parsed) && parsed >= MIN_TEXTBOX_WIDTH
            ? parsed
            : DEFAULT_TEXTBOX_WIDTH;
        },
        renderHTML: (attributes) =>
          attributes.width ? { 'data-width': String(attributes.width) } : {},
      },
      height: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute('data-height');
          const parsed = raw ? parseInt(raw, 10) : NaN;
          return Number.isFinite(parsed) && parsed >= MIN_TEXTBOX_HEIGHT ? parsed : null;
        },
        renderHTML: (attributes) =>
          typeof attributes.height === 'number' ? { 'data-height': String(attributes.height) } : {},
      },
      align: {
        default: 'left',
        parseHTML: (element) =>
          (element.getAttribute('data-align') as TextBoxAlign) || 'left',
        renderHTML: (attributes) => ({
          'data-align': attributes.align || 'left',
        }),
      },
      x: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute('data-x');
          const parsed = raw !== null ? parseInt(raw, 10) : NaN;
          return Number.isFinite(parsed) ? parsed : null;
        },
        renderHTML: (attributes) =>
          typeof attributes.x === 'number' ? { 'data-x': String(attributes.x) } : {},
      },
      y: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute('data-y');
          const parsed = raw !== null ? parseInt(raw, 10) : NaN;
          return Number.isFinite(parsed) ? parsed : null;
        },
        renderHTML: (attributes) =>
          typeof attributes.y === 'number' ? { 'data-y': String(attributes.y) } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-note-textbox]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-note-textbox': 'true',
        class: 'note-textbox-export',
      }),
      0,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ResizableTextBoxNodeView);
  },
});
