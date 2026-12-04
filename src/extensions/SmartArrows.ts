import { Extension, InputRule } from '@tiptap/core';

const ARROW_RULES: Array<{ find: RegExp; replace: string }> = [
  { find: /-->$/, replace: '→' },
  { find: /<--$/, replace: '←' },
  { find: /<->$/, replace: '↔' },
  { find: /==>$/, replace: '⇒' },
  { find: /<==$/, replace: '⇐' },
  { find: /<=>$/, replace: '⇔' },
];

export const SmartArrows = Extension.create({
  name: 'smartArrows',

  addInputRules() {
    return ARROW_RULES.map(
      ({ find, replace }) =>
        new InputRule({
          find,
          handler: ({ state, range }) => {
            // Do not auto-replace inside code boxes so literal code stays untouched
            const { $from } = state.selection;
            for (let d = $from.depth; d > 0; d--) {
              const node = $from.node(d);
              if (node.type.name === 'resizableTextBox' && node.attrs?.isCode) {
                return null;
              }
            }
            state.tr.insertText(replace, range.from, range.to);
          },
        })
    );
  },
});
