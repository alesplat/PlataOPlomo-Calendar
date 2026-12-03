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
import {
  getPositioningContainer,
  syncEditorMinHeightForFreeImages,
  type ImageAlign,
} from './ResizableImage';

export type TextBoxAlign = ImageAlign;

const DEFAULT_TEXTBOX_WIDTH = 280;
const MIN_TEXTBOX_WIDTH = 120;

export function insertTextBoxIntoEditor(editor: Editor | null): void {
  if (!editor || editor.isDestroyed) return;

  const { state } = editor;
  const tbType = state.schema.nodes.resizableTextBox;
  const pType = state.schema.nodes.paragraph;
  if (!tbType || !pType) return;

  const textBoxNode = tbType.create(
    {
      width: DEFAULT_TEXTBOX_WIDTH,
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
  const align = (node.attrs.align as TextBoxAlign) || 'left';
  const storedX = typeof node.attrs.x === 'number' ? node.attrs.x : 0;
  const storedY = typeof node.attrs.y === 'number' ? node.attrs.y : 0;

  const frameRef = useRef<HTMLDivElement | null>(null);

  const [liveWidth, setLiveWidth] = useState<number>(storedWidth);
  const [livePos, setLivePos] = useState<{ x: number; y: number }>({ x: storedX, y: storedY });
  const [isResizing, setIsResizing] = useState(false);
  const [isMovingFree, setIsMovingFree] = useState(false);
  const [isFocusedInside, setIsFocusedInside] = useState(false);

  useEffect(() => {
    if (!isResizing) {
      setLiveWidth(storedWidth);
    }
  }, [storedWidth, isResizing]);

  useEffect(() => {
    if (!isMovingFree) {
      setLivePos({ x: storedX, y: storedY });
    }
  }, [storedX, storedY, isMovingFree]);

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
    updateFocus();
    editor.on('selectionUpdate', updateFocus);
    editor.on('focus', updateFocus);
    editor.on('blur', () => setIsFocusedInside(false));
    return () => {
      editor.off('selectionUpdate', updateFocus);
      editor.off('focus', updateFocus);
    };
  }, [editor, getPos, node.nodeSize]);

  // Keep parent container tall enough to fit freely positioned text boxes
  useEffect(() => {
    const containerEl = getPositioningContainer(frameRef.current);
    const raf = requestAnimationFrame(() => syncEditorMinHeightForFreeImages(containerEl));
    return () => {
      cancelAnimationFrame(raf);
      requestAnimationFrame(() => syncEditorMinHeightForFreeImages(containerEl));
    };
  }, [align, livePos.x, livePos.y, liveWidth, node.textContent]);

  const enableFreePosition = () => {
    const frameEl = frameRef.current;
    const containerEl = getPositioningContainer(frameEl);
    if (!frameEl || !containerEl) {
      updateAttributes({ align: 'free', x: 0, y: 0 });
      return;
    }
    const frameRect = frameEl.getBoundingClientRect();
    const containerRect = containerEl.getBoundingClientRect();
    const curX = Math.max(0, Math.round(frameRect.left - containerRect.left));
    const curY = Math.max(0, Math.round(frameRect.top - containerRect.top));
    const curW = liveWidth || Math.round(frameRect.width);
    setLivePos({ x: curX, y: curY });
    setLiveWidth(curW);
    updateAttributes({ align: 'free', x: curX, y: curY, width: curW });
  };

  const startFreeMove = (e: React.PointerEvent<HTMLElement>) => {
    if (align !== 'free' || isResizing) return;
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const frameEl = frameRef.current;
    const containerEl = getPositioningContainer(frameEl);
    if (!frameEl || !containerEl) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const initX = livePos.x;
    const initY = livePos.y;
    const containerWidth = containerEl.clientWidth;
    const frameWidth = frameEl.getBoundingClientRect().width;
    const maxX = Math.max(0, Math.round(containerWidth - Math.min(frameWidth, containerWidth)));

    setIsMovingFree(true);
    let latestX = initX;
    let latestY = initY;

    const onMove = (ev: PointerEvent) => {
      latestX = Math.round(Math.min(maxX, Math.max(0, initX + (ev.clientX - startClientX))));
      latestY = Math.round(Math.max(0, initY + (ev.clientY - startClientY)));
      setLivePos({ x: latestX, y: latestY });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setIsMovingFree(false);
      updateAttributes({ align: 'free', x: latestX, y: latestY });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startResize = (side: 'left' | 'right', e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const frameEl = frameRef.current;
    if (!frameEl) return;
    const startX = e.clientX;
    const startWidth = frameEl.getBoundingClientRect().width;
    const containerEl = getPositioningContainer(frameEl);
    const maxWidth = containerEl ? Math.max(240, containerEl.clientWidth - 16) : 900;

    setIsResizing(true);
    let latestWidth = Math.round(startWidth);

    const onMove = (ev: PointerEvent) => {
      const delta = side === 'right' ? ev.clientX - startX : startX - ev.clientX;
      latestWidth = Math.round(Math.min(maxWidth, Math.max(MIN_TEXTBOX_WIDTH, startWidth + delta)));
      setLiveWidth(latestWidth);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setIsResizing(false);
      updateAttributes({ width: latestWidth });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const isFree = align === 'free';
  const showControls = selected || isFocusedInside || isResizing || isMovingFree;
  const activeAlignBtn = (target: TextBoxAlign) =>
    `note-img-tb-btn ${align === target ? 'active' : ''}`;

  const wrapperStyle: React.CSSProperties | undefined = isFree
    ? {
        position: 'absolute',
        left: `${livePos.x}px`,
        top: `${livePos.y}px`,
        zIndex: isMovingFree || showControls ? 16 : 6,
      }
    : undefined;

  return (
    <NodeViewWrapper
      className={`note-textbox-node align-${align} ${showControls ? 'is-selected' : ''} ${
        isResizing ? 'is-resizing' : ''
      } ${isMovingFree ? 'is-moving-free' : ''}`}
      style={wrapperStyle}
      data-align={align}
    >
      <div
        ref={frameRef}
        className="note-textbox-frame"
        style={{ width: `${liveWidth}px` }}
      >
        {/* Top handle + floating positioning toolbar (identical logic to ResizableImage) */}
        <div
          className={`note-textbox-toolbar note-image-toolbar ${showControls ? 'visible' : ''}`}
          contentEditable={false}
          onMouseDown={(e) => e.preventDefault()}
        >
          {isFree ? (
            <span
              className="note-img-drag-handle is-free-handle"
              title="Trascina liberamente il box di testo ovunque nella nota"
              onPointerDown={startFreeMove}
            >
              <GripHorizontal size={13} />
            </span>
          ) : (
            <span
              className="note-img-drag-handle"
              data-drag-handle=""
              title="Trascina il box di testo sopra o sotto altri paragrafi"
            >
              <GripHorizontal size={13} />
            </span>
          )}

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
            title="Posizione libera: trascina il box ovunque, anche accanto al testo"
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

        {/* Resize handles (identical to ResizableImage) */}
        {showControls && (
          <>
            <div
              className="note-image-resize-handle handle-left"
              title="Trascina per ridimensionare"
              contentEditable={false}
              onPointerDown={(e) => startResize('left', e)}
            />
            <div
              className="note-image-resize-handle handle-right"
              title="Trascina per ridimensionare"
              contentEditable={false}
              onPointerDown={(e) => startResize('right', e)}
            />
            <div
              className="note-image-resize-corner corner-bl"
              title="Trascina per ridimensionare"
              contentEditable={false}
              onPointerDown={(e) => startResize('left', e)}
            />
            <div
              className="note-image-resize-corner corner-br"
              title="Trascina per ridimensionare"
              contentEditable={false}
              onPointerDown={(e) => startResize('right', e)}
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
  draggable: true,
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
