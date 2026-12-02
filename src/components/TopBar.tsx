import React from 'react';
import { Search, Cloud, RefreshCw, Sun, Moon, Settings, Menu, X } from 'lucide-react';
import type { AuthStatus, ThemeMode } from '../types';

interface TopBarProps {
  theme: ThemeMode;
  onToggleTheme: (next: ThemeMode) => void;
  auth: AuthStatus;
  syncState: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncedLabel: string | null;
  onSyncNow: () => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  mobileMenuOpen?: boolean;
  onToggleMobileMenu?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  theme,
  onToggleTheme,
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

      <div className="top-actions">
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
          <button className="pill-btn tonal top-sync-btn" onClick={onOpenSettings} type="button">
            <Cloud size={13} />
            <span className="sync-label">Accedi Google Drive</span>
          </button>
        )}

        <div className="theme-toggle" role="group" aria-label="Tema chiaro o scuro">
          <button
            type="button"
            className={`theme-opt ${theme === 'light' ? 'active' : ''}`}
            onClick={() => onToggleTheme('light')}
            title="Tema chiaro"
          >
            <Sun size={14} />
          </button>
          <button
            type="button"
            className={`theme-opt ${theme === 'dark' ? 'active' : ''}`}
            onClick={() => onToggleTheme('dark')}
            title="Tema scuro"
          >
            <Moon size={14} />
          </button>
        </div>

        <button
          className="avatar-btn"
          onClick={onOpenSettings}
          title="Account, Google Drive e Calendari OAuth"
          type="button"
        >
          {auth.google.avatarUrl ? (
            <img src={auth.google.avatarUrl} alt={auth.google.name || 'Account'} />
          ) : auth.google.connected ? (
            initials
          ) : (
            <Settings size={14} />
          )}
        </button>
      </div>
    </header>
  );
};
