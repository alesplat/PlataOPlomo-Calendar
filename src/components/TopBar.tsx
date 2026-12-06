import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  Cloud,
  RefreshCw,
  Settings,
  Menu,
  X,
  MoreHorizontal,
  User,
} from 'lucide-react';
import type { AuthStatus } from '../types';

interface TopBarProps {
  auth: AuthStatus;
  syncState: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncedLabel: string | null;
  onSyncNow: () => void;
  onOpenSearch: () => void;
  onOpenSettings: (tab?: 'preferences' | 'account') => void;
  mobileMenuOpen?: boolean;
  onToggleMobileMenu?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  auth,
  syncState,
  lastSyncedLabel,
  onSyncNow,
  onOpenSearch,
  onOpenSettings,
  mobileMenuOpen = false,
  onToggleMobileMenu,
}) => {
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const mobileMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!mobileMoreOpen) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (mobileMoreRef.current && !mobileMoreRef.current.contains(e.target as Node)) {
        setMobileMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMoreOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [mobileMoreOpen]);

  const initials = auth.google.name
    ? auth.google.name
        .split(' ')
        .map((w) => w[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : 'G';

  return (
    <header className="top-bar">
      <div className="brand">
        {onToggleMobileMenu && (
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={onToggleMobileMenu}
            aria-label={mobileMenuOpen ? 'Chiudi menu sezioni' : 'Apri menu sezioni'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        )}
        <div className="brand-mark brand-mark-img">
          <img src="./icon-192.png" alt="Giorno" />
        </div>
        <span className="brand-name">Giorno</span>
      </div>

      <button className="cmd-trigger" onClick={onOpenSearch} type="button">
        <Search size={14} style={{ flexShrink: 0 }} />
        <span>Cerca note, date o riunioni...</span>
        <span className="kbd-chip">Ctrl+K</span>
      </button>

      {/* Desktop full actions */}
      <div className="top-actions desktop-top-actions">
        {auth.google.connected ? (
          <button
            className={`pill-btn top-sync-btn ${syncState === 'error' ? 'tonal' : ''}`}
            onClick={onSyncNow}
            title={
              syncState === 'error'
                ? 'Sincronizzazione sospesa — clicca per riconnettere e sincronizzare ora'
                : lastSyncedLabel
                  ? `Ultimo sync: ${lastSyncedLabel}`
                  : 'Sincronizza ora su Google Drive'
            }
            type="button"
          >
            <span
              className={`status-dot ${
                syncState === 'syncing'
                  ? 'syncing'
                  : syncState === 'error'
                    ? 'error'
                    : 'online'
              }`}
            />
            {syncState === 'syncing' ? (
              <>
                <RefreshCw size={12} className="spin" />
                <span className="sync-label">Sincronizzazione...</span>
              </>
            ) : syncState === 'error' ? (
              <>
                <Cloud size={13} />
                <span className="sync-label">Riconnetti Drive</span>
              </>
            ) : (
              <>
                <Cloud size={13} />
                <span className="sync-label">Drive</span>
              </>
            )}
          </button>
        ) : (
          <button
            className="pill-btn tonal top-sync-btn"
            onClick={() => onOpenSettings('account')}
            type="button"
          >
            <Cloud size={13} />
            <span className="sync-label">Accedi Google Drive</span>
          </button>
        )}

        <button
          className="settings-icon-btn"
          onClick={() => onOpenSettings('preferences')}
          title="Impostazioni (tema, font interfaccia, font note)"
          aria-label="Impostazioni"
          type="button"
        >
          <Settings size={15} />
        </button>

        <button
          className="avatar-btn"
          onClick={() => onOpenSettings('account')}
          title="Account, Google Drive e Calendari OAuth"
          type="button"
        >
          {auth.google.avatarUrl ? (
            <img src={auth.google.avatarUrl} alt={auth.google.name || 'Account'} />
          ) : auth.google.connected ? (
            initials
          ) : (
            <Cloud size={14} />
          )}
        </button>
      </div>

      {/* Mobile compact overflow menu */}
      <div className="m3-dropdown-anchor mobile-top-more" ref={mobileMoreRef}>
        <button
          type="button"
          className={`settings-icon-btn mobile-top-more-btn ${mobileMoreOpen ? 'active' : ''}`}
          onClick={() => setMobileMoreOpen((v) => !v)}
          aria-label="Altre opzioni"
          aria-expanded={mobileMoreOpen}
          title="Altre opzioni (Drive, Impostazioni, Account)"
        >
          <MoreHorizontal size={18} />
          {syncState === 'error' && <span className="mobile-more-badge-dot error" />}
          {syncState === 'syncing' && <span className="mobile-more-badge-dot syncing" />}
        </button>

        {mobileMoreOpen && (
          <div className="m3-dropdown-menu right-aligned mobile-topbar-menu" role="menu">
            <div className="m3-dropdown-header">Opzioni</div>
            {auth.google.connected ? (
              <button
                type="button"
                role="menuitem"
                className="m3-dropdown-item"
                onClick={() => {
                  setMobileMoreOpen(false);
                  onSyncNow();
                }}
              >
                <span className="m3-dropdown-item-main">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                    <span
                      className={`status-dot ${
                        syncState === 'syncing'
                          ? 'syncing'
                          : syncState === 'error'
                            ? 'error'
                            : 'online'
                      }`}
                    />
                    {syncState === 'syncing'
                      ? 'Sincronizzazione...'
                      : syncState === 'error'
                        ? 'Riconnetti Google Drive'
                        : 'Sincronizza Drive'}
                  </span>
                  {lastSyncedLabel && (
                    <span className="m3-dropdown-badge">{lastSyncedLabel}</span>
                  )}
                </span>
              </button>
            ) : (
              <button
                type="button"
                role="menuitem"
                className="m3-dropdown-item"
                onClick={() => {
                  setMobileMoreOpen(false);
                  onOpenSettings('account');
                }}
              >
                <span className="m3-dropdown-item-main">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                    <Cloud size={14} /> Accedi a Google Drive
                  </span>
                </span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className="m3-dropdown-item"
              onClick={() => {
                setMobileMoreOpen(false);
                onOpenSettings('preferences');
              }}
            >
              <span className="m3-dropdown-item-main">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <Settings size={14} /> Impostazioni
                </span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="m3-dropdown-item"
              onClick={() => {
                setMobileMoreOpen(false);
                onOpenSettings('account');
              }}
            >
              <span className="m3-dropdown-item-main">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <User size={14} /> Account e Calendari
                </span>
              </span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
