import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  GNANI_DEFAULTS,
  LEARNING_PREFERENCE_WORDS,
  gnaniVoices,
  validateGnaniVoice,
  voiceSettingsSchema,
  type AppStatus,
  type LessonNotesRecord,
  type StudyNotesDocument,
  type TeachingBeat,
  type TutorEvent,
  type VoiceConfiguration,
  type VoiceStatus,
} from '@living-canvas/protocol';
import * as teacher from '@living-canvas/teacher';
import { GeminiProvider } from '../../../desktop/src/main/ai/gemini-provider';
import { GroqProvider } from '../../../desktop/src/main/ai/groq-provider';
import { NvidiaProvider } from '../../../desktop/src/main/ai/nvidia-provider';
import { LearningPlanCoordinator } from '../../../desktop/src/main/ai/learning-plan-coordinator';
import { LessonCoordinator } from '../../../desktop/src/main/ai/lesson-coordinator';
import { ProviderManager } from '../../../desktop/src/main/ai/provider-manager';
import { artifactDigest } from '../../../desktop/src/main/ai/visual-requirements';
import { NotesCoordinator } from '../../../desktop/src/main/notes/notes-coordinator';
import { renderNotesHtml } from '../../../desktop/src/main/notes/notes-html';
import { createSafetyAudit } from '../../../desktop/src/main/safety/audit';
import { SafetyGuardian } from '../../../desktop/src/main/safety/guardian';
import { SessionRepository } from '../../../desktop/src/main/storage/session-repository';
import { GnaniClient } from '../../../desktop/src/main/voice/gnani-client';
import { ensureSchema, queryWithRetry } from './db';
import { PostgresApiKeyStore } from './postgres-key-store';

const LANGUAGE_INSTRUCTIONS: Record<string, string> = {
  'hi-IN': 'Teach, narrate, and explain in clear, conversational Hindi (हिन्दी). Keep technical terms easy to follow and diagram labels concise.',
  'hi-en': 'Teach, narrate, and explain in natural Hinglish (conversational Hindi written in Roman script mixed with English technical terms).',
  'ta-IN': 'Teach, narrate, and explain in clear, conversational Tamil (தமிழ்) while keeping scientific/technical terms easy to follow.',
  'te-IN': 'Teach, narrate, and explain in clear, conversational Telugu (తెలుగు) while keeping scientific/technical terms easy to follow.',
  'kn-IN': 'Teach, narrate, and explain in clear, conversational Kannada (ಕನ್ನಡ) while keeping scientific/technical terms easy to follow.',
  'ml-IN': 'Teach, narrate, and explain in clear, conversational Malayalam (മലയാളം) while keeping scientific/technical terms easy to follow.',
  'mr-IN': 'Teach, narrate, and explain in clear, conversational Marathi (मराठी) while keeping scientific/technical terms easy to follow.',
  'bn-IN': 'Teach, narrate, and explain in clear, conversational Bengali (বাংলা) while keeping scientific/technical terms easy to follow.',
  'gu-IN': 'Teach, narrate, and explain in clear, conversational Gujarati (ગુજરાતી) while keeping scientific/technical terms easy to follow.',
  'pa-IN': 'Teach, narrate, and explain in clear, conversational Punjabi (ਪੰਜਾਬੀ) while keeping scientific/technical terms easy to follow.',
};

export interface WebUser {
  id: string;
  email?: string | null;
  name?: string | null;
}

export class UserRuntime {
  readonly store: SessionRepository;
  readonly teaching: ProviderManager;
  readonly safety: SafetyGuardian;
  readonly planner: LearningPlanCoordinator;
  readonly coordinator: LessonCoordinator;
  readonly notesCoordinator: NotesCoordinator;
  readonly gnani = new GnaniClient(fetch);
  readonly gnaniKeyStore: PostgresApiKeyStore;
  readonly listeners = new Set<(event: TutorEvent) => void>();
  private readonly dbPath: string;
  private voiceRevision = 0;
  private flushTimer?: ReturnType<typeof setTimeout>;
  private flushing = Promise.resolve();

  private constructor(
    readonly user: WebUser,
    dbPath: string,
    store: SessionRepository,
    keyStores: { gemini: PostgresApiKeyStore; groq: PostgresApiKeyStore; nvidia: PostgresApiKeyStore; gnani: PostgresApiKeyStore },
  ) {
    this.dbPath = dbPath;
    this.store = store;
    this.gnaniKeyStore = keyStores.gnani;

    const emit = (event: TutorEvent) => {
      if (event.type === 'beat' || event.type === 'done' || event.type === 'error' || event.type === 'auth') {
        this.scheduleFlush();
      }
      for (const listener of this.listeners) {
        try { listener(event); } catch { /* ignore closed stream */ }
      }
    };

    const unavailableChatGPT = {
      id: 'chatgpt' as const,
      listModels: async () => [],
      complete: async () => { throw new Error('ChatGPT desktop sign-in is unavailable in the web app. Use NVIDIA NIM, Groq, or Gemini.'); },
    };

    this.teaching = new ProviderManager({
      auth: {
        status: (): AppStatus => ({
          connected: false,
          planEnabled: false,
          desktop: true,
        }),
      },
      providers: {
        chatgpt: unavailableChatGPT,
        gemini: new GeminiProvider(() => keyStores.gemini.load()?.key, fetch),
        groq: new GroqProvider(() => keyStores.groq.load()?.key, fetch),
        nvidia: new NvidiaProvider(() => keyStores.nvidia.load()?.key, fetch),
      },
      keyStores: keyStores as unknown as ConstructorParameters<typeof ProviderManager>[0]['keyStores'],
      preferences: store,
      onBeforeChange: () => {
        this.coordinator.cancelAll();
        this.planner.cancelAll();
        this.notesCoordinator.cancelAll();
      },
      onChange: () => {
        this.scheduleFlush();
        emit({ type: 'auth', status: this.status() });
      },
    });

    const receiptSecret = createHash('sha256')
      .update(`${process.env.ENCRYPTION_SECRET || process.env.NEON_AUTH_COOKIE_SECRET || 'doodleclass'}:${user.id}`)
      .digest();

    this.safety = new SafetyGuardian({
      classify: (evaluation, signal) => this.teaching.classifySafety(evaluation, signal),
      identity: () => this.teaching.identity(),
      secret: receiptSecret,
      audit: createSafetyAudit(store),
      preferences: store,
    });
    for (const phrase of ['What would you like to learn today?', ...LEARNING_PREFERENCE_WORDS]) {
      this.safety.registerTrusted(phrase);
    }
    this.teaching.attachSafety(this.safety);

    const selectedModel = () => this.teaching.status().model;
    const languageAwareProvider = {
      complete: (request: Parameters<ProviderManager['complete']>[0], signal: AbortSignal) => {
        const lang = this.getTeachingLanguage();
        const directive = LANGUAGE_INSTRUCTIONS[lang];
        if (!directive) return this.teaching.complete(request, signal);
        return this.teaching.complete({ ...request, instructions: `${request.instructions}\n\n[Language Preference]\n${directive}` }, signal);
      },
      scope: () => this.teaching.scope(),
      identity: () => this.teaching.identity(),
      observePreparation: this.teaching.observePreparation.bind(this.teaching),
    };
    this.planner = new LearningPlanCoordinator({ safety: this.safety, store, provider: languageAwareProvider, model: selectedModel });
    this.notesCoordinator = new NotesCoordinator({ safety: this.safety, sessions: store, provider: languageAwareProvider, model: selectedModel });
    this.coordinator = new LessonCoordinator({
      safety: this.safety,
      store,
      provider: languageAwareProvider,
      teacher,
      model: selectedModel,
      emit,
      cancelLocal: () => {},
      evidence: async () => [],
      validateSources: () => {},
      prepareSimulation: async (beat: TeachingBeat) => {
        const artifact = { ...beat.simulation!, validation: 'illustrative' as const };
        const preparedBeat = { ...beat, simulation: artifact };
        this.safety.derive(preparedBeat, [beat], 'model-output');
        return {
          beat: preparedBeat,
          values: Object.fromEntries(artifact.controls.map(c => [c.id, c.value])),
          entities: [],
          measurements: {},
          digest: artifactDigest(artifact),
        };
      },
    });
  }

  static async create(user: WebUser): Promise<UserRuntime> {
    await ensureSchema();
    const dir = join(tmpdir(), 'doodleclass-web');
    mkdirSync(dir, { recursive: true });
    const safeId = createHash('sha256').update(user.id).digest('hex').slice(0, 24);
    const dbPath = join(dir, `${safeId}.sqlite`);

    const snap = await queryWithRetry<{ sqlite_dump: Buffer }>(
      'SELECT sqlite_dump FROM dc_user_snapshots WHERE user_id = $1',
      [user.id],
    );
    if (snap.rows[0]?.sqlite_dump && !existsSync(dbPath)) {
      writeFileSync(dbPath, snap.rows[0].sqlite_dump);
    }

    const store = new SessionRepository(dbPath);
    store.db.exec('PRAGMA journal_mode = DELETE;');

    const keyStores = {
      gemini: new PostgresApiKeyStore(user.id, 'gemini'),
      groq: new PostgresApiKeyStore(user.id, 'groq'),
      nvidia: new PostgresApiKeyStore(user.id, 'nvidia'),
      gnani: new PostgresApiKeyStore(user.id, 'gnani'),
    };
    await Promise.all([keyStores.gemini.hydrate(), keyStores.groq.hydrate(), keyStores.nvidia.hydrate(), keyStores.gnani.hydrate()]);

    return new UserRuntime(user, dbPath, store, keyStores);
  }

  status(): AppStatus {
    const base = this.teaching.status();
    return {
      ...base,
      desktop: true,
      connected: false,
      runtime: {
        version: '0.9.0-web',
        workspace: 'primary',
        dataDirectory: 'Neon Cloud (isolated per account)',
      },
    };
  }

  scheduleFlush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => { void this.flushNow(); }, 250);
  }

  async flushNow(): Promise<void> {
    if (this.flushTimer) { clearTimeout(this.flushTimer); this.flushTimer = undefined; }
    this.flushing = this.flushing.then(async () => {
      if (!existsSync(this.dbPath)) return;
      const bytes = readFileSync(this.dbPath);
      await queryWithRetry(
        `INSERT INTO dc_user_snapshots (user_id, sqlite_dump, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (user_id)
         DO UPDATE SET sqlite_dump = EXCLUDED.sqlite_dump, updated_at = NOW()`,
        [this.user.id, bytes],
      );
    }).catch(err => console.error('[UserRuntime] flush error:', err));
    return this.flushing;
  }

  getTeachingLanguage(): string {
    return this.store.getPreference('teachingLanguage') || this.getVoiceConfiguration().gnani?.language || 'en-IN';
  }

  setTeachingLanguage(language: string): VoiceConfiguration {
    const config = this.getVoiceConfiguration();
    const currentGnani = config.gnani ?? { ...GNANI_DEFAULTS };
    const nextModel = language === 'hi-en' ? 'timbre-v2.5' as const : currentGnani.modelId;
    const validVoices = gnaniVoices({ modelId: nextModel, language: language as typeof GNANI_DEFAULTS.language });
    const nextVoice = validVoices.includes(currentGnani.voiceId) ? currentGnani.voiceId : (validVoices[0] ?? GNANI_DEFAULTS.voiceId);
    this.store.setPreference('teachingLanguage', language);
    return this.saveVoiceConfiguration({
      ...config,
      gnani: { modelId: nextModel, language: language as typeof GNANI_DEFAULTS.language, voiceId: nextVoice },
    });
  }

  getVoiceConfiguration(): VoiceConfiguration {
    const raw = this.store.getPreference('voiceSettings');
    let parsed = voiceSettingsSchema.parse({});
    if (raw) {
      try { parsed = voiceSettingsSchema.parse(JSON.parse(raw)); } catch { /* default */ }
    }
    return {
      ...parsed,
      gnani: parsed.gnani ?? { ...GNANI_DEFAULTS },
      hasKey: false,
      hasGnaniKey: this.gnaniKeyStore.has(),
      revision: this.voiceRevision,
    };
  }

  saveVoiceConfiguration(next: Partial<VoiceConfiguration>): VoiceConfiguration {
    const current = this.getVoiceConfiguration();
    const merged = voiceSettingsSchema.parse({
      provider: next.provider ?? current.provider,
      voiceId: next.voiceId ?? current.voiceId,
      voiceName: next.voiceName ?? current.voiceName,
      modelId: next.modelId ?? current.modelId,
      stability: next.stability ?? current.stability,
      similarityBoost: next.similarityBoost ?? current.similarityBoost,
      style: next.style ?? current.style,
      gnani: next.gnani ? validateGnaniVoice(next.gnani) : current.gnani,
    });
    if (merged.gnani?.language) {
      this.store.setPreference('teachingLanguage', merged.gnani.language);
    }
    this.store.setPreference('voiceSettings', JSON.stringify(merged));
    this.voiceRevision++;
    this.scheduleFlush();
    return this.getVoiceConfiguration();
  }

  async setGnaniKey(key: string): Promise<VoiceConfiguration> {
    const trimmed = key.trim();
    if (!trimmed) throw new Error('Enter a valid Gnani AI API key.');
    const config = this.getVoiceConfiguration();
    const gnaniSettings = config.gnani ?? { ...GNANI_DEFAULTS };
    await this.gnani.synthesize(trimmed, { ...gnaniSettings, text: 'Hello, welcome to DoodleClass.' });
    this.gnaniKeyStore.stage({ key: trimmed, credentialRevision: randomUUID() }).commit();
    return this.saveVoiceConfiguration({ ...config, provider: 'gnani', gnani: gnaniSettings });
  }

  clearGnaniKey(): VoiceConfiguration {
    this.gnaniKeyStore.clear();
    const config = this.getVoiceConfiguration();
    return this.saveVoiceConfiguration({ ...config, provider: config.provider === 'gnani' ? 'local' : config.provider });
  }

  voiceStatus(): VoiceStatus {
    const config = this.getVoiceConfiguration();
    const hasGnani = this.gnaniKeyStore.has();
    const gnaniActive = config.provider === 'gnani' && hasGnani;
    return {
      recognitionReady: hasGnani,
      synthesisReady: gnaniActive,
      ...(gnaniActive ? { voiceName: `Gnani ${config.gnani?.voiceId ?? 'Shivani'} (${config.gnani?.language ?? 'auto'})` } : {}),
      configurationRevision: this.voiceRevision,
    };
  }

  async transcribeAudio(wavBase64: string): Promise<string> {
    const key = this.gnaniKeyStore.load()?.key;
    if (!key) throw new Error('Connect a Gnani.ai API key in the Gnani.ai Voice Studio to use voice input.');
    const wav = Buffer.from(wavBase64, 'base64');
    return this.gnani.transcribe(key, new Uint8Array(wav.buffer, wav.byteOffset, wav.byteLength), this.getTeachingLanguage());
  }

  async synthesizeSpeech(text: string): Promise<{ samplesBase64: string; sampleRate: number } | null> {
    const config = this.getVoiceConfiguration();
    if (config.provider !== 'gnani') return null;
    const key = this.gnaniKeyStore.load()?.key;
    if (!key) return null;
    const gnaniSettings = config.gnani ?? { ...GNANI_DEFAULTS };
    const clipped = text.trim().slice(0, 580);
    if (!clipped) return null;
    const wav = await this.gnani.synthesize(key, { ...gnaniSettings, text: clipped });
    const bytes = Buffer.from(wav.samples.buffer, wav.samples.byteOffset, wav.samples.byteLength);
    return { samplesBase64: bytes.toString('base64'), sampleRate: wav.sampleRate };
  }

  async saveNote(document: StudyNotesDocument): Promise<LessonNotesRecord> {
    await ensureSchema();
    const title = document.content.title || document.topic;
    await queryWithRetry(
      `INSERT INTO dc_notes (id, user_id, session_id, title, provider_id, document_json, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (user_id, id) DO UPDATE SET document_json = EXCLUDED.document_json`,
      [document.id, this.user.id, document.sessionId, title, document.modelMetadata.providerId, JSON.stringify(document), document.createdAt],
    );
    return {
      id: document.id,
      sessionId: document.sessionId,
      title,
      createdAt: document.createdAt,
      studiedSteps: document.studiedSteps,
      providerId: document.modelMetadata.providerId,
      requestedModel: document.modelMetadata.requestedModel,
      ...(document.modelMetadata.servedModel ? { servedModel: document.modelMetadata.servedModel } : {}),
    };
  }

  async listNotes(sessionId: string): Promise<{ records: LessonNotesRecord[]; skipped: number }> {
    await ensureSchema();
    const res = await queryWithRetry<{ id: string; session_id: string; title: string; provider_id: string; document_json: StudyNotesDocument; created_at: Date }>(
      'SELECT id, session_id, title, provider_id, document_json, created_at FROM dc_notes WHERE user_id = $1 AND session_id = $2 ORDER BY created_at DESC LIMIT 25',
      [this.user.id, sessionId],
    );
    return {
      records: res.rows.map(row => ({
        id: row.id,
        sessionId: row.session_id,
        title: row.title,
        createdAt: row.document_json.createdAt ?? new Date(row.created_at).toISOString(),
        studiedSteps: row.document_json.studiedSteps,
        providerId: row.document_json.modelMetadata.providerId,
        requestedModel: row.document_json.modelMetadata.requestedModel,
        ...(row.document_json.modelMetadata.servedModel ? { servedModel: row.document_json.modelMetadata.servedModel } : {}),
      })),
      skipped: 0,
    };
  }

  async getNoteHtml(sessionId: string, notesId?: string): Promise<{ html: string; title: string }> {
    await ensureSchema();
    const res = notesId
      ? await queryWithRetry<{ document_json: StudyNotesDocument; title: string }>(
          'SELECT document_json, title FROM dc_notes WHERE user_id = $1 AND session_id = $2 AND id = $3 LIMIT 1',
          [this.user.id, sessionId, notesId],
        )
      : await queryWithRetry<{ document_json: StudyNotesDocument; title: string }>(
          'SELECT document_json, title FROM dc_notes WHERE user_id = $1 AND session_id = $2 ORDER BY created_at DESC LIMIT 1',
          [this.user.id, sessionId],
        );
    const row = res.rows[0];
    if (!row) throw new Error('No saved notes found for this lesson.');
    return { html: renderNotesHtml(row.document_json), title: row.title };
  }
}

const moduleRuntimeGen = Symbol('dc-runtime-gen');
const globalRuntimes = globalThis as unknown as {
  __dcRuntimes?: Map<string, Promise<UserRuntime>>;
  __dcRuntimeGen?: symbol;
};

if (process.env.NODE_ENV === 'development' && globalRuntimes.__dcRuntimeGen !== moduleRuntimeGen) {
  globalRuntimes.__dcRuntimes?.clear();
  globalRuntimes.__dcRuntimeGen = moduleRuntimeGen;
}

export async function getUserRuntime(user: WebUser): Promise<UserRuntime> {
  if (!globalRuntimes.__dcRuntimes) globalRuntimes.__dcRuntimes = new Map();
  let pending = globalRuntimes.__dcRuntimes.get(user.id);
  if (!pending) {
    pending = UserRuntime.create(user).catch(err => {
      globalRuntimes.__dcRuntimes?.delete(user.id);
      throw err;
    });
    globalRuntimes.__dcRuntimes.set(user.id, pending);
  }
  return pending;
}
