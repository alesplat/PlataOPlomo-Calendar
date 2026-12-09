import React, { useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { ChevronDown, List, X } from 'lucide-react';
import {
  BULLET_STYLE_OPTIONS,
  type BulletStyleKey,
} from '../extensions/BulletListStyle';
import { ToolbarPopover } from './ToolbarPopover';

interface BulletListButtonProps {
  editor: Editor | null;
  iconSize?: number;
  onApplied?: () => void;
}

export const BulletListButton: React.FC<BulletListButtonProps> = ({
  editor,
  iconSize = 14,
  onApplied,
}) => {
  const [open, setOpen] = useState(false);
  const [lastStyle, setLastStyle] = useState<BulletStyleKey>('disc');
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const ready = Boolean(editor && !editor.isDestroyed);
  const isBulletActive = ready && editor!.isActive('bulletList');
  const activeStyle: BulletStyleKey = isBulletActive
    ? ((editor!.getAttributes('bulletList')?.bulletStyle as BulletStyleKey) || 'disc')
    : lastStyle;

  const handleToggleDefault = () => {
    if (!editor || editor.isDestroyed) return;
    if (editor.isActive('bulletList')) {
      editor.chain().focus().toggleBulletList().run();
    } else {
      editor.chain().focus().setBulletListStyle(lastStyle).run();
    }
    onApplied?.();
  };

  const handleSelectStyle = (style: BulletStyleKey) => {
    if (!editor || editor.isDestroyed) return;
    setLastStyle(style);
    editor.chain().focus().setBulletListStyle(style).run();
    setOpen(false);
    onApplied?.();
  };

  const handleRemoveBullets = () => {
    if (!editor || editor.isDestroyed) return;
    if (editor.isActive('bulletList')) {
      editor.chain().focus().toggleBulletList().run();
    }
    setOpen(false);
    onApplied?.();
  };

  return (
    <div ref={wrapRef} className="m3-dropdown-anchor tb-split-anchor">
      <div className={`tb-split-group ${isBulletActive || open ? 'active' : ''}`}>
        <button
          type="button"
          className={`tb-btn tb-split-main ${isBulletActive ? 'active' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleToggleDefault}
          title="Elenco puntato (clicca la freccia per scegliere lo stile)"
        >
          <List size={iconSize} />
        </button>
        <button
          type="button"
          className={`tb-btn tb-split-caret ${open ? 'active' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setOpen((v) => !v)}
          title="Scegli stile punto elenco"
          aria-label="Scegli stile punto elenco"
          aria-haspopup="menu"
          aria-expanded={open}
        >
          <ChevronDown size={10} />
        </button>
      </div>

      <ToolbarPopover
        open={open}
        anchorRef={wrapRef}
        onClose={() => setOpen(false)}
        className="m3-dropdown-menu bullet-picker-menu"
      >
        <div className="m3-dropdown-header">Stile elenco puntato</div>
        <div className="bullet-picker-grid" role="menu" aria-label="Stili elenco puntato">
          {BULLET_STYLE_OPTIONS.map((opt) => {
            const selected = isBulletActive && activeStyle === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                role="menuitem"
                className={`bullet-picker-tile ${selected ? 'active' : ''}`}
                title={opt.label}
                onClick={() => handleSelectStyle(opt.key)}
              >
                <span className="bullet-picker-preview" aria-hidden="true">
                  <span className="bullet-preview-row">
                    <span className="bullet-preview-sym">{opt.symbol}</span>
                    <span className="bullet-preview-bar" />
                  </span>
                  <span className="bullet-preview-row">
                    <span className="bullet-preview-sym">{opt.symbol}</span>
                    <span className="bullet-preview-bar short" />
                  </span>
                </span>
                <span className="bullet-picker-label">{opt.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            role="menuitem"
            className={`bullet-picker-tile none-tile ${!isBulletActive ? 'muted' : ''}`}
            title="Nessun elenco puntato"
            onClick={handleRemoveBullets}
          >
            <span className="bullet-picker-preview none-preview" aria-hidden="true">
              <X size={16} />
            </span>
            <span className="bullet-picker-label">Nessuno</span>
          </button>
        </div>
      </ToolbarPopover>
    </div>
  );
};
