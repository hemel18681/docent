/** What search engines and link previews are told about the demo. */

/** The one public address. Vercel's other aliases would split search ranking, so they are not used. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://docent-ai-demo.vercel.app').replace(/\/$/, '');
export const SITE_NAME = 'Docent';
export const SEO_TITLE = 'Docent: an AI docs assistant that answers from your own files';
export const DESCRIPTION =
  'Docent answers customer questions using only the help articles, policies and manuals you upload, with the passage and page on every answer. When your files do not cover a question, it says so instead of guessing. Try the live demo and the website chat widget.';
export const REPO_URL = 'https://github.com/hemel18681/docent';
export const AUTHOR = { name: 'Asif Uddin Ahmed Hemel', url: 'https://hemel18681.netlify.app', github: 'https://github.com/hemel18681' };

/**
 * Public pages listed in the sitemap. The console sits behind sign-in, so the demo's way in
 * (the sign-in page with the read-only demo account) and the sample shop page are the ones to find.
 */
export const PUBLIC_PAGES = ['/sign-in', '/sample'];

/** Structured data: the site, the app and who built it. */
export function jsonLd() {
  const author = { '@type': 'Person', name: AUTHOR.name, url: AUTHOR.url, sameAs: [AUTHOR.github] };
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${SITE_URL}/#website`, url: SITE_URL, name: SITE_NAME, description: DESCRIPTION, inLanguage: 'en' },
      {
        '@type': 'WebApplication',
        '@id': `${SITE_URL}/#app`,
        name: SITE_NAME,
        url: SITE_URL,
        description: DESCRIPTION,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        author,
        sameAs: [REPO_URL],
      },
      {
        '@type': 'SoftwareSourceCode',
        name: `${SITE_NAME} source code`,
        codeRepository: REPO_URL,
        programmingLanguage: ['TypeScript', 'NestJS', 'Next.js'],
        runtimePlatform: 'Node.js',
        author,
      },
    ],
  };
}
