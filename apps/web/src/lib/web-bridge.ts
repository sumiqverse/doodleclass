'use client';

import type { TutorBridge, TutorEvent, VoiceConfiguration } from '@living-canvas/protocol';

const defaultVoiceConfig: VoiceConfiguration = {
  provider: 'local',
  hasKey: false,
  hasGnaniKey: false,
  revision: 0,
  voiceId: '',
  voiceName: '',
  modelId: 'default',
  stability: 0.5,
  similarityBoost: 0.75,
  style: 0,
};

async function rpc<T>(method: string, params?: unknown): Promise<T> {
  const response = await fetch('/api/tutor/rpc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, params }),
  });
  const json = (await response.json()) as { ok?: boolean; result?: T; error?: string };
  if (!response.ok || !json.ok) {
    throw new Error(json.error || `Request failed (${response.status})`);
  }
  return json.result as T;
}

export function createWebBridge(): TutorBridge {
  return {
    getLearningPreferences: () => rpc('getLearningPreferences'),
    setLearningPreferences: prefs => rpc('setLearningPreferences', prefs),
    listLessonNotes: input => rpc('listLessonNotes', input),
    getLessonNotes: sessionId => rpc('getLessonNotes', sessionId),
    recoverLessonNotes: input => rpc('recoverLessonNotes', input),
    generateLessonNotes: input => rpc('generateLessonNotes', input),
    cancelLessonNotes: sessionId => rpc('cancelLessonNotes', sessionId),
    openLessonNotes: async input => {
      const url = `/api/tutor/notes-view?sessionId=${encodeURIComponent(input.sessionId)}&notesId=${encodeURIComponent(input.notesId)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    exportLessonNotes: async input => {
      const url = `/api/tutor/notes-view?sessionId=${encodeURIComponent(input.sessionId)}&notesId=${encodeURIComponent(input.notesId)}&download=1`;
      const link = document.createElement('a');
      link.href = url;
      link.download = 'DoodleClass-Notes.html';
      document.body.appendChild(link);
      link.click();
      link.remove();
      return { canceled: false };
    },
    planTopic: input => rpc('planTopic', input),
    startConcept: input => rpc('startConcept', input),
    savePlayback: input => rpc('savePlayback', input),
    resumePlayback: input => rpc('resumePlayback', input),
    returnToLesson: sessionId => rpc('returnToLesson', sessionId),
    importStudyMaterial: async () => { throw new Error('Document upload in web mode is coming soon.'); },
    cancelDocumentImport: async () => {},
    getDocuments: () => rpc('getDocuments'),
    getSourceExcerpt: async () => { throw new Error('Unavailable in web mode.'); },
    getSourcePreview: async () => { throw new Error('Unavailable in web mode.'); },
    planCourse: async () => { throw new Error('Unavailable in web mode.'); },
    getCourses: () => rpc('getCourses'),
    loadCourse: async () => { throw new Error('Unavailable in web mode.'); },
    startCourseLesson: async () => { throw new Error('Unavailable in web mode.'); },
    getStatus: () => rpc('getStatus'),
    signIn: () => rpc('getStatus'),
    signOut: async () => rpc('getStatus'),
    getModels: () => rpc('getModels'),
    setModel: model => rpc('setModel', model),
    getTeachingConfiguration: () => rpc('getTeachingConfiguration'),
    refreshTeachingModels: providerId => rpc('refreshTeachingModels', providerId),
    selectTeachingProvider: selection => rpc('selectTeachingProvider', selection),
    connectTeachingKey: input => rpc('connectTeachingKey', input),
    clearTeachingKey: providerId => rpc('clearTeachingKey', providerId),
    getSessions: () => rpc('getSessions'),
    loadSession: id => rpc('loadSession', id),
    createSession: input => rpc('createSession', input),
    cancelSafetyAdmission: () => rpc('cancelSafetyAdmission'),
    sendMessage: input => rpc('sendMessage', input),
    continueLesson: input => rpc('continueLesson', input),
    presentProgress: input => rpc('presentProgress', input),
    readyToClose: () => rpc('readyToClose'),
    interrupt: sessionId => rpc('interrupt', sessionId),
    saveScene: input => rpc('saveScene', input),
    deleteSession: id => rpc('deleteSession', id),
    exportLesson: async id => {
      const res = await rpc<{ canceled: boolean; data?: string }>('exportLesson', id);
      if (!res.canceled && res.data) {
        const blob = new Blob([res.data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `doodleclass-lesson-${id.slice(0, 8)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }
      return { canceled: res.canceled };
    },
    onEvent: listener => {
      const source = new EventSource('/api/tutor/events');
      source.onmessage = message => {
        try {
          const event = JSON.parse(message.data) as TutorEvent;
          listener(event);
        } catch { /* ignore malformed ping */ }
      };
      return () => source.close();
    },
    voiceStatus: () => rpc('voiceStatus'),
    installVoiceModel: async () => { throw new Error('Local desktop voice models are not used in the browser.'); },
    transcribeAudio: async (wav) => {
      const bytes = (wav as unknown) instanceof Uint8Array ? (wav as unknown as Uint8Array) : new Uint8Array(wav);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return rpc<string>('transcribeAudio', { wavBase64: btoa(binary) });
    },
    cancelRecognition: async () => {},
    synthesizeSpeech: async text => {
      const res = await rpc<{ samplesBase64: string; sampleRate: number } | null>('synthesizeSpeech', { text });
      if (!res) return null;
      const binary = atob(res.samplesBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return { samples: new Float32Array(bytes.buffer), sampleRate: res.sampleRate };
    },
    cancelSpeech: async () => {},
    getVoiceConfiguration: () => rpc('getVoiceConfiguration'),
    saveVoiceConfiguration: config => rpc('saveVoiceConfiguration', config),
    setGnaniKey: key => rpc('setGnaniKey', { key }),
    clearGnaniKey: () => rpc('clearGnaniKey'),
    onVoiceProgress: () => () => {},
    runSimulation: async () => { throw new Error('Simulations run in desktop mode.'); },
  };
}
