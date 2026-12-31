import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthGate } from '@/components/auth-gate';
import { BotCard } from '@/components/bot-card';
import { Logo } from '@/components/logo';
import { Nav } from '@/components/nav';
import { SignOut } from '@/components/sign-out';

// The chat test is the console's home page. Each other page sets its own title in its layout.tsx.
// The console needs a signed-in account, so it stays out of search; the demo's sign-in page is the way in.
export const metadata: Metadata = { title: { default: 'Chat test', template: '%s | Docent' }, robots: { index: false, follow: true } };

/** The console: a side bar from 900 px wide; below that, a top bar with a menu button. */
export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGate>
      <div className="shell">
        <header className="appbar">
          <Link href="/" className="brand" aria-label="Docent, chat test">
            <Logo />
          </Link>
          <BotCard />
          <Nav />
          <div className="appbar-foot">
            <p className="appbar-note">Answers come only from your documents. When nothing matches, the bot says so.</p>
            <SignOut />
          </div>
        </header>
        <main className="page">{children}</main>
      </div>
    </AuthGate>
  );
}
