'use client';

import { Feedback } from '@/lib/api';

/**
 * "Was this helpful?" under an answer. The caller treats a second press of the chosen thumb as taking it back.
 * The rating shows in Conversations, so the owner can see which answers need better documents.
 */
export function Thumbs({ value, onRate }: { value: Feedback | null; onRate: (value: Feedback) => void }) {
  return (
    <span className="thumbs" role="group" aria-label="Was this answer helpful?">
      <button
        type="button"
        className="thumb"
        aria-pressed={value === 'up'}
        aria-label="Helpful"
        title="Helpful"
        onClick={() => onRate('up')}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M7 10v11H3V10h4zm2 11h8.4a2 2 0 0 0 2-1.6l1.4-7A2 2 0 0 0 18.8 10H14V5.5A2.5 2.5 0 0 0 11.5 3L9 10v11z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <button
        type="button"
        className="thumb"
        aria-pressed={value === 'down'}
        aria-label="Not helpful"
        title="Not helpful"
        onClick={() => onRate('down')}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: 'rotate(180deg)' }}>
          <path
            d="M7 10v11H3V10h4zm2 11h8.4a2 2 0 0 0 2-1.6l1.4-7A2 2 0 0 0 18.8 10H14V5.5A2.5 2.5 0 0 0 11.5 3L9 10v11z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {value && <span className="thumbs-thanks">Thanks</span>}
    </span>
  );
}
