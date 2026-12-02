import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Node, mergeAttributes, type Editor } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Crop,
  GripHorizontal,
  PanelLeft,
  PanelRight,
  Scissors,
  Trash2,
  X,
} from 'lucide-react';

export type ImageAlign = 'left' | 'center' | 'right' | 'float-left' | 'float-right';

const MAX_IMAGE_DIM = 1400;
const MIN_IMAGE_WIDTH = 64;

// In-memory fallback clipboard for Cut/Paste inside the app when Clipboard API restricts image/html
let internalCutImage: { src: string; alt: string; width: number | null; align: ImageAlign } | null =
  null;

export function fileToCompressedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossibile leggere il file immagine'));
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      if (!rawDataUrl) {
        reject(new Error('Immagine vuota'));
        return;
      }
      // Keep animated GIFs or very small images untouched
      if (file.type === 'image/gif' || file.size < 220 * 1024) {
        resolve(rawDataUrl);
        return;
      }

      const img = new window.Image();
      img.onload = () => {
        const { naturalWidth: w, naturalHeight: h } = img;
        if (!w || !h) {
          resolve(rawDataUrl);
          return;
        }
        const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);

        // Preserve PNG transparency when needed, otherwise use compact WebP/JPEG
        const outputType = file.type === 'image/png' ? 'image/png' : 'image/webp';
        try {
          const compressed = canvas.toDataURL(outputType, 0.84);
          resolve(compressed.length < rawDataUrl.length ? compressed : rawDataUrl);
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export async function insertImageFileIntoEditor(editor: Editor, file: File): Promise<void> {
  if (!editor || editor.isDestroyed) return;
  try {
    const src = await fileToCompressedDataUrl(file);
    editor
      .chain()
      .focus()
      .insertContent({
        type: 'resizableImage',
        attrs: {
          src,
          alt: file.name || '',
          width: null,
          align: 'left',
        },
      })
      .run();
  } catch (err) {
    console.warn('Inserimento immagine fallito:', err);
  }
}

interface CropRect {
  x: number; // 0..100 (%)
  y: number; // 0..100 (%)
  w: number; // 10..100 (%)
  h: number; // 10..100 (%)
}

const ResizableImageNodeView: React.FC<NodeViewProps> = ({
  node,
  selected,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
}) => {
  const src = String(node.attrs.src || '');
  const alt = String(node.attrs.alt || '');
  const storedWidth = typeof node.attrs.width === 'number' ? node.attrs.width : null;
  const align = (node.attrs.align as ImageAlign) || 'left';

  const imgRef = useRef<HTMLImageElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);

  const [liveWidth, setLiveWidth] = useState<number | null>(storedWidth);
  const [isResizing, setIsResizing] = useState(false);
  const [isCropping, setIsCropping] = useState(false);
  const [cropRect, setCropRect] = useState<CropRect>({ x: 5, y: 5, w: 90, h: 90 });
  const [cropError, setCropError] = useState<string | null>(null);

  useEffect(() => {
    if (!isResizing) {
      setLiveWidth(storedWidth);
    }
  }, [storedWidth, isResizing]);

  const selectThisNode = useCallback(() => {
    if (typeof getPos === 'function') {
      const pos = getPos();
      if (typeof pos === 'number') {
        editor.commands.setNodeSelection(pos);
      }
    }
  }, [editor, getPos]);

  const startResize = (direction: 'left' | 'right', e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    selectThisNode();

    const imgEl = imgRef.current;
    if (!imgEl) return;
    const startX = e.clientX;
    const startWidth = imgEl.getBoundingClientRect().width;
    const parentWidth =
      imgEl.closest('.ProseMirror')?.getBoundingClientRect().width || window.innerWidth;
    const maxWidth = Math.max(MIN_IMAGE_WIDTH, Math.round(parentWidth - 8));

    setIsResizing(true);
    let latestWidth = Math.round(startWidth);

    const onMove = (ev: PointerEvent) => {
      const delta = direction === 'right' ? ev.clientX - startX : startX - ev.clientX;
      const factor = align === 'center' ? 2 : 1;
      latestWidth = Math.round(
        Math.min(maxWidth, Math.max(MIN_IMAGE_WIDTH, startWidth + delta * factor))
      );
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

  const handleCutImage = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    internalCutImage = {
      src,
      alt,
      width: liveWidth ?? storedWidth,
      align,
    };

    try {
      const html = `<img src="${src}" alt="${alt.replace(/"/g, '&quot;')}"${
        liveWidth ? ` data-width="${liveWidth}"` : ''
      } data-align="${align}" />`;
      if (navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        const items: Record<string, Blob> = {
          'text/html': new Blob([html], { type: 'text/html' }),
        };
        if (src.startsWith('data:image/')) {
          try {
            const resp = await fetch(src);
            const blob = await resp.blob();
            if (blob.type === 'image/png') {
              items['image/png'] = blob;
            }
          } catch {
            // ignore image blob conversion failure
          }
        }
        await navigator.clipboard.write([new ClipboardItem(items)]);
      }
    } catch {
      // Fallback: internalCutImage will be used on paste
    }

    deleteNode();
  };

  const startCropDrag = (
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se',
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const box = frameRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const init = { ...cropRect };

    const onMove = (ev: PointerEvent) => {
      const dxPct = ((ev.clientX - startX) / box.width) * 100;
      const dyPct = ((ev.clientY - startY) / box.height) * 100;

      if (mode === 'move') {
        const nx = Math.min(100 - init.w, Math.max(0, init.x + dxPct));
        const ny = Math.min(100 - init.h, Math.max(0, init.y + dyPct));
        setCropRect({ ...init, x: nx, y: ny });
        return;
      }

      let { x, y, w, h } = init;
      if (mode === 'nw' || mode === 'sw') {
        const maxDx = init.w - 10;
        const clampedDx = Math.min(maxDx, Math.max(-init.x, dxPct));
        x = init.x + clampedDx;
        w = init.w - clampedDx;
      } else {
        w = Math.min(100 - init.x, Math.max(10, init.w + dxPct));
      }

      if (mode === 'nw' || mode === 'ne') {
        const maxDy = init.h - 10;
        const clampedDy = Math.min(maxDy, Math.max(-init.y, dyPct));
        y = init.y + clampedDy;
        h = init.h - clampedDy;
      } else {
        h = Math.min(100 - init.y, Math.max(10, init.h + dyPct));
      }

      setCropRect({ x, y, w, h });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const applyCrop = () => {
    const imgEl = imgRef.current;
    if (!imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight) {
      setIsCropping(false);
      return;
    }

    const sx = Math.round((cropRect.x / 100) * imgEl.naturalWidth);
    const sy = Math.round((cropRect.y / 100) * imgEl.naturalHeight);
    const sw = Math.max(1, Math.round((cropRect.w / 100) * imgEl.naturalWidth));
    const sh = Math.max(1, Math.round((cropRect.h / 100) * imgEl.naturalHeight));

    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setIsCropping(false);
      return;
    }

    try {
      ctx.drawImage(imgEl, sx, sy, sw, sh, 0, 0, sw, sh);
      const isPng = src.startsWith('data:image/png');
      const nextSrc = canvas.toDataURL(isPng ? 'image/png' : 'image/webp', 0.88);
      const currentRenderedW = liveWidth || imgEl.getBoundingClientRect().width;
      const nextWidth = Math.max(
        MIN_IMAGE_WIDTH,
        Math.round(currentRenderedW * (cropRect.w / 100))
      );
      updateAttributes({ src: nextSrc, width: nextWidth });
      setLiveWidth(nextWidth);
      setCropError(null);
      setIsCropping(false);
    } catch {
      setCropError('Impossibile ritagliare un’immagine esterna protetta da CORS.');
    }
  };

  const activeAlignBtn = (target: ImageAlign) =>
    `note-img-tb-btn ${align === target ? 'active' : ''}`;

  return (
    <NodeViewWrapper
      className={`note-image-node align-${align} ${selected ? 'selected' : ''} ${
        isCropping ? 'cropping' : ''
      }`}
      contentEditable={false}
      onDragStart={(e: React.DragEvent) => {
        if (isCropping || isResizing) {
          e.preventDefault();
        }
        e.stopPropagation();
      }}
    >
      <div
        ref={frameRef}
        className="note-image-frame"
        style={liveWidth ? { width: `${liveWidth}px` } : undefined}
        onClick={(e) => {
          e.stopPropagation();
          selectThisNode();
        }}
      >
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          draggable={!isCropping && !isResizing}
          data-drag-handle={!isCropping && !isResizing ? '' : undefined}
          className="note-image-el"
        />

        {/* Floating mini-toolbar when selected */}
        {selected && !isCropping && (
          <div
            className="note-image-toolbar"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => e.stopPropagation()}
          >
            <span
              className="note-img-drag-grip"
              data-drag-handle=""
              title="Trascina l'immagine per spostarla tra il testo"
            >
              <GripHorizontal size={13} />
            </span>

            <span className="note-img-tb-sep" />

            <button
              type="button"
              className={activeAlignBtn('left')}
              title="Allinea a sinistra"
              onClick={() => updateAttributes({ align: 'left' })}
            >
              <AlignLeft size={12} />
            </button>
            <button
              type="button"
              className={activeAlignBtn('center')}
              title="Centra"
              onClick={() => updateAttributes({ align: 'center' })}
            >
              <AlignCenter size={12} />
            </button>
            <button
              type="button"
              className={activeAlignBtn('right')}
              title="Allinea a destra"
              onClick={() => updateAttributes({ align: 'right' })}
            >
              <AlignRight size={12} />
            </button>
            <button
              type="button"
              className={activeAlignBtn('float-left')}
              title="Affianca a sinistra (il testo scorre a destra)"
              onClick={() => updateAttributes({ align: 'float-left' })}
            >
              <PanelLeft size={12} />
            </button>
            <button
              type="button"
              className={activeAlignBtn('float-right')}
              title="Affianca a destra (il testo scorre a sinistra)"
              onClick={() => updateAttributes({ align: 'float-right' })}
            >
              <PanelRight size={12} />
            </button>

            <span className="note-img-tb-sep" />

            <button
              type="button"
              className="note-img-tb-btn"
              title="Ritaglia immagine"
              onClick={() => {
                setCropRect({ x: 6, y: 6, w: 88, h: 88 });
                setCropError(null);
                setIsCropping(true);
              }}
            >
              <Crop size={12} />
            </button>
            <button
              type="button"
              className="note-img-tb-btn"
              title="Taglia immagine (Ctrl+X)"
              onClick={handleCutImage}
            >
              <Scissors size={12} />
            </button>
            <button
              type="button"
              className="note-img-tb-btn danger"
              title="Elimina immagine"
              onClick={() => deleteNode()}
            >
              <Trash2 size={12} />
            </button>
          </div>
        )}

        {/* Resize handles */}
        {selected && !isCropping && (
          <>
            <div
              className="note-image-resize-handle handle-left"
              title="Trascina per ridimensionare"
              onPointerDown={(e) => startResize('left', e)}
            />
            <div
              className="note-image-resize-handle handle-right"
              title="Trascina per ridimensionare"
              onPointerDown={(e) => startResize('right', e)}
            />
            <div
              className="note-image-resize-corner corner-bl"
              title="Trascina per ridimensionare"
              onPointerDown={(e) => startResize('left', e)}
            />
            <div
              className="note-image-resize-corner corner-br"
              title="Trascina per ridimensionare"
              onPointerDown={(e) => startResize('right', e)}
            />
          </>
        )}

        {/* Interactive Crop Overlay */}
        {isCropping && (
          <div className="note-image-crop-overlay" onClick={(e) => e.stopPropagation()}>
            <div
              className="note-image-crop-box"
              style={{
                left: `${cropRect.x}%`,
                top: `${cropRect.y}%`,
                width: `${cropRect.w}%`,
                height: `${cropRect.h}%`,
              }}
              onPointerDown={(e) => startCropDrag('move', e)}
            >
              <div
                className="note-crop-corner nw"
                onPointerDown={(e) => startCropDrag('nw', e)}
              />
              <div
                className="note-crop-corner ne"
                onPointerDown={(e) => startCropDrag('ne', e)}
              />
              <div
                className="note-crop-corner sw"
                onPointerDown={(e) => startCropDrag('sw', e)}
              />
              <div
                className="note-crop-corner se"
                onPointerDown={(e) => startCropDrag('se', e)}
              />
            </div>

            <div className="note-image-crop-actions">
              <button
                type="button"
                className="note-crop-btn primary"
                onClick={applyCrop}
              >
                <Check size={12} /> Applica ritaglio
              </button>
              <button
                type="button"
                className="note-crop-btn"
                onClick={() => {
                  setCropError(null);
                  setIsCropping(false);
                }}
              >
                <X size={12} /> Annulla
              </button>
            </div>

            {cropError && <div className="note-image-crop-error">{cropError}</div>}
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    resizableImage: {
      setResizableImage: (attrs: {
        src: string;
        alt?: string;
        width?: number | null;
        align?: ImageAlign;
      }) => ReturnType;
    };
  }
}

export const ResizableImage = Node.create({
  name: 'resizableImage',

  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      src: {
        default: null,
      },
      alt: {
        default: '',
      },
      width: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute('data-width') || element.getAttribute('width');
          if (!raw) return null;
          const n = parseInt(raw, 10);
          return Number.isFinite(n) && n >= MIN_IMAGE_WIDTH ? n : null;
        },
        renderHTML: (attributes) => {
          if (!attributes.width) return {};
          return {
            'data-width': String(attributes.width),
            width: String(attributes.width),
          };
        },
      },
      align: {
        default: 'left',
        parseHTML: (element) => {
          const raw = element.getAttribute('data-align');
          if (
            raw === 'left' ||
            raw === 'center' ||
            raw === 'right' ||
            raw === 'float-left' ||
            raw === 'float-right'
          ) {
            return raw;
          }
          return 'left';
        },
        renderHTML: (attributes) => ({
          'data-align': attributes.align || 'left',
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'img[src]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'img',
      mergeAttributes(HTMLAttributes, {
        class: 'giorno-note-img',
      }),
    ];
  },

  addCommands() {
    return {
      setResizableImage:
        (attrs) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs,
          });
        },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(ResizableImageNodeView);
  },

  addProseMirrorPlugins() {
    const editorInstance = this.editor;
    return [
      new Plugin({
        key: new PluginKey('resizableImagePasteDrop'),
        props: {
          handlePaste(view, event) {
            const dt = event.clipboardData;
            if (!dt) return false;

            const imageFiles: File[] = [];
            for (const item of Array.from(dt.items || [])) {
              if (item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) imageFiles.push(file);
              }
            }

            if (imageFiles.length > 0) {
              event.preventDefault();
              void (async () => {
                for (const file of imageFiles) {
                  await insertImageFileIntoEditor(editorInstance, file);
                }
              })();
              return true;
            }

            // If user clicked our in-app Cut button and clipboard had no image/html, paste internalCutImage
            const hasHtml = dt.getData('text/html');
            const hasText = dt.getData('text/plain');
            if (!hasHtml && !hasText && internalCutImage) {
              event.preventDefault();
              const payload = internalCutImage;
              internalCutImage = null;
              const node = view.state.schema.nodes.resizableImage?.create(payload);
              if (node) {
                view.dispatch(view.state.tr.replaceSelectionWith(node));
              }
              return true;
            }

            return false;
          },

          handleDrop(view, event, _slice, moved) {
            // Let ProseMirror handle internal node moves seamlessly
            if (moved) return false;
            const dt = event.dataTransfer;
            if (!dt || !dt.files || dt.files.length === 0) return false;

            const imageFiles = Array.from(dt.files).filter((f) => f.type.startsWith('image/'));
            if (imageFiles.length === 0) return false;

            event.preventDefault();
            const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });

            void (async () => {
              let insertPos = coords?.pos ?? view.state.selection.from;
              for (const file of imageFiles) {
                try {
                  const src = await fileToCompressedDataUrl(file);
                  const node = view.state.schema.nodes.resizableImage?.create({
                    src,
                    alt: file.name || '',
                    width: null,
                    align: 'left',
                  });
                  if (node && !editorInstance.isDestroyed) {
                    const tr = view.state.tr.insert(
                      Math.min(insertPos, view.state.doc.content.size),
                      node
                    );
                    view.dispatch(tr);
                    insertPos += node.nodeSize;
                  }
                } catch (err) {
                  console.warn('Drop immagine fallito:', err);
                }
              }
            })();

            return true;
          },
        },
      }),
    ];
  },
});
