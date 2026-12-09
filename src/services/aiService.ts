import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './backend';

export type AiProvider = 'groq' | 'gemini' | 'ollama';

export interface AiConfig {
  provider: AiProvider;
  groqApiKey: string;
  groqModel: string;
  geminiApiKey: string;
  geminiModel: string;
  ollamaUrl: string;
  ollamaModel: string;
}

export type AiActionId = 'rewrite' | 'grammar' | 'summarize' | 'todos' | 'custom';

export interface AiActionPreset {
  id: AiActionId;
  label: string;
  shortDesc: string;
  instruction: string;
}

export const AI_ACTIONS: AiActionPreset[] = [
  {
    id: 'rewrite',
    label: 'Riscrivi meglio',
    shortDesc: 'Più chiaro, ordinato e leggibile',
    instruction:
      'Riscrivi il testo in modo più chiaro, ordinato e professionale, mantenendo tutte le informazioni, i dettagli e il significato originale.',
  },
  {
    id: 'grammar',
    label: 'Correggi forma e grammatica',
    shortDesc: 'Corregge refusi senza stravolgere',
    instruction:
      'Correggi esclusivamente ortografia, grammatica, punteggiatura e fluidità delle frasi, mantenendo invariati tono, struttura e contenuti.',
  },
  {
    id: 'summarize',
    label: 'Riassumi in punti',
    shortDesc: 'Sintesi chiara con elenco puntato',
    instruction:
      'Riassumi il testo in modo sintetico e chiaro utilizzando un elenco puntato (- ) con i concetti chiave e le decisioni emerse.',
  },
  {
    id: 'todos',
    label: 'Estrai attività / TODO',
    shortDesc: 'Crea una checklist operativa',
    instruction:
      'Estrai tutte le azioni, attività da fare, scadenze e follow-up dal testo sotto forma di checklist Markdown usando esattamente "- [ ] " all\'inizio di ogni riga.',
  },
];

export const GROQ_MODELS: Array<{ value: string; label: string }> = [
  { value: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile (Consigliato)' },
  { value: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant (Ultra veloce)' },
  { value: 'meta-llama/llama-4-scout-17b-16e-instruct', label: 'Llama 4 Scout 17B' },
  { value: 'qwen/qwen3-32b', label: 'Qwen 3 32B' },
  { value: 'gemma2-9b-it', label: 'Gemma 2 9B' },
];

export const GEMINI_MODELS: Array<{ value: string; label: string }> = [
  { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Consigliato)' },
  { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
  { value: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro (Avanzato)' },
  { value: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite' },
  { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
];

export async function listGeminiModels(
  apiKey: string
): Promise<Array<{ value: string; label: string }>> {
  const key = apiKey.trim();
  if (!key) throw new Error('Inserisci prima la tua Gemini API Key.');
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(key)}`
  );
  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Error(errJson?.error?.message || `Errore caricamento modelli Gemini (HTTP ${res.status})`);
  }
  const data = (await res.json()) as {
    models?: Array<{
      name?: string;
      displayName?: string;
      supportedGenerationMethods?: string[];
    }>;
  };
  const out: Array<{ value: string; label: string }> = [];
  const seen = new Set<string>();
  for (const m of data.models || []) {
    const methods = m.supportedGenerationMethods || [];
    if (!methods.includes('generateContent')) continue;
    const rawName = (m.name || '').replace(/^models\//, '').trim();
    if (!rawName || seen.has(rawName)) continue;
    const lower = rawName.toLowerCase();
    if (!lower.includes('gemini')) continue;
    if (
      lower.includes('embedding') ||
      lower.includes('tts') ||
      lower.includes('image') ||
      lower.includes('audio') ||
      lower.includes('robotics') ||
      lower.includes('computer-use')
    ) {
      continue;
    }
    seen.add(rawName);
    const label = m.displayName ? `${m.displayName} (${rawName})` : rawName;
    out.push({ value: rawName, label });
  }
  out.sort((a, b) => b.value.localeCompare(a.value));
  return out;
}

export async function listGroqModels(
  apiKey: string
): Promise<Array<{ value: string; label: string }>> {
  const key = apiKey.trim();
  if (!key) throw new Error('Inserisci prima la tua Groq API Key.');
  const res = await fetch('https://api.groq.com/openai/v1/models', {
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Error(errJson?.error?.message || `Errore caricamento modelli Groq (HTTP ${res.status})`);
  }
  const data = (await res.json()) as {
    data?: Array<{ id?: string; active?: boolean }>;
  };
  const out: Array<{ value: string; label: string }> = [];
  const seen = new Set<string>();
  for (const m of data.data || []) {
    if (m.active === false) continue;
    const id = (m.id || '').trim();
    if (!id || seen.has(id)) continue;
    const lower = id.toLowerCase();
    if (
      lower.includes('whisper') ||
      lower.includes('tts') ||
      lower.includes('guard') ||
      lower.includes('safeguard') ||
      lower.includes('orpheus')
    ) {
      continue;
    }
    seen.add(id);
    out.push({ value: id, label: id });
  }
  out.sort((a, b) => a.value.localeCompare(b.value));
  return out;
}

const LS_AI_CONFIG = 'giorno_ai_config_v1';

export function getDefaultAiConfig(): AiConfig {
  return {
    provider: 'groq',
    groqApiKey: '',
    groqModel: 'llama-3.3-70b-versatile',
    geminiApiKey: '',
    geminiModel: 'gemini-3.5-flash-lite',
    ollamaUrl: 'http://localhost:11434',
    ollamaModel: 'llama3.2',
  };
}

export function loadAiConfig(): AiConfig {
  const defaults = getDefaultAiConfig();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(LS_AI_CONFIG);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AiConfig>;
    const provider: AiProvider =
      parsed.provider === 'gemini' || parsed.provider === 'ollama' || parsed.provider === 'groq'
        ? parsed.provider
        : defaults.provider;
    return {
      provider,
      groqApiKey: typeof parsed.groqApiKey === 'string' ? parsed.groqApiKey : defaults.groqApiKey,
      groqModel:
        typeof parsed.groqModel === 'string' && parsed.groqModel.trim()
          ? parsed.groqModel.trim()
          : defaults.groqModel,
      geminiApiKey:
        typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey : defaults.geminiApiKey,
      geminiModel:
        typeof parsed.geminiModel === 'string' && parsed.geminiModel.trim()
          ? parsed.geminiModel.trim()
          : defaults.geminiModel,
      ollamaUrl:
        typeof parsed.ollamaUrl === 'string' && parsed.ollamaUrl.trim()
          ? parsed.ollamaUrl.trim().replace(/\/+$/, '')
          : defaults.ollamaUrl,
      ollamaModel:
        typeof parsed.ollamaModel === 'string' && parsed.ollamaModel.trim()
          ? parsed.ollamaModel.trim()
          : defaults.ollamaModel,
    };
  } catch {
    return defaults;
  }
}

export function saveAiConfig(cfg: AiConfig): AiConfig {
  const clean: AiConfig = {
    provider: cfg.provider,
    groqApiKey: cfg.groqApiKey.trim(),
    groqModel: cfg.groqModel.trim() || 'llama-3.3-70b-versatile',
    geminiApiKey: cfg.geminiApiKey.trim(),
    geminiModel: cfg.geminiModel.trim() || 'gemini-3.5-flash-lite',
    ollamaUrl: (cfg.ollamaUrl.trim() || 'http://localhost:11434').replace(/\/+$/, ''),
    ollamaModel: cfg.ollamaModel.trim() || 'llama3.2',
  };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(LS_AI_CONFIG, JSON.stringify(clean));
    } catch {
      // ignore storage errors
    }
  }
  return clean;
}

export function isAiProviderReady(cfg: AiConfig, provider: AiProvider = cfg.provider): boolean {
  if (provider === 'groq') return Boolean(cfg.groqApiKey.trim());
  if (provider === 'gemini') return Boolean(cfg.geminiApiKey.trim());
  if (provider === 'ollama') return Boolean(cfg.ollamaUrl.trim() && cfg.ollamaModel.trim());
  return false;
}

export function getProviderDisplayName(provider: AiProvider): string {
  if (provider === 'groq') return 'Groq';
  if (provider === 'gemini') return 'Gemini';
  return 'Ollama';
}

export function getActiveModelName(cfg: AiConfig, provider: AiProvider = cfg.provider): string {
  if (provider === 'groq') return cfg.groqModel;
  if (provider === 'gemini') return cfg.geminiModel;
  return cfg.ollamaModel;
}

export function htmlToPlainText(html: string): string {
  if (!html) return '';
  if (typeof document === 'undefined') {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const container = document.createElement('div');
  container.innerHTML = html;
  // Convert task items & list items into readable lines
  container.querySelectorAll('li[data-type="taskItem"]').forEach((li) => {
    const checked = li.getAttribute('data-checked') === 'true';
    const prefix = checked ? '[x] ' : '[ ] ';
    li.prepend(document.createTextNode(prefix));
  });
  container.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  container.querySelectorAll('p, div, li, h1, h2, h3, h4, tr').forEach((el) => {
    el.append('\n');
  });
  return (container.textContent || '')
    .replace(/\u200B/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInlineMarkdown(raw: string): string {
  let s = escapeHtml(raw);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
  return s;
}

/**
 * Converts clean Markdown output from AI providers into rich TipTap-compatible HTML
 * (supporting paragraphs, headings, bullet/ordered lists, and TipTap TaskLists).
 */
export function markdownToNoteHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let listMode: 'ul' | 'ol' | 'task' | null = null;

  const closeList = () => {
    if (!listMode) return;
    out.push(listMode === 'ol' ? '</ol>' : '</ul>');
    listMode = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }

    // Task list item: - [ ] or - [x] or * [ ]
    const taskMatch = line.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (taskMatch) {
      if (listMode !== 'task') {
        closeList();
        out.push('<ul data-type="taskList">');
        listMode = 'task';
      }
      const checked = taskMatch[1].toLowerCase() === 'x';
      out.push(
        `<li data-type="taskItem" data-checked="${checked ? 'true' : 'false'}"><p>${formatInlineMarkdown(taskMatch[2])}</p></li>`
      );
      continue;
    }

    // Bullet list item
    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (listMode !== 'ul') {
        closeList();
        out.push('<ul>');
        listMode = 'ul';
      }
      out.push(`<li><p>${formatInlineMarkdown(ulMatch[1])}</p></li>`);
      continue;
    }

    // Ordered list item
    const olMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (listMode !== 'ol') {
        closeList();
        out.push('<ol>');
        listMode = 'ol';
      }
      out.push(`<li><p>${formatInlineMarkdown(olMatch[1])}</p></li>`);
      continue;
    }

    closeList();

    // Headings
    const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      const level = Math.min(3, hMatch[1].length);
      const tag = level === 1 ? 'h2' : 'h3';
      out.push(`<${tag}>${formatInlineMarkdown(hMatch[2])}</${tag}>`);
      continue;
    }

    out.push(`<p>${formatInlineMarkdown(line)}</p>`);
  }

  closeList();
  return out.join('') || '<p></p>';
}

export function buildInstructionForAction(action: AiActionId, customPrompt?: string): string {
  if (action === 'custom') {
    const clean = (customPrompt || '').trim();
    return clean || 'Migliora questo testo rendendolo più chiaro e ben organizzato.';
  }
  const preset = AI_ACTIONS.find((a) => a.id === action);
  return preset ? preset.instruction : AI_ACTIONS[0].instruction;
}

export function buildCopilotPrompt(
  action: AiActionId,
  sourceText: string,
  customPrompt?: string
): string {
  const instr = buildInstructionForAction(action, customPrompt);
  return `${instr}\n\n---\n${sourceText.trim()}`;
}

async function ollamaFetchJson(
  url: string,
  method: 'GET' | 'POST',
  bodyObj?: unknown
): Promise<unknown> {
  const bodyStr = bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined;
  if (isTauriRuntime()) {
    const raw = await invoke<string>('ollama_request', {
      url,
      method,
      body: bodyStr ?? null,
    });
    return JSON.parse(raw);
  }
  const res = await fetch(url, {
    method,
    headers: bodyStr ? { 'Content-Type': 'application/json' } : undefined,
    body: bodyStr,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Ollama HTTP ${res.status}: ${errText || res.statusText}`);
  }
  return res.json();
}

export async function listOllamaModels(ollamaUrl: string): Promise<string[]> {
  const base = (ollamaUrl || 'http://localhost:11434').trim().replace(/\/+$/, '');
  const data = (await ollamaFetchJson(`${base}/api/tags`, 'GET')) as {
    models?: Array<{ name?: string }>;
  };
  const names = (data.models || [])
    .map((m) => (m.name || '').trim())
    .filter(Boolean);
  return Array.from(new Set(names));
}

export interface RunAiTransformParams {
  config: AiConfig;
  providerOverride?: AiProvider;
  modelOverride?: string;
  action: AiActionId;
  customPrompt?: string;
  sourceText: string;
  contextTitle?: string;
}

export async function runAiTransform(params: RunAiTransformParams): Promise<string> {
  const { config, action, customPrompt, sourceText, contextTitle } = params;
  const provider = params.providerOverride || config.provider;
  const model = (params.modelOverride || getActiveModelName(config, provider)).trim();
  const cleanSource = sourceText.trim();

  if (!cleanSource && action !== 'custom') {
    throw new Error('Scrivi prima del testo nella nota o nel box data per poterlo elaborare.');
  }

  const instruction = buildInstructionForAction(action, customPrompt);
  const systemPrompt =
    'Sei un assistente integrato nell\'app di appunti Giorno. ' +
    'Rispondi nella stessa lingua del testo (di default italiano). ' +
    'Restituisci SOLO il testo finale pronto da inserire nella nota, senza saluti, premesse o spiegazioni (niente "Ecco il testo riscritto:"). ' +
    'Puoi usare Markdown pulito (**grassetto**, elenchi "- ", checklist "- [ ] " per TODO, titoli "## ").';

  const userMessage = [
    contextTitle ? `Contesto: ${contextTitle}` : '',
    `Richiesta: ${instruction}`,
    cleanSource ? `\nTesto:\n${cleanSource}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  if (provider === 'groq') {
    const apiKey = config.groqApiKey.trim();
    if (!apiKey) {
      throw new Error('Inserisci la tua Groq API Key nelle Impostazioni → AI.');
    }
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model || 'llama-3.3-70b-versatile',
        temperature: 0.35,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
      }),
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      throw new Error(
        errJson?.error?.message || `Errore Groq API (HTTP ${res.status}). Verifica chiave e modello.`
      );
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = (data.choices?.[0]?.message?.content || '').trim();
    if (!text) throw new Error('Groq ha restituito una risposta vuota.');
    return text;
  }

  if (provider === 'gemini') {
    const apiKey = config.geminiApiKey.trim();
    if (!apiKey) {
      throw new Error('Inserisci la tua Gemini API Key nelle Impostazioni → AI.');
    }
    const targetModel = encodeURIComponent(model || 'gemini-3.5-flash-lite');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userMessage }],
          },
        ],
        generationConfig: {
          temperature: 0.35,
        },
      }),
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      throw new Error(
        errJson?.error?.message ||
          `Errore Gemini API (HTTP ${res.status}). Verifica API Key e modello.`
      );
    }
    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const text = (data.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('')
      .trim();
    if (!text) throw new Error('Gemini ha restituito una risposta vuota.');
    return text;
  }

  // Ollama (local)
  const base = (config.ollamaUrl || 'http://localhost:11434').trim().replace(/\/+$/, '');
  const targetModel = model || 'llama3.2';
  try {
    const data = (await ollamaFetchJson(`${base}/api/chat`, 'POST', {
      model: targetModel,
      stream: false,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage },
      ],
    })) as { message?: { content?: string }; response?: string };
    const text = (data.message?.content || data.response || '').trim();
    if (!text) throw new Error('Ollama ha restituito una risposta vuota.');
    return text;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
      throw new Error(
        isTauriRuntime()
          ? `Impossibile raggiungere Ollama su ${base}. Verifica che Ollama sia avviato.`
          : `Impossibile raggiungere Ollama su ${base} dal browser (assicurati che Ollama sia avviato con OLLAMA_ORIGINS=* oppure usa l'app Desktop).`
      );
    }
    throw new Error(msg);
  }
}

export async function testAiConnection(config: AiConfig): Promise<string> {
  const result = await runAiTransform({
    config,
    action: 'custom',
    customPrompt: 'Rispondi solo con: OK',
    sourceText: 'Test connessione',
  });
  return result.slice(0, 60);
}
