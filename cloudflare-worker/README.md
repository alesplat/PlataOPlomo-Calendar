# myLife OAuth Cloudflare Worker (Login Google Permanente — Gratis)

Questo micro-worker (piano gratuito Cloudflare: 100.000 richieste/giorno, nessuna carta di credito) gestisce in modo sicuro lo scambio e il rinnovo automatico del `refresh_token` Google, così la web-app **myLife** resta connessa a Google Drive e Calendar senza chiedere di riconnettersi ogni ora.

## Come pubblicarlo in 3 minuti (dal browser, senza terminale)

1. Vai su [dash.cloudflare.com](https://dash.cloudflare.com) (crea un account gratuito se non lo hai).
2. Nel menu a sinistra clicca **Workers & Pages** → **Create** → **Create Worker** → dagli il nome `giorno-oauth-worker` → clicca **Deploy**.
3. Clicca **Edit code**, cancella tutto il codice di esempio e incolla il contenuto di `cloudflare-worker/worker.js`, poi clicca **Deploy**.
4. Torna nella scheda del Worker → **Settings** → **Variables and Secrets** → aggiungi questi 3 **Secret** (cliccando *Add* → tipo **Secret**):
   - `GOOGLE_CLIENT_ID`: `373246705745-6orft54279bn4n01uqvtfac5ql6qkend.apps.googleusercontent.com`
   - `GOOGLE_CLIENT_SECRET`: il tuo Client Secret (lo trovi nella Google Cloud Console → Credenziali → il tuo Client ID Web)
   - `TOKEN_ENCRYPTION_KEY`: una password lunga casuale qualsiasi (almeno 32 caratteri)
5. Copia l'URL del tuo Worker (es. `https://giorno-oauth-worker.<tuo-subdominio>.workers.dev`).
6. In **myLife** → **Impostazioni → Account & Sync → Configurazione Client ID OAuth**, incolla l'URL nel campo **Cloudflare Worker URL**, clicca **Salva**, poi **Disconnetti** e rifai **Accedi Google** una sola volta.

> **Suggerimento**: una volta che hai l'URL del tuo Worker, puoi anche darmelo così lo imposto come predefinito nel codice per tutti i tuoi dispositivi e i tuoi tester!
