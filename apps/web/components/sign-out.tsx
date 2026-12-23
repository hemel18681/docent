'use client';

import Link from 'next/link';
import { signOut } from '@/lib/api';
import { canManageTeam } from '@/lib/roles';
import { useConsole } from './console-context';

/**
 * Who is signed in, a way to their password (owners have it on Team), and Sign out, which
 * ends the session on the API so the token stops working anywhere.
 */
export function SignOut() {
  const { okToLeave, open, me } = useConsole();
  // With no ADMIN_TOKEN there is nothing to sign out of.
  if (open) return null;
  const who = me.email ? `Signed in as ${me.email}` : 'Signed in with the setup password';
  return (
    <span className="account-links">
      {me.id && !canManageTeam(me.role) && (
        <Link className="link-button" href="/team" title={who}>
          Your account
        </Link>
      )}
      <button
        type="button"
        className="link-button sign-out"
        title={who}
        onClick={async () => {
          if (!(await okToLeave())) return;
          await signOut();
          window.location.assign('/sign-in');
        }}
      >
        Sign out
      </button>
    </span>
  );
}
