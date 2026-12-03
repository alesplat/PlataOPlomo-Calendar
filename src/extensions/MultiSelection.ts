import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { DOMSerializer } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export interface TextRange {
  from: number;
  to: number;
}

interface MultiSelectionState {
  ranges: TextRange[];
}

interface MultiSelectionMeta {
  add?: TextRange;
  clear?: boolean;
  keep?: boolean;
  set?: TextRange[];
}

export const multiSelectionPluginKey = new PluginKey<MultiSelectionState>('multiSelection');

function normalizeRanges(ranges: TextRange[], docSize: number): TextRange[] {
  const valid = ranges
    .map((r) => ({
      from: Math.max(0, Math.min(docSize, r.from)),
      to: Math.max(0, Math.min(docSize, r.to)),
    }))
    .filter((r) => r.from < r.to)
    .sort((a, b) => a.from - b.from || a.to - b.to);

  const merged: TextRange[] = [];
  for (const r of valid) {
    const prev = merged[merged.length - 1];
    if (prev && r.from <= prev.to) {
      prev.to = Math.max(prev.to, r.to);
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

export function getAllSelectedRanges(state: EditorState): TextRange[] {
  const pluginState = multiSelectionPluginKey.getState(state);
  const saved = pluginState?.ranges || [];
  const all: TextRange[] = [...saved];
  if (!state.selection.empty) {
    all.push({ from: state.selection.from, to: state.selection.to });
  }
  return normalizeRanges(all, state.doc.content.size);
}

export function hasMultiSelection(editor: Editor | null): boolean {
  if (!editor || editor.isDestroyed) return false;
  const pluginState = multiSelectionPluginKey.getState(editor.state);
  return Boolean(pluginState && pluginState.ranges.length > 0);
}

export function toggleMarkAcrossSelections(editor: Editor, markName: string): boolean {
  if (!editor || editor.isDestroyed) return false;
  const { state, view } = editor;
  const markType = state.schema.marks[markName];
  if (!markType) return false;

  const ranges = getAllSelectedRanges(state);
  if (ranges.length === 0) return false;

  // If every selected range already has the mark, remove it from all; otherwise add it to all
  const allHaveMark = ranges.every((r) => state.doc.rangeHasMark(r.from, r.to, markType));
  let tr = state.tr.setMeta(multiSelectionPluginKey, { keep: true } satisfies MultiSelectionMeta);
  for (const r of ranges) {
    if (allHaveMark) {
      tr = tr.removeMark(r.from, r.to, markType);
    } else {
      tr = tr.addMark(r.from, r.to, markType.create());
    }
  }
  view.dispatch(tr);
  view.focus();
  return true;
}

export function setFontSizeAcrossSelections(editor: Editor, sizePx: string | null): boolean {
  if (!editor || editor.isDestroyed) return false;
  const { state, view } = editor;
  const markType = state.schema.marks.fontSize;
  if (!markType) return false;

  const ranges = getAllSelectedRanges(state);
  if (ranges.length === 0) return false;

  let tr = state.tr.setMeta(multiSelectionPluginKey, { keep: true } satisfies MultiSelectionMeta);
  for (const r of ranges) {
    tr = tr.removeMark(r.from, r.to, markType);
    if (sizePx) {
      tr = tr.addMark(r.from, r.to, markType.create({ size: sizePx }));
    }
  }
  view.dispatch(tr);
  view.focus();
  return true;
}

export function setFontFamilyAcrossSelections(editor: Editor, family: string | null): boolean {
  if (!editor || editor.isDestroyed) return false;
  const { state, view } = editor;
  const markType = state.schema.marks.fontFamily;
  if (!markType) return false;

  const ranges = getAllSelectedRanges(state);
  if (ranges.length === 0) return false;

  let tr = state.tr.setMeta(multiSelectionPluginKey, { keep: true } satisfies MultiSelectionMeta);
  for (const r of ranges) {
    tr = tr.removeMark(r.from, r.to, markType);
    if (family) {
      tr = tr.addMark(r.from, r.to, markType.create({ family }));
    }
  }
  view.dispatch(tr);
  view.focus();
  return true;
}

export function setLineHeightAcrossSelections(editor: Editor, lineHeight: string | null): boolean {
  if (!editor || editor.isDestroyed) return false;
  const { state, view } = editor;
  const ranges = getAllSelectedRanges(state);
  if (ranges.length === 0) return false;

  const visitedParagraphs = new Set<number>();
  let tr = state.tr.setMeta(multiSelectionPluginKey, { keep: true } satisfies MultiSelectionMeta);

  for (const r of ranges) {
    state.doc.nodesBetween(r.from, r.to, (node, pos) => {
      if (node.type.name === 'paragraph' && !visitedParagraphs.has(pos)) {
        visitedParagraphs.add(pos);
        tr = tr.setNodeMarkup(pos, undefined, {
          ...node.attrs,
          lineHeight: lineHeight || null,
        });
      }
    });
  }

  view.dispatch(tr);
  view.focus();
  return true;
}

function serializeRangesForClipboard(state: EditorState, ranges: TextRange[]) {
  const textParts: string[] = [];
  const htmlParts: string[] = [];
  const serializer = DOMSerializer.fromSchema(state.schema);

  for (const r of ranges) {
    textParts.push(state.doc.textBetween(r.from, r.to, '\n'));
    const slice = state.doc.slice(r.from, r.to);
    const div = document.createElement('div');
    div.appendChild(serializer.serializeFragment(slice.content));
    htmlParts.push(div.innerHTML);
  }

  return {
    text: textParts.join('\n'),
    html: htmlParts.join('<br>'),
  };
}

export const MultiSelection = Extension.create({
  name: 'multiSelection',

  addKeyboardShortcuts() {
    return {
      'Mod-b': () => {
        if (!hasMultiSelection(this.editor)) return false;
        return toggleMarkAcrossSelections(this.editor, 'bold');
      },
      'Mod-i': () => {
        if (!hasMultiSelection(this.editor)) return false;
        return toggleMarkAcrossSelections(this.editor, 'italic');
      },
      'Mod-u': () => {
        if (!hasMultiSelection(this.editor)) return false;
        return toggleMarkAcrossSelections(this.editor, 'underline');
      },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<MultiSelectionState>({
        key: multiSelectionPluginKey,

        state: {
          init: () => ({ ranges: [] }),
          apply(tr, prev, _oldState, newState) {
            const meta = tr.getMeta(multiSelectionPluginKey) as MultiSelectionMeta | undefined;
            if (meta?.clear) {
              return { ranges: [] };
            }
            if (meta?.set) {
              return { ranges: normalizeRanges(meta.set, newState.doc.content.size) };
            }

            let nextRanges = prev.ranges;
            if (tr.docChanged && nextRanges.length > 0) {
              if (!meta?.keep) {
                // Any direct typing/paste clears saved multi-selection
                return { ranges: [] };
              }
              nextRanges = normalizeRanges(
                nextRanges.map((r) => ({
                  from: tr.mapping.map(r.from, 1),
                  to: tr.mapping.map(r.to, -1),
                })),
                newState.doc.content.size
              );
            }

            if (meta?.add) {
              nextRanges = normalizeRanges(
                [...nextRanges, meta.add],
                newState.doc.content.size
              );
            }

            return nextRanges === prev.ranges ? prev : { ranges: nextRanges };
          },
        },

        props: {
          decorations(state) {
            const pluginState = multiSelectionPluginKey.getState(state);
            if (!pluginState || pluginState.ranges.length === 0) {
              return DecorationSet.empty;
            }
            const decos = pluginState.ranges.map((r) =>
              Decoration.inline(r.from, r.to, { class: 'multi-selection-range' })
            );
            return DecorationSet.create(state.doc, decos);
          },

          handleDOMEvents: {
            mousedown(view, event) {
              if (event.button !== 0) return false;
              const pluginState = multiSelectionPluginKey.getState(view.state);
              const { selection } = view.state;

              if (event.ctrlKey || event.metaKey) {
                if (!selection.empty) {
                  view.dispatch(
                    view.state.tr.setMeta(multiSelectionPluginKey, {
                      add: { from: selection.from, to: selection.to },
                    } satisfies MultiSelectionMeta)
                  );
                }
                return false;
              }

              if (pluginState && pluginState.ranges.length > 0) {
                view.dispatch(
                  view.state.tr.setMeta(multiSelectionPluginKey, {
                    clear: true,
                  } satisfies MultiSelectionMeta)
                );
              }
              return false;
            },

            keydown(view, event) {
              const pluginState = multiSelectionPluginKey.getState(view.state);
              if (!pluginState || pluginState.ranges.length === 0) return false;

              if (event.key === 'Escape') {
                view.dispatch(
                  view.state.tr.setMeta(multiSelectionPluginKey, {
                    clear: true,
                  } satisfies MultiSelectionMeta)
                );
                return true;
              }

              if (event.key === 'Backspace' || event.key === 'Delete') {
                const ranges = getAllSelectedRanges(view.state);
                if (ranges.length === 0) return false;
                event.preventDefault();
                let tr = view.state.tr.setMeta(multiSelectionPluginKey, {
                  clear: true,
                } satisfies MultiSelectionMeta);
                for (let i = ranges.length - 1; i >= 0; i--) {
                  tr = tr.delete(ranges[i].from, ranges[i].to);
                }
                view.dispatch(tr);
                return true;
              }

              if (
                !event.ctrlKey &&
                !event.metaKey &&
                (event.key === 'ArrowLeft' ||
                  event.key === 'ArrowRight' ||
                  event.key === 'ArrowUp' ||
                  event.key === 'ArrowDown')
              ) {
                view.dispatch(
                  view.state.tr.setMeta(multiSelectionPluginKey, {
                    clear: true,
                  } satisfies MultiSelectionMeta)
                );
              }
              return false;
            },

            copy(view, event) {
              const pluginState = multiSelectionPluginKey.getState(view.state);
              if (!pluginState || pluginState.ranges.length === 0) return false;
              const ranges = getAllSelectedRanges(view.state);
              if (ranges.length === 0 || !event.clipboardData) return false;

              event.preventDefault();
              const { text, html } = serializeRangesForClipboard(view.state, ranges);
              event.clipboardData.setData('text/plain', text);
              event.clipboardData.setData('text/html', html);
              return true;
            },

            cut(view, event) {
              const pluginState = multiSelectionPluginKey.getState(view.state);
              if (!pluginState || pluginState.ranges.length === 0) return false;
              const ranges = getAllSelectedRanges(view.state);
              if (ranges.length === 0 || !event.clipboardData) return false;

              event.preventDefault();
              const { text, html } = serializeRangesForClipboard(view.state, ranges);
              event.clipboardData.setData('text/plain', text);
              event.clipboardData.setData('text/html', html);

              let tr = view.state.tr.setMeta(multiSelectionPluginKey, {
                clear: true,
              } satisfies MultiSelectionMeta);
              for (let i = ranges.length - 1; i >= 0; i--) {
                tr = tr.delete(ranges[i].from, ranges[i].to);
              }
              view.dispatch(tr);
              return true;
            },
          },
        },
      }),
    ];
  },
});
