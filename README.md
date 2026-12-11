# myLife — App Desktop & PWA per la Giornata Lavorativa

Applicazione leggera in stile **Google Material 3 Expressive** utilizzabile in **due modalità**:
1. **PWA installabile da Edge / Chrome (consigliata per PC aziendali — zero `.exe`, zero avvisi antivirus):** pubblicabile gratis su **GitHub Pages** con un clic.
2. **App Desktop nativa Windows (Tauri v2 + Rust + SQLite):** installer `.msi` o eseguibile `mylife.exe`.

## Funzionalità principali

- **Material 3 Expressive per PC:** superfici tonali, tema **chiaro** (default) e **scuro**, colori tonali dinamici per ogni sezione e ricerca rapida `Ctrl+K`.
- **Calendario compatto multi-granularità:** vista **Mese | Sett. | Giorno**, pulsante **Oggi** e pallini sui giorni con note.
- **Sezioni personalizzate con calendario interno:** oltre a **Giornata**, puoi creare sezioni personalizzate (*Progetto Alpha*, *Clienti*, ecc.) ognuna con il proprio calendario filtrato.
- **Editor ricco (TipTap):** **grassetto** (`Ctrl+B`), *corsivo* (`Ctrl+I`), <u>sottolineato</u> (`Ctrl+U`), ~~barrato~~ (`Ctrl+Shift+S`), **checkbox interattive** ed elenchi puntati.
- **Google Drive Sync & Google Calendar OAuth 2.0:** salva e sincronizza automaticamente le note in `appDataFolder/giorno-sync.json` su Google Drive e importa gli appuntamenti da Google Calendar API v3.
- **Microsoft Teams OAuth 2.0 (Graph API):** importa le riunioni Teams da `/me/calendarView`.

---

## Pubblicazione PWA su GitHub Pages (zero `.exe`)

Il workflow `.github/workflows/deploy-pwa.yml` pubblica automaticamente l'app su GitHub Pages a ogni push su `main` o `dev`. Quando il repository GitHub avrà il nome `myLife`, GitHub Pages servirà la versione principale su `https://alesplat.github.io/myLife/` e la versione di test su `https://alesplat.github.io/myLife/dev/`.

1. Su GitHub vai su **Settings → Pages**.
2. Sotto **Build and deployment → Source**, scegli **GitHub Actions**.
3. Al termine del workflow **Deploy myLife PWA to GitHub Pages**, apri l'URL indicato nella pagina del deploy in **Microsoft Edge** o **Chrome**.
4. Clicca sull'icona **"Installa myLife"** nella barra degli indirizzi: verrà aggiunta come app desktop autonoma su Windows (senza barra del browser e senza alcun `.exe`).

---

## Configurazione OAuth 2.0 per la PWA

### 1. Google (Drive + Calendar)
1. Su [Google Cloud Console](https://console.cloud.google.com/) abilita **Google Drive API** e **Google Calendar API**.
2. In **Credenziali → Crea credenziali → ID client OAuth**, scegli **Applicazione Web**.
3. In **Origini JavaScript autorizzate**, aggiungi `https://alesplat.github.io`. In **URI di reindirizzamento autorizzati**, aggiungi l’URL esatto di ciascuna versione usata, con la barra finale. Per il sito myLife gli URL sono `https://alesplat.github.io/myLife/` e `https://alesplat.github.io/myLife/dev/`.
4. Incolla il **Client ID** in myLife (non serve Client Secret in modalità PWA).

### 2. Microsoft Teams (Graph API)
1. Su [Azure Portal](https://portal.azure.com/) → **Registrazioni app → Nuova registrazione**.
2. Piattaforma **Applicazione a pagina singola (SPA)**. Usa gli stessi URI di reindirizzamento della PWA, con la barra finale.
3. Autorizzazioni API (delegate Microsoft Graph): `User.Read`, `Calendars.Read`.
4. Incolla l'**ID applicazione (client)** nelle Impostazioni di myLife e clicca **Collega Teams**.
