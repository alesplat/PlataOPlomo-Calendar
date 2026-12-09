import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Sparkles,
  X,
  Settings,
  RefreshCw,
  Check,
  Copy,
  CornerDownRight,
  Wand2,
  Send,
  AlertCircle,
} from 'lucide-react';
import {
  AI_ACTIONS,
  buildCopilotPrompt,
  getActiveModelName,
  getProviderDisplayName,
  isAiProviderReady,
  loadAiConfig,
  markdownToNoteHtml,
  runAiTransform,
  type AiActionId,
  type AiConfig,
  type AiProvider,
} from '../services/aiService';

export interface AiAssistButtonProps {
  variant?: 'pill' | 'icon';
  contextLabel: string;
  getSourceText: () => string;
  onApplyHtml: (html: string, mode: 'replace' | 'append') => void;
  onBeforeOpen?: () => void;
}

export const AiAssistButton: React.FC<AiAssistButtonProps> = ({
  variant = 'icon',
  contextLabel,
  getSourceText,
  onApplyHtml,
  onBeforeOpen,
}) => {
  const [open, setOpen] = useState(false);
  const [config, setConfig] = useState<AiConfig>(() => loadAiConfig());
  const [provider, setProvider] = useState<AiProvider>(() => loadAiConfig().provider);
  const [sourceText, setSourceText] = useState('');
  const [selectedAction, setSelectedAction] = useState<AiActionId>('rewrite');
  const [customPrompt, setCustomPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultMarkdown, setResultMarkdown] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedResult, setCopiedResult] = useState(false);

  const resultHtml = useMemo(
    () => (resultMarkdown ? markdownToNoteHtml(resultMarkdown) : ''),
    [resultMarkdown]
  );

  const handleOpen = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onBeforeOpen?.();
    const freshCfg = loadAiConfig();
    setConfig(freshCfg);
    setProvider(freshCfg.provider);
    setSourceText(getSourceText());
    setError(null);
    setResultMarkdown(null);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setOpen(false);
      }
    };
    const onConfigUpdated = () => {
      const freshCfg = loadAiConfig();
      setConfig(freshCfg);
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('giorno:ai-config-updated', onConfigUpdated);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('giorno:ai-config-updated', onConfigUpdated);
    };
  }, [open]);

  const openAiSettings = () => {
    setOpen(false);
    window.dispatchEvent(new CustomEvent('giorno:open-ai-settings'));
  };

  const providerReady = isAiProviderReady(config, provider);
  const activeModel = getActiveModelName(config, provider);

  const executeAi = async (action: AiActionId, promptText?: string) => {
    setSelectedAction(action);
    setError(null);
    setLoading(true);
    try {
      const out = await runAiTransform({
        config,
        providerOverride: provider,
        action,
        customPrompt: promptText ?? customPrompt,
        sourceText,
        contextTitle: contextLabel,
      });
      setResultMarkdown(out);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCopyForCopilot = async () => {
    const prompt = buildCopilotPrompt(selectedAction, sourceText, customPrompt);
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      setError('Impossibile copiare negli appunti.');
    }
  };

  const handleCopyResult = async () => {
    if (!resultMarkdown) return;
    try {
      await navigator.clipboard.writeText(resultMarkdown);
      setCopiedResult(true);
      setTimeout(() => setCopiedResult(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleApply = (mode: 'replace' | 'append') => {
    if (!resultHtml) return;
    onApplyHtml(resultHtml, mode);
    setOpen(false);
  };

  return (
    <>
      {variant === 'pill' ? (
        <button
          type="button"
          className="pill-btn ai-trigger-pill"
          style={{ height: 26, fontSize: 11.5, padding: '0 10px' }}
          title="Assistente AI (Groq, Gemini, Ollama) — Riscrivi, riassumi o estrai attività"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleOpen}
        >
          <Sparkles size={12} />
          AI
        </button>
      ) : (
        <button
          type="button"
          className="icon-btn-sm ai-trigger-icon"
          title="Assistente AI (Groq, Gemini, Ollama)"
          aria-label="Assistente AI"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleOpen}
        >
          <Sparkles size={12} />
        </button>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="modal-overlay ai-modal-overlay"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => setOpen(false)}
          >
            <div
              className="modal-card ai-assist-modal"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span className="ai-header-icon">
                    <Sparkles size={15} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <h2 className="modal-title" style={{ margin: 0 }}>
                      Assistente AI
                    </h2>
                    <div className="ai-context-subtitle" title={contextLabel}>
                      {contextLabel}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="icon-btn-sm"
                    title="Configura Groq, Gemini o Ollama"
                    onClick={openAiSettings}
                  >
                    <Settings size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn-sm"
                    onClick={() => setOpen(false)}
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* Provider switcher */}
              <div className="ai-provider-bar">
                <div className="settings-segmented" role="radiogroup" aria-label="Provider AI">
                  {(['groq', 'gemini', 'ollama'] as AiProvider[]).map((p) => {
                    const ready = isAiProviderReady(config, p);
                    return (
                      <button
                        key={p}
                        type="button"
                        role="radio"
                        aria-checked={provider === p}
                        className={`settings-seg-btn ${provider === p ? 'active' : ''}`}
                        onClick={() => {
                          setProvider(p);
                          setError(null);
                        }}
                      >
                        <span
                          className={`ai-status-dot ${ready ? 'ready' : ''}`}
                          title={ready ? 'Configurato' : 'Da configurare'}
                        />
                        {getProviderDisplayName(p)}
                      </button>
                    );
                  })}
                </div>
                <span className="ai-model-chip" title={`Modello attivo: ${activeModel}`}>
                  {activeModel}
                </span>
              </div>

              {!providerReady && (
                <div className="ai-setup-callout">
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                    <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                    <div style={{ fontSize: 12, lineHeight: 1.45 }}>
                      <strong>{getProviderDisplayName(provider)}</strong> non è ancora configurato.
                      {provider === 'ollama'
                        ? ' Imposta indirizzo e modello locale di Ollama nelle Impostazioni.'
                        : ' Inserisci la tua API Key gratuita nelle Impostazioni AI.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="pill-btn primary"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={openAiSettings}
                  >
                    <Settings size={12} />
                    Configura {getProviderDisplayName(provider)}
                  </button>
                </div>
              )}

              {/* Quick actions */}
              <div className="ai-actions-grid">
                {AI_ACTIONS.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    className={`ai-action-card ${selectedAction === act.id ? 'active' : ''}`}
                    disabled={loading || !providerReady}
                    onClick={() => executeAi(act.id)}
                  >
                    <span className="ai-action-title">
                      <Wand2 size={12} />
                      {act.label}
                    </span>
                    <span className="ai-action-desc">{act.shortDesc}</span>
                  </button>
                ))}
              </div>

              {/* Custom prompt */}
              <form
                className="ai-custom-prompt-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!customPrompt.trim() || loading || !providerReady) return;
                  executeAi('custom', customPrompt);
                }}
              >
                <input
                  type="text"
                  className="text-input"
                  placeholder="Oppure scrivi una richiesta libera (es. trasforma in email, traduci in inglese)..."
                  value={customPrompt}
                  onChange={(e) => {
                    setCustomPrompt(e.target.value);
                    if (e.target.value.trim()) setSelectedAction('custom');
                  }}
                />
                <button
                  type="submit"
                  className="pill-btn primary"
                  disabled={loading || !providerReady || !customPrompt.trim()}
                >
                  <Send size={12} />
                  Invia
                </button>
              </form>

              {error && <div className="error-banner" style={{ margin: 0 }}>{error}</div>}

              {/* Loading or Result preview */}
              {loading ? (
                <div className="ai-loading-box">
                  <RefreshCw size={15} className="spin" />
                  <span>
                    Elaborazione con {getProviderDisplayName(provider)} ({activeModel})...
                  </span>
                </div>
              ) : resultMarkdown ? (
                <div className="ai-result-card">
                  <div className="ai-result-header">
                    <span>Anteprima risultato</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="pill-btn"
                        style={{ height: 26, fontSize: 11.5 }}
                        onClick={handleCopyResult}
                      >
                        {copiedResult ? <Check size={12} /> : <Copy size={12} />}
                        {copiedResult ? 'Copiato' : 'Copia'}
                      </button>
                      <button
                        type="button"
                        className="pill-btn"
                        style={{ height: 26, fontSize: 11.5 }}
                        onClick={() => executeAi(selectedAction)}
                      >
                        <RefreshCw size={12} />
                        Rigenera
                      </button>
                    </div>
                  </div>
                  <div
                    className="ai-result-preview ProseMirror"
                    dangerouslySetInnerHTML={{ __html: resultHtml }}
                  />
                  <div className="ai-result-footer">
                    <button
                      type="button"
                      className="pill-btn tonal"
                      onClick={() => handleApply('append')}
                    >
                      <CornerDownRight size={13} />
                      Inserisci sotto
                    </button>
                    <button
                      type="button"
                      className="pill-btn primary"
                      onClick={() => handleApply('replace')}
                    >
                      <Check size={13} />
                      Sostituisci contenuto
                    </button>
                  </div>
                </div>
              ) : (
                <div className="ai-footer-hint">
                  <span>
                    {sourceText.trim()
                      ? `Testo rilevato: ${sourceText.trim().length} caratteri.`
                      : 'Nessun testo presente: puoi comunque usare una richiesta libera per generare contenuto.'}
                  </span>
                  <button
                    type="button"
                    className="pill-btn"
                    style={{ height: 26, fontSize: 11.5 }}
                    disabled={!sourceText.trim()}
                    onClick={handleCopyForCopilot}
                    title="Copia prompt + testo negli appunti per incollarlo su Copilot aziendale o altra AI"
                  >
                    {copiedPrompt ? <Check size={12} /> : <Copy size={12} />}
                    {copiedPrompt ? 'Prompt copiato!' : 'Copia prompt (Copilot)'}
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
