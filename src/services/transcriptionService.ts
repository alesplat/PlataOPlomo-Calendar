import {
  buildGeminiThinkingConfig,
  getActiveModelName,
  getProviderDisplayName,
  resolveAiWorkerUrl,
  runAiTransform,
  type AiConfig,
  type AiProvider,
} from './aiService';
import {
  blobToBase64,
  extractAudioChunks,
  joinTranscriptChunks,
  type ExtractedAudioChunk,
} from '../utils/audioExtractor';

export type TranscriptionOutputMode = 'transcript' | 'summary';
export type TranscriptionLanguage = 'auto' | 'it' | 'en';

export const GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';

export interface TranscribeMediaParams {
  file: File;
  config: AiConfig;
  provider: AiProvider;
  outputMode: TranscriptionOutputMode;
  language: TranscriptionLanguage;
  signal?: AbortSignal;
  onProgress?: (percent: number, stageLabel: string) => void;
}

export interface TranscribeMediaResult {
  markdown: string;
  rawTranscript: string;
  durationSec: number;
  chunksCount: number;
  providerUsed: AiProvider;
  modelUsed: string;
  warning?: string;
}

function splitTextForSummary(text: string, maxChars = 16000): string[] {
  const clean = text.trim();
  if (clean.length <= maxChars) return [clean];

  const paragraphs = clean.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';

  const pushOversized = (block: string) => {
    let start = 0;
    while (start < block.length) {
      let end = Math.min(block.length, start + maxChars);
      if (end < block.length) {
        const lastPeriod = block.lastIndexOf('. ', end);
        const lastSpace = block.lastIndexOf(' ', end);
        if (lastPeriod > start + maxChars * 0.6) {
          end = lastPeriod + 1;
        } else if (lastSpace > start + maxChars * 0.6) {
          end = lastSpace;
        }
      }
      const part = block.slice(start, end).trim();
      if (part) chunks.push(part);
      start = end;
    }
  };

  for (const para of paragraphs) {
    const p = para.trim();
    if (!p) continue;
    if (p.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushOversized(p);
      continue;
    }
    if (!current) {
      current = p;
    } else if (current.length + p.length + 2 <= maxChars) {
      current = `${current}\n\n${p}`;
    } else {
      chunks.push(current);
      current = p;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function summarizeTranscriptInChunks(params: {
  rawTranscript: string;
  fileName: string;
  config: AiConfig;
  provider: AiProvider;
  signal?: AbortSignal;
  onProgress?: (percent: number, stageLabel: string) => void;
}): Promise<string> {
  const { rawTranscript, fileName, config, provider, signal, onProgress } = params;
  const providerLabel = getProviderDisplayName(provider);
  const segments = splitTextForSummary(rawTranscript, 16000);

  const finalSummaryPrompt = [
    'Crea un riassunto chiaro, completo e ben strutturato dei contenuti seguenti:',
    '- Una breve panoramica iniziale (2-4 frasi).',
    '- Un elenco puntato (- ) con tutti i concetti chiave, gli argomenti trattati e le decisioni emerse.',
    '- Se ci sono attività, compiti o follow-up da fare, aggiungi una breve sezione finale in formato checklist usando "- [ ] ".',
    'Scrivi nella stessa lingua del testo originale, senza frasi introduttive generiche.',
  ].join('\n');

  if (segments.length === 1) {
    if (signal?.aborted) throw new DOMException('Operazione annullata.', 'AbortError');
    onProgress?.(86, `Generazione riassunto con ${providerLabel}...`);
    return (
      await runAiTransform({
        config,
        providerOverride: provider,
        action: 'custom',
        customPrompt: finalSummaryPrompt,
        sourceText: segments[0],
        contextTitle: `Trascrizione: ${fileName}`,
      })
    ).trim();
  }

  // Map-reduce for long recordings (e.g. 1-2h workshops) so every single call stays safely within token/char limits
  const partialSummaries: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    if (signal?.aborted) throw new DOMException('Operazione annullata.', 'AbortError');
    const pct = 80 + Math.round((i / (segments.length + 1)) * 16);
    onProgress?.(
      pct,
      `Riassunto parte ${i + 1}/${segments.length} con ${providerLabel}...`
    );
    const partPrompt = [
      `Questa è la parte ${i + 1} di ${segments.length} della trascrizione di "${fileName}".`,
      'Estrai in modo sintetico ma fedele tutti i concetti chiave, dettagli tecnici, decisioni ed eventuali attività da fare in elenco puntato (- ).',
      'Scrivi nella stessa lingua della trascrizione, senza introduzioni superflue.',
    ].join('\n');

    const partSummary = await runAiTransform({
      config,
      providerOverride: provider,
      action: 'custom',
      customPrompt: partPrompt,
      sourceText: segments[i],
      contextTitle: `Parte ${i + 1}/${segments.length}: ${fileName}`,
    });
    if (partSummary.trim()) {
      partialSummaries.push(`### Parte ${i + 1}\n${partSummary.trim()}`);
    }
  }

  if (signal?.aborted) throw new DOMException('Operazione annullata.', 'AbortError');
  onProgress?.(96, `Unione riassunto finale con ${providerLabel}...`);

  const mergedPartials = partialSummaries.join('\n\n');
  // Safety cap if there were dozens of partial summaries
  const mergeInput =
    mergedPartials.length > 26000 ? mergedPartials.slice(0, 26000) : mergedPartials;

  const finalSummary = await runAiTransform({
    config,
    providerOverride: provider,
    action: 'custom',
    customPrompt: [
      'Unisci i seguenti riassunti parziali in un UNICO riassunto coerente, ordinato e senza ripetizioni:',
      '- Una breve panoramica iniziale (2-4 frasi).',
      '- Un elenco puntato (- ) organizzato per temi con tutti i concetti chiave e le decisioni emerse.',
      '- Se presenti, una breve checklist finale delle azioni/TODO usando "- [ ] ".',
      'Scrivi nella stessa lingua del contenuto.',
    ].join('\n'),
    sourceText: mergeInput,
    contextTitle: `Riassunto completo: ${fileName}`,
  });

  return finalSummary.trim();
}

function buildGeminiTranscriptionPrompt(
  language: TranscriptionLanguage,
  previousTail: string,
  chunkIndex: number,
  totalChunks: number
): string {
  const langRule =
    language === 'it'
      ? 'La lingua principale dell’audio è l’italiano.'
      : language === 'en'
        ? 'The primary language of the audio is English.'
        : 'Riconosci automaticamente la lingua parlata e trascrivi esattamente nella lingua originale.';

  const continuationHint =
    previousTail && chunkIndex > 0
      ? `\nQuesta è la parte ${chunkIndex + 1} di ${totalChunks} dello stesso audio. Ultime parole della parte precedente (solo per continuità, NON ripeterle): "${previousTail}"`
      : '';

  return [
    'Trascrivi in modo fedele, completo e pulito tutto il parlato presente in questo audio.',
    langRule,
    'Regole:',
    '- Aggiungi punteggiatura corretta e dividi in paragrafi leggibili.',
    '- Se riconosci chiaramente cambi di interlocutore, vai a capo.',
    '- Non inventare contenuti non presenti e non aggiungere introduzioni o commenti finali (restituisci SOLO la trascrizione).',
    '- Se l’audio contiene solo silenzio o rumore senza parlato comprensibile, restituisci una stringa vuota.',
    continuationHint,
  ]
    .filter(Boolean)
    .join('\n');
}

async function transcribeChunkWithGroq(
  chunk: ExtractedAudioChunk,
  apiKey: string,
  language: TranscriptionLanguage,
  previousTail: string,
  signal?: AbortSignal
): Promise<string> {
  const form = new FormData();
  form.append('file', chunk.blob, chunk.filename);
  form.append('model', GROQ_WHISPER_MODEL);
  form.append('response_format', 'json');
  form.append('temperature', '0');
  if (language !== 'auto') {
    form.append('language', language);
  }
  if (previousTail) {
    form.append('prompt', previousTail);
  }

  const trimmedKey = apiKey.trim();
  let res: Response;
  if (trimmedKey) {
    res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
      },
      body: form,
      signal,
    });
  } else {
    form.append('provider', 'groq');
    res = await fetch(`${resolveAiWorkerUrl()}/ai/transcribe`, {
      method: 'POST',
      body: form,
      signal,
    });
  }

  const data = (await res.json().catch(() => null)) as {
    text?: string;
    error?: string | { message?: string };
  } | null;

  if (!res.ok) {
    const errMsg =
      typeof data?.error === 'string'
        ? data.error
        : data?.error?.message || `Errore trascrizione Groq (HTTP ${res.status})`;
    if (res.status === 404 && !trimmedKey) {
      throw new Error(
        'Il Cloudflare Worker non ha ancora la rotta /ai/transcribe. Aggiorna worker.js su Cloudflare oppure inserisci la tua Groq API Key nelle Impostazioni AI.'
      );
    }
    throw new Error(errMsg);
  }

  return String(data?.text || '').trim();
}

async function transcribeChunkWithGemini(
  chunk: ExtractedAudioChunk,
  config: AiConfig,
  language: TranscriptionLanguage,
  previousTail: string,
  signal?: AbortSignal
): Promise<{ text: string; modelUsed: string }> {
  const targetModel = getActiveModelName(config, 'gemini') || 'gemini-2.5-flash';
  const promptText = buildGeminiTranscriptionPrompt(
    language,
    previousTail,
    chunk.index,
    chunk.total
  );
  const trimmedKey = config.geminiApiKey.trim();

  if (trimmedKey) {
    const base64Audio = await blobToBase64(chunk.blob);
    const thinkingConfig = buildGeminiThinkingConfig(targetModel, 'low');

    const callGeminiDirect = (withThinking: boolean) =>
      fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(trimmedKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { text: promptText },
                  {
                    inlineData: {
                      mimeType: chunk.mimeType || 'audio/wav',
                      data: base64Audio,
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.15,
              ...(withThinking && thinkingConfig ? { thinkingConfig } : {}),
            },
          }),
          signal,
        }
      );

    let res = await callGeminiDirect(true);
    let data = (await res.json().catch(() => null)) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
      error?: { message?: string };
    } | null;

    if (res.status === 400 && thinkingConfig && /thinking/i.test(data?.error?.message || '')) {
      res = await callGeminiDirect(false);
      data = (await res.json().catch(() => null)) as typeof data;
    }

    if (!res.ok) {
      throw new Error(
        data?.error?.message || `Errore trascrizione Gemini (HTTP ${res.status})`
      );
    }

    const text = (data?.candidates?.[0]?.content?.parts || [])
      .filter((p) => !p.thought)
      .map((p) => p.text || '')
      .join('')
      .trim();

    return { text, modelUsed: targetModel };
  }

  // Shared Worker proxy
  const form = new FormData();
  form.append('provider', 'gemini');
  form.append('file', chunk.blob, chunk.filename);
  form.append('model', targetModel);
  form.append('language', language);
  form.append('prompt', promptText);

  const res = await fetch(`${resolveAiWorkerUrl()}/ai/transcribe`, {
    method: 'POST',
    body: form,
    signal,
  });

  const data = (await res.json().catch(() => null)) as {
    text?: string;
    error?: string | { message?: string };
  } | null;

  if (!res.ok) {
    const errMsg =
      typeof data?.error === 'string'
        ? data.error
        : data?.error?.message || `Errore trascrizione Gemini (HTTP ${res.status})`;
    if (res.status === 404) {
      throw new Error(
        'Il Cloudflare Worker non ha ancora la rotta /ai/transcribe. Aggiorna worker.js su Cloudflare oppure inserisci la tua Gemini API Key nelle Impostazioni AI.'
      );
    }
    throw new Error(errMsg);
  }

  return { text: String(data?.text || '').trim(), modelUsed: targetModel };
}

export async function transcribeMediaFile(
  params: TranscribeMediaParams
): Promise<TranscribeMediaResult> {
  const { file, config, provider, outputMode, language, signal, onProgress } = params;

  const extracted = await extractAudioChunks(file, {
    signal,
    onProgress: (pct, label) => onProgress?.(pct, label),
  });

  const { chunks, totalDurationSec } = extracted;
  const providerLabel = getProviderDisplayName(provider);
  const chunkTexts: string[] = [];
  let modelUsed =
    provider === 'groq' ? GROQ_WHISPER_MODEL : getActiveModelName(config, 'gemini');

  const transcribeSpan = outputMode === 'summary' ? 44 : 62;

  for (let i = 0; i < chunks.length; i++) {
    if (signal?.aborted) {
      throw new DOMException('Operazione annullata.', 'AbortError');
    }

    const chunk = chunks[i];
    const basePct = 35 + Math.round((i / chunks.length) * transcribeSpan);
    const label =
      chunks.length > 1
        ? `Trascrizione blocco ${i + 1}/${chunks.length} con ${providerLabel}...`
        : `Trascrizione audio con ${providerLabel}...`;
    onProgress?.(basePct, label);

    const prevText = chunkTexts[chunkTexts.length - 1] || '';
    const previousTail = prevText.slice(-180).trim();

    if (provider === 'groq') {
      const text = await transcribeChunkWithGroq(
        chunk,
        config.groqApiKey,
        language,
        previousTail,
        signal
      );
      if (text) chunkTexts.push(text);
    } else {
      const out = await transcribeChunkWithGemini(
        chunk,
        config,
        language,
        previousTail,
        signal
      );
      modelUsed = out.modelUsed;
      if (out.text) chunkTexts.push(out.text);
    }
  }

  const rawTranscript = joinTranscriptChunks(chunkTexts).trim();
  if (!rawTranscript) {
    throw new Error(
      'Nessun parlato rilevato nella traccia audio. Verifica che il file contenga audio udibile.'
    );
  }

  if (outputMode === 'summary') {
    try {
      const summaryMd = await summarizeTranscriptInChunks({
        rawTranscript,
        fileName: file.name || 'Audio/Video',
        config,
        provider,
        signal,
        onProgress,
      });
      onProgress?.(100, 'Riassunto completato!');
      return {
        markdown: summaryMd,
        rawTranscript,
        durationSec: totalDurationSec,
        chunksCount: chunks.length,
        providerUsed: provider,
        modelUsed,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Never lose a completed transcription if the summary step fails (e.g. rate limit)
      const errMsg = err instanceof Error ? err.message : String(err);
      onProgress?.(100, 'Trascrizione completata (riassunto non riuscito)');
      return {
        markdown: rawTranscript,
        rawTranscript,
        durationSec: totalDurationSec,
        chunksCount: chunks.length,
        providerUsed: provider,
        modelUsed,
        warning: `Riassunto non riuscito (${errMsg}). Ti mostro comunque la trascrizione completa così non perdi il risultato.`,
      };
    }
  }

  onProgress?.(100, 'Trascrizione completata!');
  return {
    markdown: rawTranscript,
    rawTranscript,
    durationSec: totalDurationSec,
    chunksCount: chunks.length,
    providerUsed: provider,
    modelUsed,
  };
}
