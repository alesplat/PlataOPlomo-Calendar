import { Extension } from '@tiptap/core';

export type TextAlignment = 'left' | 'center' | 'right';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    textAlign: {
      setTextAlign: (alignment: TextAlignment) => ReturnType;
      unsetTextAlign: () => ReturnType;
    };
  }
}

export const TextAlign = Extension.create({
  name: 'textAlign',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph'],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (element) => {
              const align = element.style.textAlign;
              if (align === 'center' || align === 'right' || align === 'left') {
                return align === 'left' ? null : align;
              }
              return null;
            },
            renderHTML: (attributes) => {
              if (!attributes.textAlign || attributes.textAlign === 'left') {
                return {};
              }
              return { style: `text-align: ${attributes.textAlign}` };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setTextAlign:
        (alignment: TextAlignment) =>
        ({ commands }) => {
          if (alignment === 'left') {
            return commands.resetAttributes('paragraph', 'textAlign');
          }
          return commands.updateAttributes('paragraph', { textAlign: alignment });
        },
      unsetTextAlign:
        () =>
        ({ commands }) =>
          commands.resetAttributes('paragraph', 'textAlign'),
    };
  },
});
