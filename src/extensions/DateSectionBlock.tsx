import React, { useRef } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { format, isValid, parseISO } from 'date-fns';
import { it } from 'date-fns/locale';
import { CalendarDays, Trash2 } from 'lucide-react';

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
  updateAttributes,
  deleteNode,
}) => {
  const dateIso =
    typeof node.attrs.dateIso === 'string' && node.attrs.dateIso
      ? node.attrs.dateIso
      : todayIsoString();
  const isToday = dateIso === todayIsoString();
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

  return (
    <NodeViewWrapper
      className={`note-date-block ${isToday ? 'is-today' : ''}`}
      data-type="date-section"
      data-date={dateIso}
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
            <span className="note-date-block-heading">{formatDateHeadingIt(dateIso)}</span>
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
        </div>

        <button
          type="button"
          className="note-date-block-delete"
          title="Rimuovi blocco data"
          aria-label="Rimuovi blocco data"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            deleteNode();
          }}
        >
          <Trash2 size={12} />
        </button>
      </div>

      <NodeViewContent className="note-date-block-content" />
    </NodeViewWrapper>
  );
};

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    dateSectionBlock: {
      insertDateSection: (dateIso?: string) => ReturnType;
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
        (dateIso?: string) =>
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
              attrs: { dateIso: targetIso },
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
