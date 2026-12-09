import React, { useRef, useState } from 'react';
import { Check, ChevronDown, Minus, Plus } from 'lucide-react';
import {
  FONT_FAMILY_OPTIONS,
  FONT_SIZES,
  LINE_HEIGHT_OPTIONS,
} from '../extensions/editorExtensions';
import { ToolbarPopover } from './ToolbarPopover';

interface TypographyMenuButtonProps {
  selectionFontFamily: string;
  selectionFontSize: number;
  selectionLineHeight: string;
  baseFontFamily: string;
  baseFontSize: number;
  baseLineHeight: string;
  onChangeFontFamily: (family: string) => void;
  onChangeFontSize: (size: number) => void;
  onChangeLineHeight: (lineHeight: string) => void;
}

export const TypographyMenuButton: React.FC<TypographyMenuButtonProps> = ({
  selectionFontFamily,
  selectionFontSize,
  selectionLineHeight,
  baseFontFamily,
  baseFontSize,
  baseLineHeight,
  onChangeFontFamily,
  onChangeFontSize,
  onChangeLineHeight,
}) => {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);

  const activeFontOpt =
    FONT_FAMILY_OPTIONS.find((o) => o.value === selectionFontFamily) || FONT_FAMILY_OPTIONS[0];
  const activeLhOpt =
    LINE_HEIGHT_OPTIONS.find((o) => o.value === selectionLineHeight) || LINE_HEIGHT_OPTIONS[0];

  const isCustomized =
    selectionFontFamily !== baseFontFamily ||
    selectionFontSize !== baseFontSize ||
    selectionLineHeight !== baseLineHeight;

  return (
    <div ref={anchorRef} className="m3-dropdown-anchor">
      <button
        type="button"
        className={`m3-dropdown-trigger tb-typo-trigger ${open ? 'open' : ''} ${
          isCustomized ? 'tonal' : ''
        }`}
        aria-label="Tipografia testo (carattere, dimensione, interlinea)"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`Tipografia: ${activeFontOpt.label} · ${selectionFontSize} px · ${activeLhOpt.label}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="tb-typo-glyph" style={{ fontFamily: activeFontOpt.cssFamily }}>
          Aa
        </span>
        <span className="tb-typo-size">{selectionFontSize}</span>
        <ChevronDown size={11} className={`m3-dropdown-chevron ${open ? 'open' : ''}`} />
      </button>

      <ToolbarPopover
        open={open}
        anchorRef={anchorRef}
        onClose={() => setOpen(false)}
        className="m3-dropdown-menu tb-typo-popover"
        role="dialog"
        ariaLabel="Tipografia testo"
      >
        {/* Dimensione testo */}
        <div className="tb-typo-section">
          <div className="tb-typo-section-head">
            <span className="m3-dropdown-header" style={{ padding: 0 }}>
              Dimensione
            </span>
            <div className="tb-typo-stepper">
              <button
                type="button"
                className="tb-btn tb-typo-step-btn"
                title="Riduci dimensione"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onChangeFontSize(selectionFontSize - 2)}
              >
                <Minus size={12} />
              </button>
              <span className="tb-typo-step-val">{selectionFontSize} px</span>
              <button
                type="button"
                className="tb-btn tb-typo-step-btn"
                title="Aumenta dimensione"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onChangeFontSize(selectionFontSize + 2)}
              >
                <Plus size={12} />
              </button>
            </div>
          </div>
          <div className="tb-typo-size-pills">
            {FONT_SIZES.map((sz) => {
              const isSelected = selectionFontSize === sz;
              return (
                <button
                  key={sz}
                  type="button"
                  className={`tb-typo-pill ${isSelected ? 'active' : ''}`}
                  title={sz === baseFontSize ? `${sz} px (Default nota)` : `${sz} px`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onChangeFontSize(sz)}
                >
                  {sz}
                </button>
              );
            })}
          </div>
        </div>

        {/* Interlinea */}
        <div className="tb-typo-section">
          <div className="m3-dropdown-header" style={{ padding: '0 0 6px' }}>
            Interlinea
          </div>
          <div className="tb-typo-lh-grid">
            {LINE_HEIGHT_OPTIONS.map((opt) => {
              const isSelected = selectionLineHeight === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  className={`tb-typo-lh-btn ${isSelected ? 'active' : ''}`}
                  title={`${opt.label} (${opt.value})`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onChangeLineHeight(opt.value)}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Carattere */}
        <div className="tb-typo-section">
          <div className="m3-dropdown-header" style={{ padding: '0 0 4px' }}>
            Carattere
          </div>
          <div className="m3-dropdown-scroll tb-typo-font-list">
            {FONT_FAMILY_OPTIONS.map((opt) => {
              const isSelected = selectionFontFamily === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  className={`m3-dropdown-item ${isSelected ? 'active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChangeFontFamily(opt.value);
                    setOpen(false);
                  }}
                >
                  <span className="m3-dropdown-item-main">
                    <span style={{ fontFamily: opt.cssFamily }}>{opt.label}</span>
                    {opt.value === baseFontFamily && (
                      <span className="m3-dropdown-badge">Default</span>
                    )}
                  </span>
                  {isSelected && <Check size={12} />}
                </button>
              );
            })}
          </div>
        </div>
      </ToolbarPopover>
    </div>
  );
};
