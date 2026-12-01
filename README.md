# Giorno — App Desktop & PWA per la Giornata Lavorativa

Applicazione leggera in stile **Google Material 3 Expressive** utilizzabile in **due modalità**:
1. **PWA installabile da Edge / Chrome (consigliata per PC aziendali — zero `.exe`, zero avvisi antivirus):** pubblicabile gratis su **GitHub Pages** con un clic.
2. **App Desktop nativa Windows (Tauri v2 + Rust + SQLite):** installer `.msi` o eseguibile `giorno.exe`.

## Funzionalità principali

- **Material 3 Expressive per PC:** superfici tonali, tema **chiaro** (default) e **scuro**, colori tonali dinamici per ogni sezione e ricerca rapida `Ctrl+K`.
- **Calendario compatto multi-granularità:** vista **Mese | Sett. | Giorno**, pulsante **Oggi** e pallini sui giorni con note.
- **Sezioni personalizzate con calendario interno:** oltre a **Giornata**, puoi creare sezioni personalizzate (*Progetto Alpha*, *Clienti*, ecc.) ognuna con il proprio calendario filtrato.
- **Editor ricco (TipTap):** **grassetto** (`Ctrl+B`), *corsivo* (`Ctrl+I`), <u>sottolineato</u> (`Ctrl+U`), ~~barrato~~ (`Ctrl+Shift+S`), **checkbox interattive** ed elenchi puntati.
- **Google Drive Sync & Google Calendar OAuth 2.0:** salva e sincronizza automaticamente le note in `appDataFolder/giorno-sync.json` su Google Drive e importa gli appuntamenti da Google Calendar API v3.
- **Microsoft Teams OAuth 2.0 (Graph API):** importa le riunioni Teams da `/me/calendarView`.

---

## Pubblicazione PWA su GitHub Pages (zero `.exe`)

Il workflow `.github/workflows/deploy-pwa.yml` pubblica automaticamente l'app su GitHub Pages a ogni push su `main`:

1. Su GitHub vai su **Settings → Pages**.
2. Sotto **Build and deployment → Source**, scegli **GitHub Actions**.
3. Al termine del workflow **Deploy Giorno PWA to GitHub Pages**, apri l'URL generato (es. `https://alesplat.github.io/PlataOPlomo-Calendar/`) in **Microsoft Edge** o **Chrome**.
4. Clicca sull'icona **"Installa Giorno"** nella barra degli indirizzi: verrà aggiunta come app desktop autonoma su Windows (senza barra del browser e senza alcun `.exe`).

---

## Configurazione OAuth 2.0 per la PWA

### 1. Google (Drive + Calendar)
1. Su [Google Cloud Console](https://console.cloud.google.com/) abilita **Google Drive API** e **Google Calendar API**.
2. In **Credenziali → Crea credenziali → ID client OAuth**, scegli **Applicazione Web**.
3. Aggiungi l'URL della tua PWA (mostrato dentro l'app, es. `https://alesplat.github.io/PlataOPlomo-Calendar/`) sia in **Origini JavaScript autorizzate** (solo `https://alesplat.github.io`) sia in **URI di reindirizzamento autorizzati**.
4. Incolla il **Client ID** in Giorno (non serve Client Secret in modalità PWA).

### 2. Microsoft Teams (Graph API)
1. Su [Azure Portal](https://portal.azure.com/) → **Registrazioni app → Nuova registrazione**.
2. Piattaforma: **Applicazione a pagina singola (SPA)** con URI di reindirizzamento uguale all'URL della tua PWA.
3. Autorizzazioni API (delegate Microsoft Graph): `User.Read`, `Calendars.Read`.
4. Incolla l'**ID applicazione (client)** nelle Impostazioni di Giorno e clicca **Collega Teams**.
