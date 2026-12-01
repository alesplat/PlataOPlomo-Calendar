import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import { FontSize } from './FontSize';
import { LineHeight } from './LineHeight';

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

export const EDITOR_EXTENSIONS = [
  StarterKit.configure({
    heading: false,
  }),
  Underline,
  FontSize,
  LineHeight,
  TaskList,
  TaskItem.configure({
    nested: true,
  }),
  Placeholder.configure({
    placeholder:
      'Inizia a scrivere i tuoi appunti... Seleziona parole o righe per cambiare dimensione, interlinea o formattazione.',
  }),
];
