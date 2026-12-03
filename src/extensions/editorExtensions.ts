import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import { FontSize } from './FontSize';
import { LineHeight } from './LineHeight';
import { ResizableImage, insertImageFileIntoEditor } from './ResizableImage';
import { ResizableTextBox, insertTextBoxIntoEditor } from './ResizableTextBox';
import {
  MultiSelection,
  hasMultiSelection,
  setFontSizeAcrossSelections,
  setLineHeightAcrossSelections,
  toggleMarkAcrossSelections,
} from './MultiSelection';
import { DateSectionBlock } from './DateSectionBlock';

export {
  insertImageFileIntoEditor,
  insertTextBoxIntoEditor,
  hasMultiSelection,
  toggleMarkAcrossSelections,
  setFontSizeAcrossSelections,
  setLineHeightAcrossSelections,
};

export const FONT_SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 24, 28, 32];
export const DEFAULT_FONT_SIZE = 13;

export interface LineHeightOption {
  value: string;
  label: string;
}

export const LINE_HEIGHT_OPTIONS: LineHeightOption[] = [
  { value: '1.2', label: 'Compatta' },
  { value: '1.5', label: 'Normale' },
  { value: '1.85', label: 'Ampia' },
  { value: '2.15', label: 'Doppia' },
];

const SmartTaskItem = TaskItem.extend({
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Backspace: () => {
        const { state } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const { $from } = selection;
        // At the start of an empty paragraph inside a taskItem, lift it out as a normal paragraph
        // instead of merging it into the previous (possibly checked/strikethrough) taskItem.
        if ($from.parentOffset !== 0 || $from.parent.content.size !== 0) return false;
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name === 'taskItem') {
            return this.editor.commands.liftListItem('taskItem');
          }
        }
        return false;
      },
    };
  },
});

export const EDITOR_EXTENSIONS = [
  StarterKit.configure({
    heading: false,
  }),
  Underline,
  FontSize,
  LineHeight,
  TaskList,
  SmartTaskItem.configure({
    nested: true,
  }),
  Table.configure({
    resizable: true,
  }),
  TableRow,
  TableHeader,
  TableCell,
  ResizableImage,
  ResizableTextBox,
  MultiSelection,
  DateSectionBlock,
];
