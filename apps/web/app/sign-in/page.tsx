'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useEffect, useState } from 'react';
import { Loader } from '@/components/loader';
import { Logo } from '@/components/logo';
import { PasswordInput } from '@/components/password-input';
import { adminToken, ApiError, checkPassword, signIn } from '@/lib/api';
import { formatUntil } from '@/lib/format';

/** Set on a public demo, so visitors can look around with the shared read-only account. */
const DEMO_EMAIL = process.env.NEXT_PUBLIC_DEMO_EMAIL ?? '';
const DEMO_PASSWORD = process.env.NEXT_PUBLIC_DEMO_PASSWORD ?? '';

export default function SignInPage() {
  return (
    <main className="standalone">
      <Suspense fallback={<Loader label="Loading" />}>
        <SignIn />
      </Suspense>
    </main>
  );
}

function SignIn() {
  const router = useRouter();
  const next = useSearchParams().get('next') ?? '/';
  const target = next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/sign-in') ? next : '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // checking: asking the API whether sign-in is on, and whether this browser is already signed in.
  const [mode, setMode] = useState<'checking' | 'open' | 'form'>('checking');

  useEffect(() => {
    const saved = adminToken.get();
    checkPassword(saved)
      .then((result) => {
        // Already signed in, or no sign-in at all: go straight to the console.
        if (result.ok || result.open) router.replace(target);
        else setMode('form');
      })
      .catch(() => {
        if (saved) adminToken.clear();
        // An unknown token answers 401; ask the API once more without it to learn whether sign-in is on.
        checkPassword('')
          .then((result) => (result.open ? router.replace(target) : setMode('form')))
          .catch(() => setMode('form'));
      });
  }, [router, target]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signIn(email.trim(), password);
      router.replace(target);
    } catch (err) {
      if (err instanceof ApiError && err.status === 423 && err.body.lockedUntil) {
        setError(`This account is locked after too many wrong passwords. Try again after ${formatUntil(err.body.lockedUntil)}, or ask the owner to unlock it.`);
      } else if (err instanceof ApiError && err.status === 429) {
        setError('Too many wrong sign-ins from this network. Wait 15 minutes, then try again.');
      } else {
        setError((err as Error).message);
      }
      setBusy(false);
    }
  }

  if (mode !== 'form') {
    return (
      <div className="standalone-card sign-in">
        <Logo />
        <Loader label="Opening the console" />
      </div>
    );
  }

  return (
    <div className="standalone-card sign-in">
      <Logo />
      <h1>Sign in to your console</h1>
      {DEMO_EMAIL && DEMO_PASSWORD && (
        <div className="notice demo-login">
          <p>
            This is a public demo. Sign in as <strong>{DEMO_EMAIL}</strong> with the password{' '}
            <strong>{DEMO_PASSWORD}</strong> to look around. The demo account can read everything but change nothing.
          </p>
          <button
            type="button"
            className="button quiet small"
            onClick={() => {
              setEmail(DEMO_EMAIL);
              setPassword(DEMO_PASSWORD);
              setError('');
            }}
          >
            Fill in the demo sign-in
          </button>
        </div>
      )}
      <form onSubmit={onSubmit} noValidate>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            value={password}
            invalid={!!error}
            describedBy={error ? 'sign-in-error' : undefined}
            onChange={setPassword}
          />
          {error && (
            <p id="sign-in-error" className="field-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <button className="button wide" type="submit" disabled={busy || !email.trim() || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <p className="source-hint">
          Forgot your password? Ask the owner of this console for a new sign-in link. You stay signed in on this browser
          for a week, or until you sign out.
        </p>
      </form>
    </div>
  );
}
