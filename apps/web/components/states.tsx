import type { ReactNode } from 'react';

/** An empty list: says what will show here and what to do first. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="state empty">
      <svg width="40" height="40" viewBox="0 0 28 28" aria-hidden="true">
        <rect x="5" y="3" width="17" height="22" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M9 10h9M9 14h9M9 18h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/** Something failed: says what, and offers the one step that may fix it. */
export function ErrorState({
  title = "This page couldn't load",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="state error" role="alert">
      <h2>{title}</h2>
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="button quiet" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
