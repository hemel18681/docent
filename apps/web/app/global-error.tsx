'use client';

/**
 * Last resort when the root layout itself fails. It replaces the whole page, so it
 * brings its own html, body and inline styles (globals.css may not have loaded).
 */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#edf0ea', color: '#17262a' }}>
        <main style={{ maxWidth: 420, margin: '20vh auto', padding: 24 }}>
          <h1 style={{ fontSize: 22 }}>Docent couldn&apos;t start</h1>
          <p>Something failed while loading the console. Reload the page to try again.</p>
          <button
            type="button"
            onClick={reset}
            style={{ padding: '10px 16px', border: 0, borderRadius: 5, background: '#1d6b62', color: '#fff' }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
