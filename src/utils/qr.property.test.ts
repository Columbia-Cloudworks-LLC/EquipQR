import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  equipmentQRPath, inventoryQRPath, operatorCheckInQRPath, parseEquipQRTarget,
  quickFormQRPath, workOrderQRPath,
} from '@/utils/qr';
import {
  buildGoogleOAuthRedirectTo, getSafeNextParam, getSafeRedirectPath, toSameOriginPath,
} from '@/utils/redirectValidation';
import { check } from '@vitest-harness/properties/check';

const origin = 'https://app.example.invalid';
const id = fc.uuid({ version: 4 });
const stickerOrigin = fc.constantFrom('', origin, 'https://equipqr.app', 'https://preview.equipqr.app');
const org = fc.option(id, { nil: undefined });

describe('Scans and return destinations', () => {
  it('keeps the record and optional organization across canonical and legacy equipment routes', () =>
    check(fc.tuple(stickerOrigin, id, org), ([base, equipmentId, orgId]) => {
      const path = equipmentQRPath(equipmentId, orgId);
      const legacy = path.replace('/qr/equipment/', '/qr/');
      for (const route of [path, legacy]) {
        const result = parseEquipQRTarget(base + route + '#label', origin);
        expect(result).toEqual({ ok: true, kind: 'equipment', equipmentId, path, orgId });
        expect(toSameOriginPath(path)).toBe(path);
      }
    }));

  it('preserves typed part, work order and public form routes', () =>
    check(fc.tuple(stickerOrigin, id), ([base, key]) => {
      const targets = [
        { kind: 'inventory', itemId: key, path: inventoryQRPath(key) },
        { kind: 'workOrder', workOrderId: key, path: workOrderQRPath(key) },
        { kind: 'operatorCheckIn', token: key, path: operatorCheckInQRPath(key) },
        { kind: 'quickForm', token: key, path: quickFormQRPath(key) },
      ];
      for (const target of targets) {
        const got = parseEquipQRTarget(base + target.path + '?label=shop', origin);
        expect(got).toEqual({ ok: true, ...target });
        expect(new URL(target.path, origin).origin).toBe(origin);
      }
    }));

  it('rejects unrelated hosts in absolute and network-path references', () =>
    check(fc.tuple(id, fc.boolean()), ([key, absolute]) => {
      const external = (absolute ? 'https:' : '') + '//other.example.invalid' + inventoryQRPath(key);
      expect(parseEquipQRTarget(external, origin)).toMatchObject({ ok: false, reason: 'external' });
      expect(getSafeRedirectPath(external, '/home')).toBe('/home');
      expect(getSafeNextParam('?next=' + encodeURIComponent(external))).toBeNull();
      expect(buildGoogleOAuthRedirectTo(origin, external)).toBe(origin + '/auth');
    }));

  it('carries a single local destination through the OAuth query round trip', () =>
    check(fc.tuple(id, fc.string({ maxLength: 64 })), ([key, label]) => {
      const path = workOrderQRPath(key) + '?note=' + encodeURIComponent(label) + '#history';
      const redirect = new URL(buildGoogleOAuthRedirectTo(origin, path));
      expect(redirect.origin).toBe(origin);
      expect(redirect.pathname).toBe('/auth');
      expect([...redirect.searchParams.keys()]).toEqual(['next']);
      expect(getSafeNextParam(redirect.search)).toBe(path);
      // URL serialization may escape additional characters such as apostrophes.
      const local = toSameOriginPath(path);
      const resolved = new URL(local, origin);
      expect(resolved.origin).toBe(origin);
      expect(resolved.pathname).toBe(workOrderQRPath(key));
      expect([...resolved.searchParams]).toEqual([['note', label]]);
      expect(resolved.hash).toBe('#history');
      expect(toSameOriginPath(local)).toBe(local);
    }));

  it('returns a local QR path or a structured rejection for arbitrary scanner text', () =>
    check(fc.oneof(fc.string({ maxLength: 100 }), fc.string({ maxLength: 45 }).map(s => '/qr/' + s)),
      raw => {
        const result = parseEquipQRTarget(raw, origin);
        if (!result.ok) {
          expect(['empty', 'malformed', 'external', 'unsupported']).toContain(result.reason);
          return;
        }
        const target = new URL(result.path, origin);
        expect(target.origin).toBe(origin);
        expect(target.pathname.startsWith('/qr/')).toBe(true);
        expect(target.hash).toBe('');
        expect([...target.searchParams.keys()].every(key => key === 'org')).toBe(true);
      }));
});

it('handles malformed encoding, duplicate hints and unsupported route shapes locally', () =>
  check(fc.tuple(id, fc.constantFrom('%', '%ff', '%2F', '%252F', '/extra', '?org=one&org=two')),
    ([key, suffix]) => {
      const path = equipmentQRPath(key) + suffix;
      expect(parseEquipQRTarget(path, origin).ok).toBe(false);
      expect(getSafeNextParam('?next=' + encodeURIComponent(path))).toBeNull();
    }));

it('rejects ambiguous post-login destinations', () => {
  expect(getSafeNextParam('?next=/dashboard&next=/auth')).toBeNull();
  expect(toSameOriginPath('/%2fother.example.invalid')).toBe('/');
  expect(getSafeRedirectPath('/\\other.example.invalid')).toBe('/');
});
