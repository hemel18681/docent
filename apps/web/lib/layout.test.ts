import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { BREAKPOINTS, isCurrent, NARROW_QUERY, nextOpenState, screenSize } from './layout.ts';

test('screenSize puts the breakpoints on the right side', () => {
  assert.equal(screenSize(320), 'phone');
  assert.equal(screenSize(390), 'phone');
  assert.equal(screenSize(639), 'phone');
  assert.equal(screenSize(640), 'tablet');
  assert.equal(screenSize(768), 'tablet');
  assert.equal(screenSize(899), 'tablet');
  assert.equal(screenSize(900), 'desktop');
  assert.equal(screenSize(1440), 'desktop');
});

test('the narrow media query ends one pixel below desktop', () => {
  assert.equal(NARROW_QUERY, '(max-width: 899px)');
});

test('globals.css uses the same breakpoints as the components', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  const widths = [...css.matchAll(/@media \((?:max|min)-width: (\d+)px\)/g)].map((m) => Number(m[1]));
  assert.ok(widths.length > 0, 'expected width media queries in globals.css');
  const allowed = new Set([BREAKPOINTS.desktop - 1, BREAKPOINTS.desktop, BREAKPOINTS.tablet - 1, BREAKPOINTS.tablet]);
  for (const width of widths) assert.ok(allowed.has(width), `unexpected breakpoint ${width}px in globals.css`);
});

test('isCurrent matches a page and the pages under it, but "/" only on itself', () => {
  assert.equal(isCurrent('/', '/'), true);
  assert.equal(isCurrent('/documents', '/'), false);
  assert.equal(isCurrent('/documents', '/documents'), true);
  assert.equal(isCurrent('/documents/abc', '/documents'), true);
  assert.equal(isCurrent('/documentsx', '/documents'), false);
});

test('the menu opens on toggle and closes on every other event', () => {
  assert.equal(nextOpenState(false, 'toggle'), true);
  assert.equal(nextOpenState(true, 'toggle'), false);
  for (const event of ['navigate', 'escape', 'became-wide'] as const) {
    assert.equal(nextOpenState(true, event), false, event);
    assert.equal(nextOpenState(false, event), false, event);
  }
});

test('desktop shows the side bar and only narrow screens show the menu button', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  const narrowStart = css.indexOf(`@media ${NARROW_QUERY}`);
  assert.ok(narrowStart > 0, 'expected a narrow media query');
  const base = css.slice(0, narrowStart);
  const narrow = css.slice(narrowStart, css.indexOf('@media (max-width: 639px)'));
  assert.match(base, /\.shell \{[^}]*grid-template-columns: 240px/);
  assert.match(base, /\.menu-button \{[^}]*display: none;/);
  assert.match(narrow, /\.shell \{[^}]*display: block;/);
  assert.match(narrow, /\.menu-button \{[^}]*display: inline-flex;/);
  assert.match(narrow, /\.nav\[data-open='true'\] \{[^}]*display: flex;/);
});
