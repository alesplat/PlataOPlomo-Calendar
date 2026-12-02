import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { handleOAuthPopupCallbackIfPresent } from './services/webOAuth';
import { isTauriRuntime } from './services/backend';
import './styles/m3-expressive.css';

// If this window was opened as an OAuth popup redirect, hand token back to opener and close.
const isPopupCallback = handleOAuthPopupCallbackIfPresent();

if (!isPopupCallback) {
  // Register PWA Service Worker when running in browser/Edge/Chrome and keep it fresh
  if (!isTauriRuntime() && 'serviceWorker' in navigator) {
    let reloadedForNewSw = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadedForNewSw) return;
      reloadedForNewSw = true;
      window.location.reload();
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          reg.update().catch(() => {});
          window.addEventListener('focus', () => {
            reg.update().catch(() => {});
          });
        })
        .catch(() => {});
    });
  }

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
