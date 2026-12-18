'use client';

import { ErrorState } from '@/components/states';

/** Catches a crash in one console page, keeping the side bar so the person can move on. */
export default function ConsoleError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <ErrorState
      title="Something went wrong on this page"
      message={`The page stopped with an error${error.digest ? ` (reference ${error.digest})` : ''}. Try again, or open another page from the menu.`}
      onRetry={reset}
    />
  );
}
