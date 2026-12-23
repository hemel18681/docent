'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useConsole } from '@/components/console-context';
import { Loader } from '@/components/loader';
import { PasswordInput } from '@/components/password-input';
import { ErrorState } from '@/components/states';
import {
  Account,
  ApiError,
  changePassword,
  inviteLink,
  inviteTeamMember,
  listTeam,
  removeTeamMember,
  resetTeamMember,
  Role,
  setTeamRole,
  unlockTeamMember,
} from '@/lib/api';
import { formatUntil, whenPhrase } from '@/lib/format';
import { canManageTeam, ROLE_INFO, ROLES } from '@/lib/roles';

/** A link the owner copies and sends; Docent sends no email itself. */
function CopyLink({ label, token, email }: { label: string; token: string; email: string }) {
  const [copied, setCopied] = useState(false);
  const link = inviteLink(token);
  return (
    <div className="notice success invite-link" role="status">
      <p>
        {label} Send this link to {email} yourself. It works once, for 7 days.
      </p>
      <div className="copy-row">
        <input readOnly value={link} aria-label="Link to send" onFocus={(e) => e.target.select()} />
        <button
          type="button"
          className="button quiet small"
          onClick={() =>
            void navigator.clipboard?.writeText(link).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            })
          }
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </div>
  );
}

function statusText(account: Account): string {
  if (account.status === 'locked' && account.lockedUntil) return `Locked until ${formatUntil(account.lockedUntil)}`;
  if (account.status === 'invited') return 'Invited, no password yet';
  return account.lastSignInAt ? `Last signed in ${whenPhrase(account.lastSignInAt)}` : 'Has not signed in yet';
}

function TeamList() {
  const { me, confirm, toast } = useConsole();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ label: string; token: string; email: string } | null>(null);
  const [form, setForm] = useState({ name: '', email: '', role: 'editor' as Role });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [inviting, setInviting] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setAccounts(await listTeam());
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) setLoadError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function invite(event: FormEvent) {
    event.preventDefault();
    setFormErrors({});
    setError(null);
    setInviting(true);
    try {
      const result = await inviteTeamMember({ ...form, email: form.email.trim(), name: form.name.trim() });
      setLink({ label: `${result.account.name || result.account.email} is invited as ${ROLE_INFO[result.account.role].label.toLowerCase()}.`, token: result.inviteToken, email: result.account.email });
      setForm({ name: '', email: '', role: 'editor' });
      await load();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setFormErrors(err.fields);
      else setError((err as Error).message);
    } finally {
      setInviting(false);
    }
  }

  async function reset(account: Account) {
    const ok = await confirm({
      title: `Make a new sign-in link for ${account.name || account.email}?`,
      body: 'Their current password stops working. They set a new one from the link.',
      confirmLabel: 'Make link',
    });
    if (!ok) return;
    await run(async () => {
      const result = await resetTeamMember(account.id);
      setLink({ label: `A new link for ${account.name || account.email} is ready.`, token: result.inviteToken, email: account.email });
    });
  }

  async function remove(account: Account) {
    const ok = await confirm({
      title: `Remove ${account.name || account.email} from the team?`,
      body: 'They are signed out straight away and can no longer sign in.',
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    await run(async () => {
      await removeTeamMember(account.id);
      toast({ message: `Removed ${account.name || account.email}.`, duration: 4000 });
    });
  }

  if (loadError) return <ErrorState message={loadError} onRetry={() => void load()} />;
  if (!accounts) return <Loader label="Loading the team" />;

  const owners = accounts.filter((a) => a.role === 'owner').length;

  return (
    <>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {link && <CopyLink {...link} />}

      <table className="team-table">
        <thead>
          <tr>
            <th scope="col">Person</th>
            <th scope="col">Role</th>
            <th scope="col" className="hide-small">
              Status
            </th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {accounts.map((account) => {
            const self = account.id === me.id;
            const lastOwner = account.role === 'owner' && owners <= 1;
            return (
              <tr key={account.id}>
                <td className="team-person">
                  <strong>
                    {account.name || account.email}
                    {self && ' (you)'}
                  </strong>
                  <span>{account.email}</span>
                </td>
                <td>
                  <label className="sr-only" htmlFor={`role-${account.id}`}>
                    Role for {account.email}
                  </label>
                  <select
                    id={`role-${account.id}`}
                    value={account.role}
                    disabled={self || lastOwner}
                    title={self ? 'You can not change your own role' : lastOwner ? 'The team needs at least one owner' : undefined}
                    onChange={(e) => void run(() => setTeamRole(account.id, e.target.value as Role))}
                  >
                    {ROLES.map((role) => (
                      <option key={role} value={role}>
                        {ROLE_INFO[role].label}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="hide-small">
                  <span className={`status ${account.status === 'active' ? 'ready' : account.status === 'locked' ? 'failed' : 'queued'}`}>
                    {statusText(account)}
                  </span>
                </td>
                <td className="doc-actions">
                  {account.status === 'locked' && (
                    <button
                      type="button"
                      className="link-button"
                      aria-label={`Unlock ${account.name || account.email}`}
                      onClick={() => void run(() => unlockTeamMember(account.id))}
                    >
                      Unlock
                    </button>
                  )}
                  {!self && (
                    <button
                      type="button"
                      className="link-button"
                      aria-label={`${account.status === 'invited' ? 'New invite link for' : 'Reset password for'} ${account.name || account.email}`}
                      onClick={() => void reset(account)}
                    >
                      {account.status === 'invited' ? 'New invite link' : 'Reset password'}
                    </button>
                  )}
                  {!self && !lastOwner && (
                    <button
                      type="button"
                      className="link-button danger"
                      aria-label={`Remove ${account.name || account.email}`}
                      onClick={() => void remove(account)}
                    >
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <form className="panel invite-form" onSubmit={invite} noValidate>
        <h2>Invite someone</h2>
        <div className="invite-fields">
          <div className="field">
            <label htmlFor="invite-name">Name</label>
            <input id="invite-name" value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="field" data-invalid={Boolean(formErrors.email)}>
            <label htmlFor="invite-email">Email</label>
            <input
              id="invite-email"
              type="email"
              required
              value={form.email}
              aria-invalid={Boolean(formErrors.email)}
              aria-describedby={formErrors.email ? 'invite-email-error' : undefined}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            {formErrors.email && (
              <p className="field-error" id="invite-email-error">
                {formErrors.email}
              </p>
            )}
          </div>
          <div className="field">
            <label htmlFor="invite-role">Role</label>
            <select id="invite-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_INFO[role].label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="source-hint">{ROLE_INFO[form.role].sentence}</p>
        <button className="button" type="submit" disabled={inviting || !form.email.trim()}>
          {inviting ? 'Making the link…' : 'Make invite link'}
        </button>
      </form>
    </>
  );
}

function PasswordForm() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setState('saving');
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      setState('saved');
    } catch (err) {
      setState('idle');
      setError((err as Error).message);
    }
  }

  return (
    <form className="panel password-form" id="password" onSubmit={onSubmit} noValidate>
      <h2>Your password</h2>
      {state === 'saved' && (
        <p className="notice success" role="status">
          Password changed. Use the new one next time you sign in.
        </p>
      )}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      <div className="field">
        <label htmlFor="current-password">Current password</label>
        <PasswordInput id="current-password" autoComplete="current-password" value={current} onChange={setCurrent} />
      </div>
      <div className="field">
        <label htmlFor="new-password">New password</label>
        <PasswordInput
          id="new-password"
          autoComplete="new-password"
          value={next}
          onChange={setNext}
          describedBy="new-password-help"
        />
        <small id="new-password-help">At least 10 characters. A few unrelated words work well.</small>
      </div>
      <button className="button" type="submit" disabled={state === 'saving' || !current || !next}>
        {state === 'saving' ? 'Saving…' : 'Change password'}
      </button>
    </form>
  );
}

export default function TeamPage() {
  const { me, open } = useConsole();
  const owner = canManageTeam(me.role);
  return (
    <>
      <h1>{owner ? 'Team' : 'Your account'}</h1>
      <p className="lede">
        {open
          ? 'Sign-in is off: anyone who can open this console can use it. Set ADMIN_TOKEN on the API to turn on sign-in and add a team.'
          : owner
            ? 'Who can use this console, and what each person can change.'
            : `Signed in as ${me.email}, ${ROLE_INFO[me.role].label.toLowerCase()}.`}
      </p>
      {!open && owner && (
        <dl className="role-guide">
          {ROLES.map((role) => (
            <div key={role}>
              <dt>{ROLE_INFO[role].label}</dt>
              <dd>{ROLE_INFO[role].can}</dd>
            </div>
          ))}
        </dl>
      )}
      {!open && owner && <TeamList />}
      {!open && me.id && <PasswordForm />}
      {!open && !me.id && (
        <p className="source-hint">
          You signed in with the setup password. To change it, change ADMIN_TOKEN where the API runs.
        </p>
      )}
    </>
  );
}
