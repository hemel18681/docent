import { Analytics } from '@vercel/analytics/next';
import type { Metadata, Viewport } from 'next';
import { DESCRIPTION, SEO_TITLE, SITE_NAME, SITE_URL, jsonLd } from '@/lib/seo';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SEO_TITLE, template: '%s | Docent' },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  authors: [{ name: 'Asif Uddin Ahmed Hemel', url: 'https://hemel18681.netlify.app' }],
  keywords: ['AI docs assistant', 'RAG chatbot', 'customer support chatbot', 'answers with citations', 'website chat widget', 'hybrid search'],
  // './' gives every page its own address as the canonical one.
  alternates: { canonical: './' },
  openGraph: { type: 'website', siteName: SITE_NAME, title: SEO_TITLE, description: DESCRIPTION, url: './', locale: 'en_US' },
  twitter: { card: 'summary_large_image', title: SEO_TITLE, description: DESCRIPTION },
  robots: { index: true, follow: true },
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
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd()) }} />
        {children}
        <Analytics />
      </body>
    </html>
  );
}
