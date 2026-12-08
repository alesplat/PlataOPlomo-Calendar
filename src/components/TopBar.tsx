import React from 'react';
import {
  Search,
  Cloud,
  RefreshCw,
  Menu,
  X,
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
  const initials = auth.google.name
    ? auth.google.name
        .split(' ')
        .map((w) => w[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : 'G';

  const dotClass = !auth.google.connected
    ? ''
    : syncState === 'syncing'
      ? 'syncing'
      : syncState === 'error'
        ? 'error'
        : 'online';

  const driveTitle = !auth.google.connected
    ? 'Accedi a Google Drive'
    : syncState === 'syncing'
      ? 'Sincronizzazione su Google Drive...'
      : syncState === 'error'
        ? 'Sincronizzazione sospesa — tocca per riconnettere e sincronizzare ora'
        : lastSyncedLabel
          ? `Google Drive sincronizzato (${lastSyncedLabel}) — tocca per sincronizzare ora`
          : 'Sincronizza ora su Google Drive';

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

      <div className="cmd-trigger-shell">
        {onToggleMobileMenu && (
          <button
            type="button"
            className="mobile-inline-menu-btn"
            onClick={onToggleMobileMenu}
            aria-label={mobileMenuOpen ? 'Chiudi menu' : 'Apri menu'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        )}
        <button className="cmd-trigger" onClick={onOpenSearch} type="button">
          <Search size={14} className="cmd-search-icon" style={{ flexShrink: 0 }} />
          <span>Cerca note, date o riunioni...</span>
          <span className="kbd-chip">Ctrl+K</span>
        </button>
      </div>

      {/* Desktop actions (Settings moved into Sidebar) */}
      <div className="top-actions desktop-top-actions">
        {auth.google.connected ? (
          <button
            className={`pill-btn top-sync-btn ${syncState === 'error' ? 'tonal' : ''}`}
            onClick={onSyncNow}
            title={driveTitle}
            type="button"
          >
            <span className={`status-dot ${dotClass}`} />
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

      {/* Mobile right action: only Google Drive cloud icon with sync status dot */}
      <button
        type="button"
        className="settings-icon-btn mobile-drive-btn"
        onClick={() => (auth.google.connected ? onSyncNow() : onOpenSettings('account'))}
        aria-label={driveTitle}
        title={driveTitle}
      >
        <Cloud size={19} />
        <span className={`mobile-drive-status-dot status-dot ${dotClass}`} />
      </button>
    </header>
  );
};
