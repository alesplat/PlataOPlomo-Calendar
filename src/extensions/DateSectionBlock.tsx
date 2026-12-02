import React, { useRef } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { DOMSerializer } from '@tiptap/pm/model';
import { format, isValid, parseISO } from 'date-fns';
import { it } from 'date-fns/locale';
import { CalendarDays, Link2, Trash2, Unlink } from 'lucide-react';

export interface DeleteDateBlockEventDetail {
  dateIso: string;
  dateHeading: string;
  title: string;
  syncGroupId: string | null;
  blockIndex: number;
  contentHtml: string;
  onConfirmRemove: () => void;
}

function todayIsoString(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

function formatDateHeadingIt(iso: string): string {
  try {
    const parsed = parseISO(iso);
    if (!isValid(parsed)) return iso;
    return format(parsed, 'EEEE d MMMM yyyy', { locale: it });
  } catch {
    return iso;
  }
}

const DateSectionNodeView: React.FC<NodeViewProps> = ({
  node,
  editor,
  getPos,
  updateAttributes,
  deleteNode,
}) => {
  const dateIso =
    typeof node.attrs.dateIso === 'string' && node.attrs.dateIso
      ? node.attrs.dateIso
      : todayIsoString();
  const title = typeof node.attrs.title === 'string' ? node.attrs.title : '';
  const syncGroupId =
    typeof node.attrs.syncGroupId === 'string' && node.attrs.syncGroupId
      ? node.attrs.syncGroupId
      : null;

  const isToday = dateIso === todayIsoString();
  const dateHeading = formatDateHeadingIt(dateIso);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  const openDatePicker = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const input = dateInputRef.current;
    if (!input) return;
    if (typeof input.showPicker === 'function') {
      try {
        input.showPicker();
        return;
      } catch {
        // fallback below
      }
    }
    input.focus();
    input.click();
  };

  const handleRequestDelete = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    let innerHtml = '';
    try {
      const serializer = DOMSerializer.fromSchema(editor.schema);
      const frag = serializer.serializeFragment(node.content);
      const wrap = document.createElement('div');
      wrap.appendChild(frag);
      innerHtml = wrap.innerHTML;
    } catch {
      innerHtml = '';
    }

    let blockIndex = -1;
    try {
      if (typeof getPos === 'function') {
        const pos = getPos();
        if (typeof pos === 'number') {
          blockIndex = editor.state.doc.resolve(pos).index(0);
        }
      }
    } catch {
      blockIndex = -1;
    }

    const detail: DeleteDateBlockEventDetail = {
      dateIso,
      dateHeading,
      title,
      syncGroupId,
      blockIndex,
      contentHtml: innerHtml,
      onConfirmRemove: () => deleteNode(),
    };
    window.dispatchEvent(
      new CustomEvent<DeleteDateBlockEventDetail>('giorno:delete-date-block', { detail })
    );
  };

  const handleUnlinkBlock = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const prevGroup = syncGroupId;
    updateAttributes({ syncGroupId: null });
    if (prevGroup) {
      window.dispatchEvent(
        new CustomEvent('giorno:date-block-unlinked', { detail: { syncGroupId: prevGroup } })
      );
    }
  };

  const handleJumpToSyncedSource = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!syncGroupId) return;
    window.dispatchEvent(
      new CustomEvent('giorno:jump-sync-group', { detail: { syncGroupId } })
    );
  };

  return (
    <NodeViewWrapper
      className={`note-date-block ${isToday ? 'is-today' : ''}`}
      data-type="date-section"
      data-date={dateIso}
      data-title={title || undefined}
      data-sync-group={syncGroupId || undefined}
    >
      <div className="note-date-block-header" contentEditable={false}>
        <div className="note-date-block-left">
          <button
            type="button"
            className="note-date-block-trigger"
            onClick={openDatePicker}
            title="Clicca per cambiare la data di questo blocco"
          >
            {isToday && <span className="note-date-today-chip">Oggi</span>}
            <CalendarDays size={13} className="note-date-block-icon" />
            <span className="note-date-block-heading">{dateHeading}</span>
          </button>
          <input
            ref={dateInputRef}
            type="date"
            className="note-date-hidden-input"
            value={dateIso}
            aria-label="Modifica data del blocco"
            onChange={(e) => {
              if (e.target.value) {
                updateAttributes({ dateIso: e.target.value });
              }
            }}
          />

          <input
            type="text"
            className="note-date-title-input"
            value={title}
            placeholder="Titolo..."
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                editor.commands.focus();
              }
            }}
            onChange={(e) => updateAttributes({ title: e.target.value })}
          />
        </div>

        <div className="note-date-block-actions">
          {syncGroupId && (
            <div className="note-date-sync-group">
              <button
                type="button"
                className="note-date-sync-pill"
                title="Sincronizzato con Giornata — clicca per aprire la nota collegata"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleJumpToSyncedSource}
              >
                <Link2 size={10} />
                <span>Sync</span>
              </button>
              <button
                type="button"
                className="note-date-unlink-btn"
                title="Scollega questo box dalla sincronizzazione"
                aria-label="Scollega questo box dalla sincronizzazione"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleUnlinkBlock}
              >
                <Unlink size={11} />
              </button>
            </div>
          )}

          <button
            type="button"
            className="note-date-block-delete"
            title="Sposta blocco data nel Cestino"
            aria-label="Sposta blocco data nel Cestino"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleRequestDelete}
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>

      <NodeViewContent className="note-date-block-content" />
    </NodeViewWrapper>
  );
};

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    dateSectionBlock: {
      insertDateSection: (dateIso?: string, title?: string, syncGroupId?: string | null) => ReturnType;
    };
  }
}

export const DateSectionBlock = Node.create({
  name: 'dateSectionBlock',

  group: 'block',
  content: 'block+',
  defining: true,
  isolating: true,

  addAttributes() {
    return {
      dateIso: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-date') || todayIsoString(),
        renderHTML: (attributes) => ({
          'data-date': attributes.dateIso || todayIsoString(),
        }),
      },
      title: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-title') || '',
        renderHTML: (attributes) => (attributes.title ? { 'data-title': attributes.title } : {}),
      },
      syncGroupId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-sync-group') || null,
        renderHTML: (attributes) =>
          attributes.syncGroupId ? { 'data-sync-group': attributes.syncGroupId } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="date-section"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'date-section',
        class: 'giorno-date-section',
      }),
      0,
    ];
  },

  addCommands() {
    return {
      insertDateSection:
        (dateIso?: string, title = '', syncGroupId: string | null = null) =>
        ({ editor, state }) => {
          const targetIso = dateIso || todayIsoString();
          const { $from } = state.selection;
          let targetInsertPos: number | null = null;
          for (let d = $from.depth; d > 0; d--) {
            if ($from.node(d).type.name === this.name) {
              targetInsertPos = $from.after(d);
              break;
            }
          }

          const content = [
            {
              type: this.name,
              attrs: { dateIso: targetIso, title, syncGroupId },
              content: [{ type: 'paragraph' }],
            },
            { type: 'paragraph' },
          ];

          if (targetInsertPos !== null) {
            return editor
              .chain()
              .focus()
              .insertContentAt(targetInsertPos, content)
              .setTextSelection(targetInsertPos + 2)
              .run();
          }

          const basePos = state.selection.from;
          return editor
            .chain()
            .focus()
            .insertContent(content)
            .setTextSelection(Math.min(basePos + 2, editor.state.doc.content.size))
            .run();
        },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(DateSectionNodeView);
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('dateSectionTrailingParagraph'),
        // Always keep an editable normal paragraph after a trailing date block
        // so the user can freely write normal text or add another date below it
        appendTransaction(_transactions, _oldState, newState) {
          const lastChild = newState.doc.lastChild;
          if (lastChild && lastChild.type.name === 'dateSectionBlock') {
            const paragraph = newState.schema.nodes.paragraph?.create();
            if (paragraph) {
              return newState.tr
                .insert(newState.doc.content.size, paragraph)
                .setMeta('addToHistory', false);
            }
          }
          return null;
        },
      }),
    ];
  },
});
