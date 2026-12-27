import { Analytics } from '@vercel/analytics/next';
import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Docent', template: '%s | Docent' },
  description: 'A docs assistant that answers only from the files you give it, with the page it came from.',
  // app/icon.svg and app/favicon.ico are the tab icons, app/apple-icon.png the phone home-screen icon,
  // and app/manifest.ts the web app manifest (Next links all four).
};

// viewport-fit=cover lets the top bar and the source sheet pad around a phone's notch and home bar.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#fbfcf9',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* Loaded from Google Fonts at runtime, so the build needs no network. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700&family=Newsreader:opsz,wght@6..72,400;6..72,500&display=swap"
        />
      </head>
      {/* Browser extensions (Grammarly and others) add attributes to <body> before React loads;
          this stops that from showing as a hydration error. It applies to <body> itself only. */}
      <body suppressHydrationWarning>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
