import type { Role } from './api';

/** What each role may do, in the words the Team page uses. */
export const ROLE_INFO: Record<Role, { label: string; can: string; sentence: string }> = {
  owner: {
    label: 'Owner',
    can: 'Everything, including the team and sign-ins',
    sentence: 'Owners can change everything, including the team and sign-ins.',
  },
  editor: {
    label: 'Editor',
    can: 'Documents, settings and conversations',
    sentence: 'Editors can change documents, settings and conversations.',
  },
  viewer: {
    label: 'Viewer',
    can: 'Looks at everything, changes nothing',
    sentence: 'Viewers can look at everything but change nothing.',
  },
};

export const ROLES: Role[] = ['owner', 'editor', 'viewer'];

export const canEdit = (role: Role) => role === 'owner' || role === 'editor';

export const canManageTeam = (role: Role) => role === 'owner';

/** The menu shows Team only to owners. */
export function visibleNavLinks<T extends { href: string }>(links: readonly T[], role: Role): T[] {
  return links.filter((link) => link.href !== '/team' || canManageTeam(role));
}
