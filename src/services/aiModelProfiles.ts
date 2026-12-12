import type { AiModelOption } from './aiService';
import type { AiProvider } from './aiPreferences';

interface ModelProfile {
  label: string;
  detail: string;
}

const geminiProfiles = {
  pro: {
    label: 'Orientato alla qualità',
    detail: 'Variante Pro, pensata per i compiti più complessi nella stessa generazione Gemini.',
  },
  flash: {
    label: 'Bilanciato',
    detail: 'Variante Flash, pensata per bilanciare qualità e velocità nella stessa generazione Gemini.',
  },
  'flash-lite': {
    label: 'Più leggero',
    detail: 'Variante Flash-Lite, pensata per ridurre tempi e costi nella stessa generazione Gemini.',
  },
} satisfies Record<string, ModelProfile>;

const groqFamilyPattern = /^(?:(?:openai|meta-llama|qwen)\/)?(gpt-oss|llama-\d+\.\d+|qwen\d+(?:\.\d+)?)-(\d+)b(?:-(?:instruct|instant|versatile))?$/i;

export function getModelProfiles(
  provider: AiProvider,
  models: AiModelOption[]
): Map<string, ModelProfile> {
  const profiles = new Map<string, ModelProfile>();
  if (provider === 'gemini') {
    for (const { value } of models) {
      const match = /^gemini-\d+(?:\.\d+)?-(pro|flash-lite|flash)(?:-preview(?:-\d{2}-\d{2})?|-latest|-00\d)?$/i.exec(value);
      if (match) profiles.set(value, geminiProfiles[match[1].toLowerCase() as keyof typeof geminiProfiles]);
    }
    return profiles;
  }

  const families = new Map<string, { id: string; size: number }[]>();
  for (const { value } of models) {
    const match = groqFamilyPattern.exec(value);
    if (!match) continue;
    const family = match[1].toLowerCase();
    const variants = families.get(family) ?? [];
    variants.push({ id: value, size: Number(match[2]) });
    families.set(family, variants);
  }

  for (const variants of families.values()) {
    const sizes = variants.map(({ size }) => size);
    const smallest = Math.min(...sizes);
    const largest = Math.max(...sizes);
    if (smallest === largest) continue;
    for (const { id, size } of variants) {
      const label = size === largest
        ? 'Orientato alla qualità'
        : size === smallest ? 'Più leggero' : 'Taglia intermedia';
      profiles.set(id, {
        label,
        detail: `${size} miliardi di parametri. Confronto indicativo basato sulla dimensione nella stessa famiglia.`,
      });
    }
  }

  for (const { value } of models) {
    if (value === 'whisper-large-v3') {
      profiles.set(value, {
        label: 'Orientato alla precisione',
        detail: 'Variante completa di Whisper Large v3 per la trascrizione.',
      });
    } else if (value === 'whisper-large-v3-turbo') {
      profiles.set(value, {
        label: 'Più veloce',
        detail: 'Variante di Whisper Large v3 ottimizzata per la velocità di trascrizione.',
      });
    }
  }
  return profiles;
}
