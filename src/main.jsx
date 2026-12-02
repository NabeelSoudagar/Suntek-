import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import { Dashboard } from './Dashboard.jsx';
import { Brand } from './Brand.jsx';
import './styles.css';

function AuthForm({ client }) {
  const [signUp, setSignUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    const form = new FormData(event.currentTarget);
    const credentials = { email: form.get('email').trim(), password: form.get('password') };
    try {
      const response = signUp
        ? await client.auth.signUp({ ...credentials, options: { emailRedirectTo: window.location.origin } })
        : await client.auth.signInWithPassword(credentials);
      if (response.error) throw response.error;
      if (signUp && !response.data.session) {
        setFailed(false);
        setMessage('Check your email to confirm your account, then sign in.');
      }
    } catch (error) {
      setFailed(true);
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <div className="auth-panel">
      <Brand />
      <h1>{signUp ? 'Create your account' : 'Welcome back'}</h1>
      <p className="muted">Plan your tasks and see where your time goes.</p>
      <form onSubmit={submit} className="stack">
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" required minLength={signUp ? 8 : undefined}
          autoComplete={signUp ? 'new-password' : 'current-password'} /></label>
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : signUp ? 'Sign up' : 'Sign in'}</button>
      </form>
      {message && <p className={failed ? 'error' : 'notice'} role={failed ? 'alert' : 'status'}>{message}</p>}
      <button className="text-button" disabled={busy} onClick={() => { setSignUp(!signUp); setMessage(''); }}>
        {signUp ? 'Already have an account? Sign in' : 'New to Daymark? Create an account'}
      </button>
    </div>
  </main>;
}


function App({ client }) {
  const [session, setSession] = useState(undefined);
  const [authError, setAuthError] = useState('');
  useEffect(() => {
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, [client]);

  const api = useCallback(async (path, options = {}) => {
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) throw new Error('Sign in to continue.');
    const response = await fetch('/api' + path, {
      ...options,
      headers: {
        Authorization: 'Bearer ' + data.session.access_token,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
    if (response.status === 204) return;
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || 'Request failed.');
    return value;
  }, [client]);

  async function signOut() {
    setAuthError('');
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) setAuthError(error.message);
  }

  if (session === undefined) return <main className="loading" role="status">Loading Daymark…</main>;
  if (!session) return <AuthForm client={client} />;
  return <Dashboard key={session.user.id} email={session.user.email} api={api}
    signOut={signOut} authError={authError} />;
}

const root = createRoot(document.getElementById('root'));
root.render(<main className="loading" role="status">Loading Daymark…</main>);
try {
  const response = await fetch('/api/config');
  const config = await response.json();
  if (!response.ok) throw new Error(config.error);
  root.render(<App client={createClient(config.url, config.key)} />);
} catch (error) {
  root.render(<main className="loading error" role="alert">{error.message}</main>);
}

