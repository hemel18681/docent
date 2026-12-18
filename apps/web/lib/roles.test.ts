import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NAV_LINKS } from './layout.ts';
import { canEdit, canManageTeam, visibleNavLinks } from './roles.ts';

test('only owners and editors change things, only owners manage the team', () => {
  assert.deepEqual(
    (['owner', 'editor', 'viewer'] as const).map((role) => [canEdit(role), canManageTeam(role)]),
    [
      [true, true],
      [true, false],
      [false, false],
    ],
  );
});

test('Team shows in the menu for owners only', () => {
  assert.ok(visibleNavLinks(NAV_LINKS, 'owner').some((link) => link.href === '/team'));
  assert.ok(!visibleNavLinks(NAV_LINKS, 'editor').some((link) => link.href === '/team'));
  assert.equal(visibleNavLinks(NAV_LINKS, 'viewer').length, NAV_LINKS.length - 1);
});
