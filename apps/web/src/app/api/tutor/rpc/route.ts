import { randomUUID } from 'node:crypto';
import {
  DEFAULT_LEARNING_PREFERENCES,
  LIMITS,
  apiProviderIdSchema,
  canvasSchema,
  learningPreferencesSchema,
  providerIdSchema,
  teachingKeyInputSchema,
  teachingSelectionInputSchema,
} from '@living-canvas/protocol';
import { assertLearnerSafe } from '../../../../../../../packages/teacher/src/learner-safety';
import { auth } from '@/lib/auth/server';
import { getUserRuntime } from '@/server/user-runtime';
import { z } from 'zod';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const idSchema = z.string().min(1).max(120);

async function ensureLessonApproved(rt: Awaited<ReturnType<typeof getUserRuntime>>, sessionId: string) {
  const lesson = rt.store.load(sessionId);
  assertLearnerSafe(lesson, 'saved-content');
  if (rt.safety.isApproved(lesson)) {
    rt.safety.assertApproved(lesson, 'saved-content');
    return lesson;
  }
  await rt.teaching.ensureReady();
  const task = {
    operation: 'saved-content' as const,
    originalRequest: lesson.topic,
    subjectId: sessionId,
    context: { lesson },
  };
  const permit = await rt.safety.authorize(task);
  rt.safety.assertCurrent(permit, task);
  rt.safety.derive(lesson, [task], 'saved-content');
  rt.safety.assertApproved(lesson, 'saved-content');
  await rt.flushNow();
  return lesson;
}

export async function POST(request: Request) {
  const { data: session } = await auth.getSession();
  if (!session?.user?.id) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { method?: string; params?: unknown };
  try {
    body = (await request.json()) as { method?: string; params?: unknown };
  } catch {
    return Response.json({ error: 'Invalid JSON request.' }, { status: 400 });
  }

  const method = body.method;
  const params = body.params;
  if (typeof method !== 'string') {
    return Response.json({ error: 'Missing RPC method.' }, { status: 400 });
  }

  const rt = await getUserRuntime({
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
  });

  try {
    const result = await dispatch(rt, method, params);
    rt.scheduleFlush();
    return Response.json({ ok: true, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Request failed.';
    console.error('[RPC 400]', method, message);
    return Response.json({ ok: false, error: message }, { status: 400 });
  }
}

async function dispatch(rt: Awaited<ReturnType<typeof getUserRuntime>>, method: string, params: unknown) {
  const { store, teaching, safety, planner, coordinator, notesCoordinator } = rt;

  switch (method) {
    case 'getStatus':
      return rt.status();

    case 'getLearningPreferences': {
      const raw = store.getPreference('learningPreferences');
      if (!raw) return { ...DEFAULT_LEARNING_PREFERENCES };
      try { return learningPreferencesSchema.parse(JSON.parse(raw)); } catch { return { ...DEFAULT_LEARNING_PREFERENCES }; }
    }

    case 'setLearningPreferences': {
      const prefs = learningPreferencesSchema.parse(params);
      store.setPreference('learningPreferences', JSON.stringify(prefs));
      await rt.flushNow();
      return undefined;
    }

    case 'getTeachingConfiguration':
      return teaching.configuration();

    case 'refreshTeachingModels':
      return teaching.refreshModels(providerIdSchema.parse(params));

    case 'selectTeachingProvider': {
      const config = await teaching.select(teachingSelectionInputSchema.parse(params));
      await rt.flushNow();
      return config;
    }

    case 'connectTeachingKey': {
      const input = teachingKeyInputSchema.parse(params);
      const config = await teaching.connectKey(input.providerId, input.key);
      await rt.flushNow();
      return config;
    }

    case 'clearTeachingKey': {
      const config = teaching.clearKey(apiProviderIdSchema.parse(params));
      await rt.flushNow();
      return config;
    }

    case 'getModels':
      return teaching.getModels();

    case 'setModel': {
      const selected = z.string().min(1).max(200).parse(params);
      await teaching.select({ providerId: teaching.id, modelId: selected });
      await rt.flushNow();
      return rt.status();
    }

    case 'getSessions':
      return store.list();

    case 'loadSession':
      return ensureLessonApproved(rt, idSchema.parse(params));

    case 'createSession': {
      const input = typeof params === 'string'
        ? { topic: params, requestId: randomUUID() }
        : z.object({ topic: z.string(), requestId: idSchema }).strict().parse(params);
      const raw = z.string().min(1).max(LIMITS.learnerRequestChars).refine(t => Boolean(t.trim())).parse(input.topic);
      assertLearnerSafe(raw, 'learner-input');
      const task = { operation: 'topic' as const, originalRequest: raw, subjectId: `admission:${input.requestId}` };
      const permit = await safety.authorize(task);
      safety.assertCurrent(permit, task);
      const prefsRaw = store.getPreference('learningPreferences');
      let prefs = { ...DEFAULT_LEARNING_PREFERENCES };
      try { if (prefsRaw) prefs = learningPreferencesSchema.parse(JSON.parse(prefsRaw)); } catch { /* default */ }
      const lesson = store.transaction(() => {
        const created = store.create(raw.trim(), prefs);
        const loaded = store.load(created.id);
        safety.derive(loaded, [raw], 'saved-content');
        return loaded;
      });
      await rt.flushNow();
      return lesson;
    }

    case 'deleteSession': {
      const sessionId = idSchema.parse(params);
      coordinator.interrupt(sessionId);
      planner.cancel(sessionId);
      notesCoordinator.cancel(sessionId);
      store.delete(sessionId);
      await rt.flushNow();
      return undefined;
    }

    case 'planTopic': {
      const input = z.object({ sessionId: idSchema, level: z.string().optional() }).strict().parse(params);
      await teaching.ensureReady();
      const plan = await planner.planTopic(input);
      await rt.flushNow();
      return plan;
    }

    case 'startConcept': {
      const input = z.object({ sessionId: idSchema, conceptId: idSchema }).strict().parse(params);
      await teaching.ensureReady();
      await coordinator.startConcept(input);
      return undefined;
    }

    case 'sendMessage': {
      const input = z.object({
        sessionId: idSchema,
        text: z.string().min(1).max(LIMITS.learnerRequestChars).refine(t => Boolean(t.trim())),
        selectionIds: z.array(idSchema).max(100).optional(),
        visualIntent: z.literal('animate').optional(),
      }).strict().parse(params);
      assertLearnerSafe(input.text, 'learner-input');
      await teaching.ensureReady();
      await coordinator.send(input);
      return undefined;
    }

    case 'retryAnimation': {
      const input = z.object({ sessionId: idSchema, token: z.string().uuid() }).strict().parse(params);
      await teaching.ensureReady();
      await coordinator.retryAnimation(input);
      return undefined;
    }

    case 'continueLesson': {
      const input = z.object({ sessionId: idSchema, epoch: z.number().int().min(0) }).strict().parse(params);
      await teaching.ensureReady();
      await coordinator.continueLesson(input);
      return undefined;
    }

    case 'interrupt': {
      const sessionId = idSchema.parse(params);
      safety.cancel(sessionId);
      coordinator.interrupt(sessionId);
      notesCoordinator.cancel(sessionId);
      return undefined;
    }

    case 'presentProgress': {
      const input = z.object({
        sessionId: idSchema,
        epoch: z.number().int().min(0),
        beatId: idSchema,
        scene: canvasSchema.shape.entities,
        narration: z.string().max(8000),
        complete: z.boolean(),
      }).strict().parse(params);
      coordinator.presentProgress(input);
      if (input.complete) await rt.flushNow();
      return undefined;
    }

    case 'saveScene': {
      const input = z.object({
        sessionId: idSchema,
        scene: canvasSchema.shape.entities,
        controls: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional(),
        simulation: z.unknown().nullable().optional(),
      }).parse(params);
      const prior = await ensureLessonApproved(rt, input.sessionId);
      assertLearnerSafe(input.scene, 'saved-content');
      if (!safety.isApproved(input.scene)) {
        try {
          safety.derive(input.scene, [prior], 'saved-content');
        } catch {
          const review = { lesson: prior, update: input.scene };
          await safety.inspect(review, 'saved-content');
          safety.derive(input.scene, [review], 'saved-content');
        }
      }
      store.transaction(() => {
        store.saveScene(input.sessionId, input.scene, input.controls, input.simulation as never);
        safety.derive(store.load(input.sessionId), [prior, input.scene], 'saved-content');
      });
      await rt.flushNow();
      return undefined;
    }

    case 'savePlayback': {
      const input = z.object({ sessionId: idSchema, checkpoint: z.any() }).parse(params);
      const prior = await ensureLessonApproved(rt, input.sessionId);
      assertLearnerSafe(input.checkpoint, 'saved-content');
      if (!safety.isApproved(input.checkpoint)) {
        try {
          safety.derive(input.checkpoint, [prior], 'saved-content');
        } catch {
          const review = { lesson: prior, update: input.checkpoint };
          await safety.inspect(review, 'saved-content');
          safety.derive(input.checkpoint, [review], 'saved-content');
        }
      }
      store.transaction(() => {
        store.savePlayback(input.sessionId, input.checkpoint);
        safety.derive(store.load(input.sessionId), [prior, input.checkpoint], 'saved-content');
      });
      await rt.flushNow();
      return undefined;
    }

    case 'resumePlayback': {
      const input = z.object({ sessionId: idSchema, mode: z.enum(['resume', 'replay']).default('resume') }).parse(params);
      await ensureLessonApproved(rt, input.sessionId);
      await coordinator.resumePlayback(input);
      return undefined;
    }

    case 'returnToLesson': {
      const sessionId = idSchema.parse(params);
      await ensureLessonApproved(rt, sessionId);
      await coordinator.returnToLesson({ sessionId });
      return undefined;
    }

    case 'generateLessonNotes': {
      const input = z.object({ sessionId: idSchema, mode: z.enum(['ai', 'local']).optional() }).parse(params);
      const doc = input.mode === 'local'
        ? await notesCoordinator.generateLocal(input.sessionId)
        : (await teaching.ensureReady(), await notesCoordinator.generate(input.sessionId));
      return rt.saveNote(doc);
    }

    case 'recoverLessonNotes': {
      const input = z.object({ sessionId: idSchema }).parse(params);
      const doc = await notesCoordinator.generateLocal(input.sessionId);
      return rt.saveNote(doc);
    }

    case 'listLessonNotes': {
      const input = z.object({ sessionId: idSchema }).parse(params);
      return rt.listNotes(input.sessionId);
    }

    case 'getLessonNotes': {
      const sessionId = idSchema.parse(params);
      const list = await rt.listNotes(sessionId);
      return list.records[0] ?? null;
    }

    case 'transcribeAudio': {
      const input = z.object({ wavBase64: z.string().min(1).max(12_000_000) }).parse(params);
      return rt.transcribeAudio(input.wavBase64);
    }

    case 'cancelLessonNotes': {
      notesCoordinator.cancel(idSchema.parse(params));
      return undefined;
    }

    case 'exportLesson': {
      const sessionId = idSchema.parse(params);
      return { canceled: false, data: store.export(sessionId) };
    }

    case 'getVoiceConfiguration':
      return rt.getVoiceConfiguration();

    case 'saveVoiceConfiguration':
      return rt.saveVoiceConfiguration(z.record(z.string(), z.any()).parse(params));

    case 'setGnaniKey': {
      const input = z.object({ key: z.string().min(1).max(512) }).parse(params);
      const config = await rt.setGnaniKey(input.key);
      await rt.flushNow();
      return config;
    }

    case 'clearGnaniKey': {
      const config = rt.clearGnaniKey();
      await rt.flushNow();
      return config;
    }

    case 'voiceStatus':
      return rt.voiceStatus();

    case 'synthesizeSpeech': {
      const input = z.object({ text: z.string().min(1).max(2000) }).parse(params);
      return rt.synthesizeSpeech(input.text);
    }

    case 'setTeachingLanguage': {
      const input = z.object({ language: z.string().min(2).max(20) }).parse(params);
      const config = rt.setTeachingLanguage(input.language);
      await rt.flushNow();
      return config;
    }

    case 'cancelSafetyAdmission':
    case 'readyToClose':
    case 'getDocuments':
    case 'getCourses':
      return method.startsWith('get') ? [] : undefined;

    default:
      throw new Error(`Unsupported web method: ${method}`);
  }
}
