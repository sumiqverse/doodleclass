'use client';

import React, { useEffect, useState } from 'react';
import { GNANI_DEFAULTS, GNANI_LANGUAGES, gnaniVoices, type VoiceConfiguration } from '@living-canvas/protocol';

const NATIVE_LABELS: Record<string, string> = {
  auto: 'Auto-detect',
  'en-IN': 'English (IN)',
  'hi-IN': 'हिन्दी · Hindi',
  'hi-en': 'Hinglish',
  'ta-IN': 'தமிழ் · Tamil',
  'te-IN': 'తెలుగు · Telugu',
  'kn-IN': 'ಕನ್ನಡ · Kannada',
  'ml-IN': 'മലയാളം · Malayalam',
  'mr-IN': 'मराठी · Marathi',
  'pa-IN': 'ਪੰਜਾਬੀ · Punjabi',
  'bn-IN': 'বাংলা · Bengali',
  'gu-IN': 'ગુજરાતી · Gujarati',
};

const PREVIEW_PHRASES: Record<string, string> = {
  'hi-IN': 'नमस्ते! आज हम इस विषय को चित्रों के साथ आसान भाषा में समझेंगे।',
  'hi-en': 'Namaste! Aaj hum is concept ko diagram ke saath easy tarike se samjhenge.',
  'ta-IN': 'வணக்கம்! இன்று இந்தப் பாடத்தை படங்களுடன் எளிதாகப் புரிந்துகொள்வோம்.',
  'te-IN': 'నమస్కారం! ఈ రోజు మనం ఈ అంశాన్ని బొమ్మలతో సులభంగా నేర్చుకుందాం.',
  'kn-IN': 'ನಮಸ್ಕಾರ! ಇಂದು ನಾವು ಈ ವಿಷಯವನ್ನು ಚಿತ್ರಗಳೊಂದಿಗೆ ಸುಲಭವಾಗಿ ಕಲಿಯೋಣ.',
  'ml-IN': 'നമസ്കാരം! ഇന്ന് നമുക്ക് ഈ വിഷയം ചിത്രങ്ങളിലൂടെ എളുപ്പത്തിൽ പഠിക്കാം.',
  'mr-IN': 'नमस्कार! आज आपण हा विषय आकृत्यांसह सोप्या भाषेत समजून घेऊया.',
  'bn-IN': 'নমস্কার! আজ আমরা ছবি এঁকে সহজভাবে এই বিষয়টি শিখব।',
  'gu-IN': 'નમસ્તે! આજે આપણે આ વિષયને ચિત્રો સાથે સરળ રીતે સમજીશું.',
  'pa-IN': 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ! ਅੱਜ ਅਸੀਂ ਇਸ ਵਿਸ਼ੇ ਨੂੰ ਤਸਵੀਰਾਂ ਨਾਲ ਆਸਾਨੀ ਨਾਲ ਸਮਝਾਂਗੇ।',
};

async function rpcCall<T>(method: string, params?: unknown): Promise<T> {
  const res = await fetch('/api/tutor/rpc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, params }),
  });
  const json = (await res.json()) as { ok?: boolean; result?: T; error?: string };
  if (!res.ok || !json.ok) throw new Error(json.error || 'Request failed.');
  return json.result as T;
}

export default function LanguageVoiceModal() {
  const [open, setOpen] = useState(false);
  const [config, setConfig] = useState<VoiceConfiguration | null>(null);
  const [gnaniKey, setGnaniKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const next = await rpcCall<VoiceConfiguration>('getVoiceConfiguration');
      setConfig(next);
    } catch { /* ignore on initial mount */ }
  };

  useEffect(() => { void load(); }, []);

  const gnani = config?.gnani ?? GNANI_DEFAULTS;
  const voices = gnaniVoices({ modelId: gnani.modelId, language: gnani.language });
  const activeLangLabel = NATIVE_LABELS[gnani.language] ?? gnani.language;

  const selectLanguage = async (language: string) => {
    setBusy(true); setError(null); setStatus(null);
    try {
      const next = await rpcCall<VoiceConfiguration>('setTeachingLanguage', { language });
      setConfig(next);
      setStatus(`Teaching & voice language set to ${NATIVE_LABELS[language] ?? language}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update language.');
    } finally { setBusy(false); }
  };

  const updateGnani = async (patch: Partial<typeof gnani>, activate = false) => {
    if (!config) return;
    setBusy(true); setError(null); setStatus(null);
    try {
      const nextModel = patch.modelId ?? gnani.modelId;
      const nextLang = patch.language ?? gnani.language;
      const valid = gnaniVoices({ modelId: nextModel, language: nextLang });
      const nextVoice = patch.voiceId && valid.includes(patch.voiceId) ? patch.voiceId : (valid.includes(gnani.voiceId) ? gnani.voiceId : (valid[0] ?? 'Shivani'));
      const next = await rpcCall<VoiceConfiguration>('saveVoiceConfiguration', {
        ...config,
        ...(activate ? { provider: 'gnani' } : {}),
        gnani: { modelId: nextModel, language: nextLang, voiceId: nextVoice },
      });
      setConfig(next);
      setStatus('Gnani.ai voice updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update Gnani settings.');
    } finally { setBusy(false); }
  };

  const connectGnani = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gnaniKey.trim() || busy) return;
    setBusy(true); setError(null); setStatus(null);
    try {
      const next = await rpcCall<VoiceConfiguration>('setGnaniKey', { key: gnaniKey.trim() });
      setConfig(next);
      setGnaniKey('');
      setStatus('Gnani.ai connected and activated!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect Gnani.ai.');
    } finally { setBusy(false); }
  };

  const preview = async () => {
    if (busy) return;
    setBusy(true); setError(null); setStatus('Generating Gnani.ai voice preview…');
    try {
      const phrase = PREVIEW_PHRASES[gnani.language] ?? 'Welcome to DoodleClass! Let us learn visually together.';
      const res = await rpcCall<{ samplesBase64: string; sampleRate: number } | null>('synthesizeSpeech', { text: phrase });
      if (!res) throw new Error('Connect Gnani.ai API key and activate Gnani voice first.');
      const bin = atob(res.samplesBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const samples = new Float32Array(bytes.buffer);
      const ctx = new AudioContext();
      const buffer = ctx.createBuffer(1, samples.length, res.sampleRate);
      buffer.copyToChannel(samples, 0);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = () => void ctx.close();
      source.start();
      setStatus(`Playing ${gnani.voiceId} (${activeLangLabel}) via Gnani.ai.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed.');
      setStatus(null);
    } finally { setBusy(false); }
  };

  return (
    <>
      <button type="button" className="dc-lang-pill" onClick={() => { setOpen(true); void load(); }}>
        <span className="dc-lang-badge">Gnani.ai</span>
        <span>{activeLangLabel}</span>
      </button>

      {open && (
        <div className="dc-modal-backdrop" onClick={() => setOpen(false)}>
          <div className="dc-lang-modal" role="dialog" aria-modal="true" aria-label="Multi-Language & Gnani.ai Voice" onClick={e => e.stopPropagation()}>
            <div className="dc-lang-header">
              <div>
                <span className="dc-eyebrow">MULTILINGUAL AI TUTOR · POWERED BY GNANI.AI</span>
                <h2>Learn & Hear in Your Language</h2>
                <p>Select your teaching language and Gnani.ai voice. Both voice input (Prisma v3.0 Speech-to-Text) and teacher narration (Timbre v2.5 / Vachana v3.0) run on Gnani.ai while drawing.</p>
              </div>
              <button type="button" className="dc-close-btn" onClick={() => setOpen(false)} aria-label="Close">✕</button>
            </div>

            <div className="dc-lang-grid">
              {GNANI_LANGUAGES.map(lang => (
                <button
                  key={lang.id}
                  type="button"
                  disabled={busy}
                  className={`dc-lang-chip ${gnani.language === lang.id ? 'active' : ''}`}
                  onClick={() => void selectLanguage(lang.id)}
                >
                  {NATIVE_LABELS[lang.id] ?? lang.name}
                </button>
              ))}
            </div>

            <div className="dc-gnani-box">
              <div className="dc-gnani-row">
                <label>
                  <span>Gnani Model</span>
                  <select value={gnani.modelId} disabled={busy} onChange={e => void updateGnani({ modelId: e.target.value as 'timbre-v3.0' | 'timbre-v2.5' })}>
                    <option value="timbre-v3.0">Timbre v3.0 (Multilingual)</option>
                    <option value="timbre-v2.5">Timbre v2.5 (Regional & Hinglish)</option>
                  </select>
                </label>
                <label>
                  <span>Voice</span>
                  <select value={gnani.voiceId} disabled={busy || !voices.length} onChange={e => void updateGnani({ voiceId: e.target.value })}>
                    {voices.length ? voices.map(v => <option key={v} value={v}>{v}</option>) : <option value="">Switch to Timbre v2.5 for Hinglish</option>}
                  </select>
                </label>
              </div>

              <form onSubmit={connectGnani} className="dc-gnani-key-form">
                <input
                  type="password"
                  value={gnaniKey}
                  disabled={busy}
                  onChange={e => setGnaniKey(e.target.value)}
                  placeholder={config?.hasGnaniKey ? 'Gnani API key saved securely (paste to replace)' : 'Paste your Gnani.ai API key'}
                />
                <button type="submit" disabled={busy || !gnaniKey.trim()}>
                  {config?.hasGnaniKey ? 'Replace Key' : 'Connect Gnani.ai'}
                </button>
              </form>

              <div className="dc-gnani-actions">
                <button type="button" className="dc-secondary-btn" disabled={busy || !config?.hasGnaniKey} onClick={() => void updateGnani({}, true)}>
                  {config?.provider === 'gnani' ? '✓ Gnani.ai Voice Active' : 'Use Gnani.ai Voice'}
                </button>
                <button type="button" className="dc-secondary-btn" disabled={busy || !config?.hasGnaniKey} onClick={() => void preview()}>
                  ▶ Preview in {activeLangLabel}
                </button>
              </div>
            </div>

            {status && <p className="dc-lang-status">{status}</p>}
            {error && <p className="dc-auth-error">{error}</p>}
          </div>
        </div>
      )}
    </>
  );
}
