import { Mark, mergeAttributes, type Editor } from '@tiptap/core';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    fontSize: {
      setFontSize: (size: string) => ReturnType;
      unsetFontSize: () => ReturnType;
    };
  }
}

export const FontSize = Mark.create({
  name: 'fontSize',

  addAttributes() {
    return {
      size: {
        default: null,
        renderHTML: (attributes) => {
          if (!attributes.size) return {};
          return { style: `font-size: ${attributes.size}` };
        },
      },
    };
  },

  parseHTML() {
    return [{
      style: 'font-size',
      getAttrs: (value) => ({ size: value }),
    }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), 0];
  },

  addCommands() {
    return {
      setFontSize:
        (size: string) =>
        ({ commands }) =>
          commands.setMark(this.name, { size }),
      unsetFontSize:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },
});

export function getSelectionFontSize(editor: Editor, fallback: number): number {
  const size = editor.getAttributes('fontSize').size as string | undefined;
  if (!size) return fallback;
  if (/^\d+(?:\.\d+)?px$/i.test(size)) return parseFloat(size);

  // Relative and physical CSS units must be resolved where the text is rendered.
  const { doc, selection } = editor.state;
  const { from, to, empty, $head } = selection;
  let textPosition: number | undefined;
  const matchesSize = (node: ReturnType<typeof doc.nodeAt>) =>
    node?.isText && node.marks.some((mark) => mark.type.name === 'fontSize' && mark.attrs.size === size);

  if (empty) {
    const after = from - $head.textOffset;
    const before = from - ($head.nodeBefore?.nodeSize ?? 0);
    if (matchesSize($head.nodeAfter)) textPosition = after;
    else if (matchesSize($head.nodeBefore)) textPosition = before;
  } else {
    doc.nodesBetween(from, to, (node, pos) => {
      if (textPosition === undefined && matchesSize(node)) textPosition = pos;
      return textPosition === undefined;
    });
  }

  const element = textPosition === undefined ? null : editor.view.nodeDOM(textPosition)?.parentElement;
  const pixels = element ? parseFloat(getComputedStyle(element).fontSize) : NaN;
  return Number.isFinite(pixels) ? Math.round(pixels * 100) / 100 : fallback;
}
