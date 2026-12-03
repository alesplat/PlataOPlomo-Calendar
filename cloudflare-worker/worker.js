/**
 * Giorno OAuth Refresh Worker (Cloudflare Workers — Free Tier)
 *
 * Keeps users permanently signed in to Google Drive & Calendar on the static GitHub Pages PWA
 * without ever exposing GOOGLE_CLIENT_SECRET or raw refresh_token to browser JavaScript.
 *
 * Required Cloudflare Secrets (Settings -> Variables and Secrets):
 *   - GOOGLE_CLIENT_ID      : Your Google Web OAuth Client ID
 *   - GOOGLE_CLIENT_SECRET  : Your Google Web OAuth Client Secret
 *   - TOKEN_ENCRYPTION_KEY  : Any random 32+ character string (used for AES-256-GCM encryption)
 *
 * Optional Environment Variable:
 *   - ALLOWED_ORIGINS       : Comma-separated origins (default: "https://alesplat.github.io,http://localhost:5173")
 */

const DEFAULT_ALLOWED_ORIGINS = [
  'https://alesplat.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

function getAllowedOrigins(env) {
  if (env.ALLOWED_ORIGINS && typeof env.ALLOWED_ORIGINS === 'string') {
    return env.ALLOWED_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return DEFAULT_ALLOWED_ORIGINS;
}

function buildCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = getAllowedOrigins(env);
  const allowOrigin = allowed.includes(origin) ? origin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Credentials': 'true',
    Vary: 'Origin',
  };
}

function jsonResponse(data, status, request, env, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...buildCorsHeaders(request, env),
      ...extraHeaders,
    },
  });
}

function base64UrlEncode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveAesKey(secret) {
  const enc = new TextEncoder();
  const hash = await crypto.subtle.digest('SHA-256', enc.encode(secret));
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptPayload(payloadObj, secret) {
  const key = await deriveAesKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payloadObj));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  );
  const combined = new Uint8Array(iv.length + ciphertext.length);
  combined.set(iv, 0);
  combined.set(ciphertext, iv.length);
  return base64UrlEncode(combined);
}

async function decryptPayload(tokenStr, secret) {
  const key = await deriveAesKey(secret);
  const combined = base64UrlDecode(tokenStr);
  if (combined.length <= 12) throw new Error('Invalid encrypted session');
  const iv = combined.slice(0, 12);
  const ciphertext = combined.slice(12);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  return JSON.parse(new TextDecoder().decode(plainBuf));
}

function readCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return rest.join('=');
  }
  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: buildCorsHeaders(request, env) });
    }

    if (url.pathname === '/health' && request.method === 'GET') {
      return jsonResponse(
        {
          ok: true,
          configured: Boolean(
            env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.TOKEN_ENCRYPTION_KEY
          ),
        },
        200,
        request,
        env
      );
    }

    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.TOKEN_ENCRYPTION_KEY) {
      return jsonResponse(
        { error: 'Worker non configurato: mancano i secrets OAuth su Cloudflare.' },
        500,
        request,
        env
      );
    }

    // 1. Exchange authorization code (+ PKCE verifier) for access_token + encrypted refresh_token
    if (url.pathname === '/oauth/exchange' && request.method === 'POST') {
      try {
        const body = await request.json();
        const code = String(body.code || '').trim();
        const redirectUri = String(body.redirect_uri || '').trim();
        const codeVerifier = String(body.code_verifier || '').trim();
        if (!code || !redirectUri) {
          return jsonResponse({ error: 'Parametri code o redirect_uri mancanti.' }, 400, request, env);
        }

        const params = new URLSearchParams({
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          code,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        });
        if (codeVerifier) {
          params.set('code_verifier', codeVerifier);
        }

        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: params,
        });
        const tokenData = await tokenRes.json();
        if (!tokenRes.ok || !tokenData.access_token) {
          return jsonResponse(
            {
              error: tokenData.error_description || tokenData.error || 'Scambio codice Google fallito.',
            },
            tokenRes.status || 400,
            request,
            env
          );
        }

        let encryptedSession = null;
        const extraHeaders = {};
        if (tokenData.refresh_token) {
          encryptedSession = await encryptPayload(
            { rt: tokenData.refresh_token, createdAt: Date.now() },
            env.TOKEN_ENCRYPTION_KEY
          );
          extraHeaders['Set-Cookie'] =
            `giorno_rt=${encryptedSession}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=31536000`;
        }

        return jsonResponse(
          {
            access_token: tokenData.access_token,
            expires_in: tokenData.expires_in || 3600,
            encrypted_session: encryptedSession,
          },
          200,
          request,
          env,
          extraHeaders
        );
      } catch (err) {
        return jsonResponse({ error: String(err?.message || err) }, 500, request, env);
      }
    }

    // 2. Silently refresh access_token using encrypted refresh_token (body or HttpOnly cookie)
    if (url.pathname === '/oauth/refresh' && request.method === 'POST') {
      try {
        let body = {};
        try {
          body = await request.json();
        } catch {
          body = {};
        }

        const encryptedToken =
          (typeof body.encrypted_session === 'string' && body.encrypted_session.trim()) ||
          readCookie(request, 'giorno_rt');

        if (!encryptedToken) {
          return jsonResponse({ error: 'Nessuna sessione salvata trovata.' }, 401, request, env);
        }

        let decrypted;
        try {
          decrypted = await decryptPayload(encryptedToken, env.TOKEN_ENCRYPTION_KEY);
        } catch {
          return jsonResponse({ error: 'Sessione cifrata non valida.' }, 401, request, env);
        }

        if (!decrypted?.rt) {
          return jsonResponse({ error: 'Refresh token mancante.' }, 401, request, env);
        }

        const params = new URLSearchParams({
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          refresh_token: decrypted.rt,
          grant_type: 'refresh_token',
        });

        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: params,
        });
        const tokenData = await tokenRes.json();
        if (!tokenRes.ok || !tokenData.access_token) {
          return jsonResponse(
            {
              error: tokenData.error_description || tokenData.error || 'Rinnovo token scaduto.',
            },
            401,
            request,
            env
          );
        }

        let nextEncryptedSession = encryptedToken;
        const extraHeaders = {};
        if (tokenData.refresh_token && tokenData.refresh_token !== decrypted.rt) {
          nextEncryptedSession = await encryptPayload(
            { rt: tokenData.refresh_token, createdAt: Date.now() },
            env.TOKEN_ENCRYPTION_KEY
          );
          extraHeaders['Set-Cookie'] =
            `giorno_rt=${nextEncryptedSession}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=31536000`;
        }

        return jsonResponse(
          {
            access_token: tokenData.access_token,
            expires_in: tokenData.expires_in || 3600,
            encrypted_session: nextEncryptedSession,
          },
          200,
          request,
          env,
          extraHeaders
        );
      } catch (err) {
        return jsonResponse({ error: String(err?.message || err) }, 500, request, env);
      }
    }

    // 3. Logout: revoke refresh token and clear cookie
    if (url.pathname === '/oauth/logout' && request.method === 'POST') {
      try {
        let body = {};
        try {
          body = await request.json();
        } catch {
          body = {};
        }
        const encryptedToken =
          (typeof body.encrypted_session === 'string' && body.encrypted_session.trim()) ||
          readCookie(request, 'giorno_rt');

        if (encryptedToken) {
          try {
            const decrypted = await decryptPayload(encryptedToken, env.TOKEN_ENCRYPTION_KEY);
            if (decrypted?.rt) {
              await fetch(
                `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(decrypted.rt)}`,
                { method: 'POST' }
              );
            }
          } catch {
            // ignore revoke errors
          }
        }

        return jsonResponse(
          { ok: true },
          200,
          request,
          env,
          {
            'Set-Cookie':
              'giorno_rt=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0',
          }
        );
      } catch (err) {
        return jsonResponse({ error: String(err?.message || err) }, 500, request, env);
      }
    }

    return jsonResponse({ error: 'Endpoint non trovato' }, 404, request, env);
  },
};
