'use client';

import React, { Suspense, useMemo, useState } from 'react';
import { authClient } from '@/lib/auth/client';
import { createWebBridge } from '@/lib/web-bridge';
import LanguageVoiceModal from '@/components/LanguageVoiceModal';

declare global {
  interface Window {
    livingCanvas?: ReturnType<typeof createWebBridge>;
  }
}

const LazyDoodleClassApp = React.lazy(async () => {
  if (typeof window !== 'undefined' && !window.livingCanvas) {
    window.livingCanvas = createWebBridge();
  }
  return import('../../../desktop/src/renderer/App');
});

export default function AuthGate() {
  const session = authClient.useSession();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const user = session.data?.user;

  useMemo(() => {
    if (typeof window !== 'undefined' && user && !window.livingCanvas) {
      window.livingCanvas = createWebBridge();
    }
  }, [user]);

  if (session.isPending) {
    return (
      <div className="dc-auth-shell">
        <div className="dc-auth-card">
          <p className="dc-auth-muted">Loading your DoodleClass workspace…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    const submitEmail = async (event: React.FormEvent) => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        if (mode === 'signup') {
          const res = await authClient.signUp.email({
            email: email.trim(),
            password,
            name: name.trim() || email.split('@')[0] || 'Learner',
          });
          if (res.error) throw new Error(res.error.message || 'Sign up failed.');
        } else {
          const res = await authClient.signIn.email({
            email: email.trim(),
            password,
          });
          if (res.error) throw new Error(res.error.message || 'Invalid email or password.');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Authentication failed.');
      } finally {
        setBusy(false);
      }
    };

    const signInGoogle = async () => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        const res = await authClient.signIn.social({
          provider: 'google',
          callbackURL: '/',
        });
        if (res.error) throw new Error(res.error.message || 'Google sign-in failed.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
        setBusy(false);
      }
    };

    return (
      <div className="dc-auth-shell">
        <div className="dc-auth-card">
          <div className="dc-auth-brand">
            <svg width="34" height="30" viewBox="0 0 120 120" fill="none" aria-hidden="true">
              <rect x="10" y="16" width="94" height="86" rx="22" fill="#F8F9FC" stroke="#18243B" strokeWidth="4.5" />
              <circle cx="92" cy="30" r="14" fill="#C3E9D7" stroke="#18243B" strokeWidth="3.5" />
              <path d="M24 74c10-20 22-24 31-10 8 12 18 10 27-6" stroke="#7775E7" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M82 58l14-14c2.8-2.8 7.2-2.8 10 0l2 2c2.8 2.8 2.8 7.2 0 10L94 70l-14 2.5L82 58Z" fill="#F4A261" stroke="#18243B" strokeWidth="3.8" strokeLinejoin="round" />
              <path d="M81 61l9 9" stroke="#18243B" strokeWidth="3" strokeLinecap="round" />
              <path d="m32 33 2.8 5.8 6 1.2-4.4 4.2 1 6-5.4-2.8-5.4 2.8 1-6-4.4-4.2 6-1.2 2.8-5.8Z" fill="#7775E7" />
            </svg>
            <span>doodle<strong>class</strong>.</span>
          </div>
          <h1>{mode === 'signin' ? 'Welcome back' : 'Create your workspace'}</h1>
          <p className="dc-auth-muted">
            Your own visual AI tutor, private lessons, and encrypted API keys.
          </p>

          <button type="button" className="dc-google-btn" disabled={busy} onClick={() => void signInGoogle()}>
            Continue with Google
          </button>

          <div className="dc-auth-divider"><span>or with email</span></div>

          <form onSubmit={submitEmail} className="dc-auth-form">
            {mode === 'signup' && (
              <label>
                <span>Name</span>
                <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Your name" required />
              </label>
            )}
            <label>
              <span>Email</span>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" required />
            </label>
            <label>
              <span>Password</span>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" minLength={8} required />
            </label>
            {error && <p className="dc-auth-error" role="alert">{error}</p>}
            <button type="submit" className="dc-submit-btn" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          <button
            type="button"
            className="dc-switch-btn"
            onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(null); }}
          >
            {mode === 'signin' ? 'New here? Create an account' : 'Already have an account? Sign in'}
          </button>
        </div>
      </div>
    );
  }

  const signOut = async () => {
    await authClient.signOut();
    window.livingCanvas = undefined;
    window.location.reload();
  };

  return (
    <div className="dc-web-root">
      <div className="dc-user-bar">
        <LanguageVoiceModal />
        <span>Signed in as <strong>{user.email || user.name}</strong></span>
        <button type="button" onClick={() => void signOut()}>Sign out</button>
      </div>
      <Suspense fallback={<div className="dc-auth-shell"><p className="dc-auth-muted">Loading whiteboard…</p></div>}>
        <LazyDoodleClassApp />
      </Suspense>
    </div>
  );
}
