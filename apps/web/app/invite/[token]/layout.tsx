import type { Metadata } from 'next';

// Kept out of search: the widget frame and invitation links are not pages to land on.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
