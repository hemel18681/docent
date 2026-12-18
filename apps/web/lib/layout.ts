/**
 * Screen-size rules shared by the console's components and CSS.
 * The numbers must match the @media queries in app/globals.css.
 *
 *   phone    < 640 px   one column, tables become cards
 *   tablet   640–899 px one column, menu behind a button
 *   desktop  >= 900 px  menu always shown, chat and sources side by side
 */
export const BREAKPOINTS = { tablet: 640, desktop: 900 } as const;

export type ScreenSize = 'phone' | 'tablet' | 'desktop';

export function screenSize(width: number): ScreenSize {
  if (width >= BREAKPOINTS.desktop) return 'desktop';
  if (width >= BREAKPOINTS.tablet) return 'tablet';
  return 'phone';
}

/** Media query that is true while the menu has to sit behind the menu button. */
export const NARROW_QUERY = `(max-width: ${BREAKPOINTS.desktop - 1}px)`;

/** The console's screens, in the order of the side bar in the design. */
export const NAV_LINKS = [
  { href: '/', label: 'Chat test' },
  { href: '/documents', label: 'Documents' },
  { href: '/settings', label: 'Branding and embed' },
  { href: '/conversations', label: 'Conversations' },
  { href: '/team', label: 'Team' },
] as const;

/** A link is current on its own page and on pages below it, but "/" only on itself. */
export function isCurrent(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export type MenuEvent = 'toggle' | 'navigate' | 'escape' | 'became-wide';

/** Open or closed state of the phone menu (and of the source sheet, which follows the same rules). */
export function nextOpenState(open: boolean, event: MenuEvent): boolean {
  switch (event) {
    case 'toggle':
      return !open;
    case 'navigate':
    case 'escape':
    case 'became-wide':
      return false;
  }
}
