'use client';

import { ReactNode, useCallback, useEffect, useState } from 'react';
import { ApiError, checkSession, SessionCheck } from '@/lib/api';
import { ConsoleProvider } from './console-context';
import { SplashLoader } from './loader';
import { ErrorState } from './states';

/**
 * Shows the console only after the API accepts the saved session. A missing or
 * ended session sends the browser to /sign-in (see adminFetch in lib/api.ts).
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'checking' | SessionCheck | { error: string }>('checking');

  const check = useCallback(async () => {
    setState('checking');
    try {
      setState(await checkSession());
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return; // Already on the way to sign-in.
      setState({ error: (error as Error).message });
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  if (state === 'checking') return <SplashLoader label="Opening your console" />;
  if ('error' in state) {
    return (
      <div className="splash">
        <ErrorState title="The console can't reach the API" message={state.error} onRetry={() => void check()} />
      </div>
    );
  }
  return (
    <ConsoleProvider me={state.account} open={state.open}>
      {children}
    </ConsoleProvider>
  );
}
