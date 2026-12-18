import { LogoMark } from './logo';

/**
 * The loading state: the logo's yellow line moves down the page, like a reader
 * marking a document. With reduced motion it stays still and the text carries it.
 */
export function Loader({ label = 'Loading', inline = false }: { label?: string; inline?: boolean }) {
  return (
    <div className={inline ? 'loader inline' : 'loader'} role="status" aria-live="polite">
      <span className="loader-page" aria-hidden="true">
        <span className="loader-line" />
      </span>
      <span className="loader-label">{label}</span>
    </div>
  );
}

/** A full-screen loader with the mark, for the first moment before the console shows. */
export function SplashLoader({ label }: { label: string }) {
  return (
    <div className="splash">
      <LogoMark size={40} />
      <Loader label={label} inline />
    </div>
  );
}
