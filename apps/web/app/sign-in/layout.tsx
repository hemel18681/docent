import type { Metadata } from 'next';
import { DESCRIPTION, SEO_TITLE } from '@/lib/seo';

// The demo's way in: the page shows the read-only demo account, so this is the page search sends people to.
export const metadata: Metadata = { title: { absolute: SEO_TITLE }, description: DESCRIPTION };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
