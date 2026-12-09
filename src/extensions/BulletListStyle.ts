import { Extension } from '@tiptap/core';

export type BulletStyleKey =
  | 'disc'
  | 'circle'
  | 'square'
  | 'dash'
  | 'arrow'
  | 'diamond'
  | 'check';

export interface BulletStyleOption {
  key: BulletStyleKey;
  label: string;
  symbol: string;
}

export const BULLET_STYLE_OPTIONS: BulletStyleOption[] = [
  { key: 'disc', label: 'Punto pieno', symbol: '•' },
  { key: 'circle', label: 'Cerchio vuoto', symbol: '○' },
  { key: 'square', label: 'Quadratino', symbol: '▪' },
  { key: 'dash', label: 'Trattino', symbol: '–' },
  { key: 'arrow', label: 'Freccia', symbol: '➢' },
  { key: 'diamond', label: 'Rombo', symbol: '❖' },
  { key: 'check', label: 'Spunta', symbol: '✓' },
];

const VALID_KEYS = new Set<string>(BULLET_STYLE_OPTIONS.map((o) => o.key));

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    bulletListStyle: {
      setBulletListStyle: (style: BulletStyleKey) => ReturnType;
    };
  }
}

export const BulletListStyle = Extension.create({
  name: 'bulletListStyle',

  addGlobalAttributes() {
    return [
      {
        types: ['bulletList'],
        attributes: {
          bulletStyle: {
            default: 'disc',
            parseHTML: (element) => {
              const raw = element.getAttribute('data-bullet-style') || 'disc';
              return VALID_KEYS.has(raw) ? raw : 'disc';
            },
            renderHTML: (attributes) => {
              const style =
                typeof attributes.bulletStyle === 'string' && VALID_KEYS.has(attributes.bulletStyle)
                  ? attributes.bulletStyle
                  : 'disc';
              if (style === 'disc') return {};
              return { 'data-bullet-style': style };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setBulletListStyle:
        (style: BulletStyleKey) =>
        ({ editor, chain }) => {
          const safeStyle: BulletStyleKey = VALID_KEYS.has(style) ? style : 'disc';
          if (!editor.isActive('bulletList')) {
            return chain()
              .focus()
              .toggleBulletList()
              .updateAttributes('bulletList', { bulletStyle: safeStyle })
              .run();
          }
          return chain().focus().updateAttributes('bulletList', { bulletStyle: safeStyle }).run();
        },
    };
  },
});
