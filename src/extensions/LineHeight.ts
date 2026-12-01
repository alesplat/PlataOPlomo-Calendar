import { Extension } from '@tiptap/core';

export const DEFAULT_LINE_HEIGHT = '1.2';

const PARAGRAPH_GAP_BY_LINE_HEIGHT: Record<string, string> = {
  '1.2': '4px',
  '1.5': '8px',
  '1.85': '12px',
  '2.15': '16px',
};

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    lineHeight: {
      setLineHeight: (lineHeight: string) => ReturnType;
      unsetLineHeight: () => ReturnType;
    };
  }
}

export const LineHeight = Extension.create({
  name: 'lineHeight',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph'],
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (element) => element.style.lineHeight || null,
            renderHTML: (attributes) => {
              if (!attributes.lineHeight || attributes.lineHeight === DEFAULT_LINE_HEIGHT) {
                return {};
              }
              const gap = PARAGRAPH_GAP_BY_LINE_HEIGHT[attributes.lineHeight];
              const style = gap
                ? `line-height: ${attributes.lineHeight}; margin-bottom: ${gap}`
                : `line-height: ${attributes.lineHeight}`;
              return { style };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setLineHeight:
        (lineHeight: string) =>
        ({ commands }) => {
          if (lineHeight === DEFAULT_LINE_HEIGHT) {
            return commands.resetAttributes('paragraph', 'lineHeight');
          }
          return commands.updateAttributes('paragraph', { lineHeight });
        },
      unsetLineHeight:
        () =>
        ({ commands }) =>
          commands.resetAttributes('paragraph', 'lineHeight'),
    };
  },
});
