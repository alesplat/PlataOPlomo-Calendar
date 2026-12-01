import React from 'react';
import { Search, Cloud, RefreshCw, Sun, Moon, Settings } from 'lucide-react';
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
        <div className="brand-mark brand-mark-img">
          <img src="./icon-192.png" alt="Giorno" />
        </div>
        <span className="brand-name">Giorno</span>
      </div>

      <button className="cmd-trigger" onClick={onOpenSearch} type="button">
        <Search size={14} />
        <span>Cerca note, date o riunioni...</span>
        <span className="kbd-chip">Ctrl+K</span>
      </button>

      <div className="top-actions">
        {auth.google.connected ? (
          <button
            className="pill-btn"
            onClick={onSyncNow}
            title={lastSyncedLabel ? `Ultimo sync: ${lastSyncedLabel}` : 'Sincronizza ora su Google Drive'}
            type="button"
          >
            <span
              className={`status-dot ${
                syncState === 'syncing' ? 'syncing' : syncState === 'error' ? '' : 'online'
              }`}
            />
            {syncState === 'syncing' ? (
              <>
                <RefreshCw size={12} className="spin" /> Sincronizzazione...
              </>
            ) : (
              <>
                <Cloud size={13} /> Drive
              </>
            )}
          </button>
        ) : (
          <button className="pill-btn tonal" onClick={onOpenSettings} type="button">
            <Cloud size={13} /> Accedi Google Drive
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
