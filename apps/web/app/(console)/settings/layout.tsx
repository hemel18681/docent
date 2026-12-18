import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Branding and embed' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
