import { describe, expect, it } from 'vitest';
import { activeDestination, bottomTabs, defaultOrder, menuLinks, readOrder, serializeOrder } from './navigation';

const owner = defaultOrder({ parts: true, reports: true, admin: true, shopAdmin: true });
const technician = defaultOrder({ parts: false, reports: false, admin: false, shopAdmin: false });

describe('device navigation', () => {
  it('pins Scan and uses the fifth tab once, based on Parts access', () => {
    expect(bottomTabs(owner)).toEqual(['home', 'work', 'scan', 'equipment', 'parts']);
    expect(menuLinks(owner)).toEqual(['teams', 'reports']);
    expect(bottomTabs(technician)).toEqual(['home', 'work', 'scan', 'equipment', 'teams']);
    expect(menuLinks(technician)).toEqual([]);
    expect(technician.workspace).toEqual(['home', 'work', 'equipment', 'teams']);
    expect(technician.tools).toEqual([]);
  });

  it('uses independent access for Parts, reports and each tools group', () => {
    const consumer = defaultOrder({ parts: true, reports: false, admin: false, shopAdmin: false });
    expect(menuLinks(consumer)).toEqual(['teams']);
    expect(consumer.tools).toEqual([]);
    const viewer = defaultOrder({ parts: false, reports: true, admin: false, shopAdmin: false });
    expect(menuLinks(viewer)).toEqual(['reports']);
    const support = defaultOrder({ parts: true, reports: true, admin: true, shopAdmin: false });
    expect(support.tools).toEqual(['forms']);
    expect(support.fleet).toEqual([]);
  });

  it('filters cross-group, retired and duplicated IDs and appends new destinations', () => {
    const raw = JSON.stringify({
      workspace: ['teams', 'home', 'teams', 'retired', 'scan', 'rentals', 'reports'],
      tools: ['fleet', 'forms', 'fleet'],
      forms: ['quickForms', 'acquisitions'],
      fleet: ['documents', 'pm'],
      mobile: ['equipment', 'work', 'parts', 'home'],
    });
    const order = readOrder(owner, raw, 'desktop');
    expect(order.workspace).toEqual(['teams', 'home', 'reports', 'work', 'equipment', 'parts']);
    expect(order.tools).toEqual(['fleet', 'forms']);
    expect(order.forms).toEqual(['quickForms', 'pm', 'checkIns']);
    expect(order.fleet).toEqual(['documents', 'acquisitions', 'rentals', 'transport', 'financing']);
    expect(order.mobile).toEqual(owner.mobile);
    const reduced = readOrder(technician, raw, 'desktop');
    expect(reduced.workspace).toEqual(['teams', 'home', 'work', 'equipment']);
    expect(reduced.forms).toEqual([]);
    expect(reduced.fleet).toEqual([]);
    expect(reduced.tools).toEqual([]);
    expect(bottomTabs(readOrder(technician, raw, 'mobile'))).toEqual(['equipment', 'work', 'scan', 'home', 'teams']);
  });

  it('does not serialize the other layout or any fixed controls', () => {
    expect(JSON.parse(serializeOrder(owner, 'mobile'))).toEqual({ mobile: owner.mobile });
    expect(JSON.parse(serializeOrder(owner, 'desktop'))).not.toHaveProperty('mobile');
    expect(serializeOrder(owner, 'mobile')).not.toContain('scan');
  });

  it.each([null, 'null', 'bad json', '[]', '{"workspace":42,"tools":false,"mobile":{}}'])(
    'recovers the default order from %s', raw => {
      expect(readOrder(owner, raw, 'mobile')).toEqual(owner);
      expect(readOrder(owner, raw, 'desktop')).toEqual(owner);
    },
  );

  it.each([
    ['', 'home'], ['/work-orders/123', 'work'], ['/finished-paperwork', 'work'],
    ['/equipment/bulk', 'equipment'], ['/fleet-map', 'equipment'], ['/teams/123/', 'teams'],
    ['/part-lookup', 'parts'], ['/alternate-groups/123', 'parts'], ['/inventory/bulk', 'parts'],
    ['/pm-templates/123/edit', 'pm'], ['/organization/integrations', 'settings'], ['/settings', 'settings'],
    ['/dsr/case', 'settings'], ['/audit-log', 'settings'], ['/support', 'help'], ['/notifications', 'notifications'],
    ['/equipment-other', undefined], ['/unknown', undefined],
  ])('resolves the section for /dashboard%s', (path, section) => {
    expect(activeDestination('/dashboard' + path)).toBe(section);
  });
});
