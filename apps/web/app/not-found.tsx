import Link from 'next/link';
import { LogoMark } from '@/components/logo';

export const metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <main className="standalone">
      <div className="standalone-card">
        <LogoMark size={40} />
        <h1>This page isn&apos;t here</h1>
        <p className="lede">The address may be mistyped, or the page has moved.</p>
        <Link className="button" href="/">
          Go to the chat test
        </Link>
      </div>
    </main>
  );
}
