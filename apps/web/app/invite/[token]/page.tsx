'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { Loader } from '@/components/loader';
import { Logo } from '@/components/logo';
import { PasswordInput } from '@/components/password-input';
import { acceptInvite, ApiError, getInvite, Role } from '@/lib/api';
import { ROLE_INFO } from '@/lib/roles';

/** Where a new team member, or someone whose password was reset, sets their password. */
export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [invite, setInvite] = useState<{ email: string; name: string; role: Role } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getInvite(token)
      .then(setInvite)
      .catch((err) =>
        setProblem(
          err instanceof ApiError && (err.status === 404 || err.status === 410)
            ? 'This link has expired or was already used. Ask the owner of the console for a new one.'
            : (err as Error).message,
        ),
      );
  }, [token]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (password !== repeat) {
      setError('The two passwords are different. Type the same password twice.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await acceptInvite(token, password);
      router.replace('/');
    } catch (err) {
      setError(err instanceof ApiError && err.fields.password ? err.fields.password : (err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="standalone">
      <div className="standalone-card sign-in">
        <Logo />
        {problem ? (
          <>
            <h1>This link does not work</h1>
            <p className="lede">{problem}</p>
            <Link className="button quiet" href="/sign-in">
              Go to sign in
            </Link>
          </>
        ) : !invite ? (
          <Loader label="Checking the link" />
        ) : (
          <form onSubmit={onSubmit} noValidate>
            <h1>Set your password</h1>
            <p className="lede">
              {invite.name ? `${invite.name}, you're` : "You're"} invited as{' '}
              {invite.role === 'viewer' ? 'a' : 'an'} {ROLE_INFO[invite.role].label.toLowerCase()}. {ROLE_INFO[invite.role].sentence}
            </p>
            <div className="field">
              <label htmlFor="invite-email">Email</label>
              <input id="invite-email" type="email" autoComplete="username" value={invite.email} readOnly />
            </div>
            <div className="field">
              <label htmlFor="new-password">New password</label>
              <PasswordInput
                id="new-password"
                autoComplete="new-password"
                autoFocus
                value={password}
                onChange={setPassword}
                describedBy="new-password-help"
              />
              <small id="new-password-help">At least 10 characters. A few unrelated words work well.</small>
            </div>
            <div className="field">
              <label htmlFor="repeat-password">Type it again</label>
              <PasswordInput
                id="repeat-password"
                autoComplete="new-password"
                value={repeat}
                invalid={!!error}
                describedBy={error ? 'invite-error' : undefined}
                onChange={setRepeat}
              />
              {error && (
                <p id="invite-error" className="field-error" role="alert">
                  {error}
                </p>
              )}
            </div>
            <button className="button wide" type="submit" disabled={busy || !password || !repeat}>
              {busy ? 'Saving…' : 'Save password and sign in'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
