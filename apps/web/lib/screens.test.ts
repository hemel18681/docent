import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { NAV_LINKS } from './layout.ts';

const file = (path: string) => new URL(`../${path}`, import.meta.url);
const pageFor = (href: string) => (href === '/' ? 'app/(console)/page.tsx' : `app/(console)${href}/page.tsx`);

test('every screen in the design has a page, in the side bar order of the design', () => {
  assert.deepEqual(
    NAV_LINKS.map((l) => l.label),
    ['Chat test', 'Documents', 'Branding and embed', 'Conversations', 'Team'],
  );
  for (const link of NAV_LINKS) assert.ok(existsSync(file(pageFor(link.href))), `missing page for ${link.href}`);
  for (const path of [
    'app/sign-in/page.tsx',
    'app/invite/[token]/page.tsx',
    'app/embed/page.tsx',
    'app/sample/page.tsx',
    'app/(console)/documents/[id]/page.tsx',
    'public/widget.js',
  ]) {
    assert.ok(existsSync(file(path)), `missing ${path}`);
  }
});

test('the logo, favicon and phone icon are in place and use the same mark', () => {
  const icon = readFileSync(file('app/icon.svg'), 'utf8');
  const logo = readFileSync(file('components/logo.tsx'), 'utf8');
  for (const shape of ['x="3" y="3" width="17" height="22"', 'x="7" y="9" width="17" height="6"', '#f5dc5a']) {
    assert.ok(icon.includes(shape), `icon.svg lacks ${shape}`);
    assert.ok(logo.includes(shape), `logo.tsx lacks ${shape}`);
  }
  const png = readFileSync(file('app/apple-icon.png'));
  assert.equal(png.readUInt32BE(16), 180, 'apple-icon.png should be 180 px wide');
  // Browsers ask for /favicon.ico whatever the page says; a 404 there showed in the test.
  const ico = readFileSync(file('app/favicon.ico'));
  assert.deepEqual([...ico.subarray(0, 4)], [0, 0, 1, 0], 'favicon.ico should be a real .ico file');
  const manifest = readFileSync(file('app/manifest.ts'), 'utf8');
  assert.match(manifest, /name: 'Docent'/);
});

test('each console page sets its own tab title', () => {
  for (const page of ['documents', 'settings', 'conversations', 'team']) {
    const layout = readFileSync(file(`app/(console)/${page}/layout.tsx`), 'utf8');
    assert.match(layout, /title: '/, `${page} has no title`);
  }
  const root = readFileSync(file('app/layout.tsx'), 'utf8');
  assert.match(root, /template: '%s \| Docent'/);
  assert.match(root, /<body suppressHydrationWarning/);
});

test('loading, error and not-found states exist for the console', () => {
  for (const path of ['app/(console)/loading.tsx', 'app/(console)/error.tsx', 'app/not-found.tsx', 'app/global-error.tsx']) {
    assert.ok(existsSync(file(path)), `missing ${path}`);
  }
  const error = readFileSync(file('app/(console)/error.tsx'), 'utf8');
  assert.match(error, /^'use client'/, 'error.tsx must be a client component');
});

test('the loader moves only when the person allows motion', () => {
  const css = readFileSync(file('app/globals.css'), 'utf8');
  const animated = css.indexOf('animation: reading');
  const motionBlock = css.lastIndexOf('@media (prefers-reduced-motion: no-preference)', animated);
  assert.ok(animated > 0 && motionBlock > 0 && motionBlock < animated);
});

test('the console refuses to be framed, and only /embed may be', () => {
  const config = readFileSync(file('next.config.ts'), 'utf8');
  assert.match(config, /frame-ancestors 'self'/);
  assert.match(config, /\(\?!embed\)/);
  const proxy = readFileSync(file('proxy.ts'), 'utf8');
  assert.match(proxy, /matcher: '\/embed'/);
});
