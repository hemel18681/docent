/**
 * The Docent mark: a page with one line marked in highlighter yellow, because every
 * answer points back to a marked line in a document. Same shapes as app/icon.svg.
 */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" focusable="false">
      <rect x="3" y="3" width="17" height="22" rx="3" fill="#fbfcf9" stroke="#17262a" strokeWidth="2" />
      <rect x="7" y="9" width="17" height="6" rx="2" fill="#f5dc5a" />
      <path d="M7 19.5h9" stroke="#17262a" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <LogoMark />
      <span className="logo-word">Docent</span>
    </span>
  );
}
