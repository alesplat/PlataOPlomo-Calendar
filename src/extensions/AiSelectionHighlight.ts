import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

export interface AiSelectionRange {
  from: number;
  to: number;
}

interface AiSelectionHighlightState {
  range: AiSelectionRange | null;
  decorations: DecorationSet;
}

export const aiSelectionHighlightPluginKey = new PluginKey<AiSelectionHighlightState>(
  'aiSelectionHighlight'
);

function buildSelectionDecoration(doc: PMNode, range: AiSelectionRange | null): DecorationSet {
  if (!range) return DecorationSet.empty;
  const maxPos = doc.content.size;
  const from = Math.max(0, Math.min(range.from, maxPos));
  const to = Math.max(0, Math.min(range.to, maxPos));
  if (to <= from) return DecorationSet.empty;
  return DecorationSet.create(doc, [
    Decoration.inline(from, to, {
      class: 'giorno-ai-selection-mark',
    }),
  ]);
}

export function setAiSelectionHighlight(
  editor: Editor | null,
  range: AiSelectionRange | null
): void {
  if (!editor || editor.isDestroyed) return;
  editor.view.dispatch(
    editor.state.tr.setMeta(aiSelectionHighlightPluginKey, { range })
  );
}

export const AiSelectionHighlight = Extension.create({
  name: 'aiSelectionHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin<AiSelectionHighlightState>({
        key: aiSelectionHighlightPluginKey,
        state: {
          init(): AiSelectionHighlightState {
            return { range: null, decorations: DecorationSet.empty };
          },
          apply(tr, prev) {
            const meta = tr.getMeta(aiSelectionHighlightPluginKey) as
              | { range?: AiSelectionRange | null }
              | undefined;
            if (meta && 'range' in meta) {
              const nextRange = meta.range ?? null;
              return {
                range: nextRange,
                decorations: buildSelectionDecoration(tr.doc, nextRange),
              };
            }
            if (tr.docChanged && prev.range) {
              const mappedFrom = tr.mapping.map(prev.range.from, 1);
              const mappedTo = tr.mapping.map(prev.range.to, -1);
              if (mappedTo > mappedFrom) {
                const mappedRange = { from: mappedFrom, to: mappedTo };
                return {
                  range: mappedRange,
                  decorations: buildSelectionDecoration(tr.doc, mappedRange),
                };
              }
              return { range: null, decorations: DecorationSet.empty };
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            return (
              aiSelectionHighlightPluginKey.getState(state)?.decorations ?? DecorationSet.empty
            );
          },
        },
      }),
    ];
  },
});
