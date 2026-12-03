import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

export const searchHighlightPluginKey = new PluginKey<{
  query: string;
  decorations: DecorationSet;
}>('searchHighlight');

function buildSearchDecorations(doc: PMNode, rawQuery: string): DecorationSet {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return DecorationSet.empty;

  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return true;
    const lower = node.text.toLowerCase();
    let idx = 0;
    while (idx < lower.length) {
      const found = lower.indexOf(query, idx);
      if (found === -1) break;
      const from = pos + found;
      const to = from + query.length;
      decorations.push(
        Decoration.inline(from, to, {
          class: 'giorno-search-match',
        })
      );
      idx = found + Math.max(1, query.length);
    }
    return true;
  });

  return decorations.length > 0 ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
}

export function setSearchHighlight(editor: Editor | null, query: string): void {
  if (!editor || editor.isDestroyed) return;
  editor.view.dispatch(
    editor.state.tr.setMeta(searchHighlightPluginKey, { query: query.trim() })
  );
}

export const SearchHighlight = Extension.create({
  name: 'searchHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: searchHighlightPluginKey,
        state: {
          init() {
            return { query: '', decorations: DecorationSet.empty };
          },
          apply(tr, prev) {
            const meta = tr.getMeta(searchHighlightPluginKey) as { query?: string } | undefined;
            if (meta && typeof meta.query === 'string') {
              const q = meta.query.trim();
              return {
                query: q,
                decorations: buildSearchDecorations(tr.doc, q),
              };
            }
            if (tr.docChanged && prev.query) {
              // User started editing -> clear temporary search highlight
              return { query: '', decorations: DecorationSet.empty };
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            return searchHighlightPluginKey.getState(state)?.decorations ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});
