'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { MouseEvent, useEffect, useState } from 'react';
import { isCurrent, NARROW_QUERY, NAV_LINKS, nextOpenState } from '@/lib/layout';
import { visibleNavLinks } from '@/lib/roles';
import { BotCard } from './bot-card';
import { useConsole } from './console-context';
import { SignOut } from './sign-out';

/**
 * From 900 px the links sit in the side bar. Below that they move behind a
 * menu button and open as a panel under the top bar (CSS does the hiding).
 */
export function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const { me, okToLeave } = useConsole();
  const [open, setOpen] = useState(false);

  // A page with unsaved changes (Branding and embed) asks before the menu takes you away.
  async function follow(event: MouseEvent<HTMLAnchorElement>, href: string) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return; // New tab: nothing is lost.
    event.preventDefault();
    if (await okToLeave()) router.push(href);
  }

  // Close after moving to another page.
  useEffect(() => setOpen((current) => nextOpenState(current, 'navigate')), [pathname]);

  // Close on Escape, and when the window grows past the phone layout.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen((current) => nextOpenState(current, 'escape'));
    };
    const narrow = window.matchMedia(NARROW_QUERY);
    const onChange = () => {
      if (!narrow.matches) setOpen((current) => nextOpenState(current, 'became-wide'));
    };
    window.addEventListener('keydown', onKey);
    narrow.addEventListener('change', onChange);
    return () => {
      window.removeEventListener('keydown', onKey);
      narrow.removeEventListener('change', onChange);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="menu-button"
        aria-expanded={open}
        aria-controls="main-nav"
        aria-label={open ? 'Close menu' : 'Open menu'}
        onClick={() => setOpen((current) => nextOpenState(current, 'toggle'))}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
          {open ? (
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          ) : (
            <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          )}
        </svg>
      </button>
      <nav id="main-nav" className="nav" aria-label="Main" data-open={open}>
        {/* On wide screens the bot card sits above the menu; on phones it opens with the menu. */}
        <div className="narrow-only nav-bot">
          <BotCard />
        </div>
        {visibleNavLinks(NAV_LINKS, me.role).map((link) => (
          <Link
            key={link.href}
            href={link.href}
            onClick={(event) => void follow(event, link.href)}
            aria-current={isCurrent(pathname, link.href) ? 'page' : undefined}
          >
            {link.label}
          </Link>
        ))}
        {/* On wide screens Sign out sits at the foot of the side bar instead. */}
        <span className="narrow-only">
          <SignOut />
        </span>
      </nav>
    </>
  );
}
