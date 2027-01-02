import { describe, expect, it } from 'vitest';
import type { SessionOrganization } from '@/types/session';
import {
  accountPath, accountSection, isSettingsPath, isShopAdmin, organizationItems, orgLinks,
  personalItems, searchItems, selectedSettingsPath,
} from './settingsRoutes';

const shop: SessionOrganization = {
  name: 'Test', id: 'test', plan: 'free', userRole: 'owner', userStatus: 'active',
  memberCount: 1, maxMembers: 2, features: [], scanLocationCollectionEnabled: false,
};

describe('Settings navigation and search', () => {
  it.each(['member', 'admin', 'owner'] as const)('shows only destinations for a %s', userRole => {
    const org = { ...shop, userRole };
    const links = organizationItems(org).map(item => item.to);
    const results = searchItems(org).map(item => item.to);
    expect(results).toEqual(expect.arrayContaining(links));
    for (const path of [orgLinks.support, orgLinks.ownership]) {
      expect(results.includes(path)).toBe(userRole === 'owner');
    }
    for (const path of [orgLinks.gps, orgLinks.members, orgLinks.integrations, orgLinks.data, orgLinks.audit, orgLinks.requests]) {
      expect(results.includes(path)).toBe(userRole !== 'member');
    }
    expect(links.includes(orgLinks.access)).toBe(userRole !== 'owner');
    expect(personalItems).toHaveLength(4);
  });

  it.each([{ isSupportAccess: true }, { userStatus: 'inactive' }, { userStatus: 'pending' }] as const)(
    'rejects management even with an owner role for %o', extra => {
      const org = { ...shop, ...extra };
      expect(isShopAdmin(org)).toBe(false);
      expect(searchItems(org).map(item => item.to)).toEqual([orgLinks.access]);
    },
  );

  it('finds Leave Organization for members but not temporary support access', () => {
    const member = { ...shop, userRole: 'member' as const };
    expect(searchItems(member).find(item => item.to === orgLinks.access)?.keywords).toContain('leave');
    expect(searchItems({ ...member, isSupportAccess: true })[0].keywords).not.toContain('leave');
  });

  it('never suggests shop settings without a shop', () => {
    expect(searchItems(null)).toEqual([]);
  });

  it('highlights the matching parent on bookmarks and case pages', () => {
    expect(selectedSettingsPath(orgLinks.requests + '/123', '')).toBe(orgLinks.data);
    expect(selectedSettingsPath(orgLinks.overview + '/settings', '#color')).toBe(orgLinks.overview);
    expect(selectedSettingsPath(accountPath, '#personalization')).toBe(accountPath);
    expect(accountSection('#privacy')).toBe('privacy');
    expect(accountSection('#not-a-route')).toBe('profile');
    expect(isSettingsPath('/dashboard/organization/integrations')).toBe(true);
    expect(isSettingsPath('/dashboard/organizations-other')).toBe(false);
    expect(isSettingsPath('/privacy-request')).toBe(false);
  });
});
