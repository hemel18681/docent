'use client';

import { useEffect, useRef, useState } from 'react';

export interface ToastRequest {
  message: string;
  /** For example "Undo". Pressing it calls onAction and closes the message. */
  actionLabel?: string;
  onAction?: () => void;
  /**
   * Called when the message closes without the action: the time ran out, it was closed,
   * another message replaced it, or the tab is closing. The console calls it in the last two cases.
   */
  onExpire?: () => void;
  /** How long it stays, in milliseconds. Undo messages stay 8 seconds. */
  duration?: number;
}

/**
 * A short message at the bottom of the screen, read out by screen readers.
 * The timer pauses while the pointer or keyboard focus is on it, so Undo stays reachable.
 */
export function Toast({ message, actionLabel, onAction, onExpire, duration = 8000, onDone }: ToastRequest & { onDone: () => void }) {
  const [paused, setPaused] = useState(false);
  const settled = useRef(false);
  const left = useRef(duration);

  const finish = (acted: boolean) => {
    if (settled.current) return;
    settled.current = true;
    if (acted) onAction?.();
    else onExpire?.();
    onDone();
  };

  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const timer = setTimeout(() => finish(false), left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - started;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused]);

  return (
    <div
      className="toast"
      role="status"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span>{message}</span>
      {actionLabel && (
        <button type="button" className="toast-action" onClick={() => finish(true)}>
          {actionLabel}
        </button>
      )}
      <button type="button" className="toast-close" aria-label="Close message" onClick={() => finish(false)}>
        ×
      </button>
    </div>
  );
}
