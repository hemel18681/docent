import { ImageResponse } from 'next/og';

export const alt = 'Docent: an AI docs assistant that answers from your own files';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** The link-preview card: the highlighted-page mark, the name and what Docent does. */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 72, background: '#FBFCF9', color: '#17262A' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          <svg width="96" height="96" viewBox="0 0 28 28">
            <rect x="3" y="3" width="17" height="22" rx="3" fill="#FBFCF9" stroke="#17262A" strokeWidth="2" />
            <rect x="7" y="9" width="17" height="6" rx="2" fill="#F5DC5A" />
            <path d="M7 19.5h9" stroke="#17262A" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <div style={{ fontSize: 72, fontWeight: 700 }}>Docent</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ fontSize: 56, fontWeight: 700, lineHeight: 1.15 }}>Answers from your own files, with the page they came from</div>
          <div style={{ fontSize: 32, color: '#52615F' }}>And when the files don&apos;t cover it, Docent says so.</div>
        </div>
        <div style={{ display: 'flex', fontSize: 26, color: '#1D6B62' }}>RAG · hybrid search · cited answers · website widget</div>
      </div>
    ),
    size,
  );
}
