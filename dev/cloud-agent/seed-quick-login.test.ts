import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PARENT_PROJECT_REF,
  assertBranchSafeTarget,
  extractCliJson,
  findBranchByName,
  normalizeBranchList,
  parseProjectApiKeys,
  CLOUD_AGENT_EQUIPMENT_SERIAL,
  CLOUD_AGENT_METRO_EQUIPMENT_SERIAL,
  ensureWorkspaceOrgIsNotPersonal,
  getOwnerOrgId,
  formatAnonKeyAssignment,
  resolveDevPassword,
  resolveKeysFromPayload,
} from './seed-quick-login.mjs';

describe('cloud-agent seed-quick-login helpers', () => {
  beforeEach(() => {
    delete process.env.CLOUD_AGENT_QUICK_LOGIN_PASSWORD;
    delete process.env.VITE_DEV_TEST_PASSWORD;
  });

  afterEach(() => {
    delete process.env.CLOUD_AGENT_QUICK_LOGIN_PASSWORD;
    delete process.env.VITE_DEV_TEST_PASSWORD;
  });

  it('requires the quick-login password from env and honors the override', () => {
    expect(() => resolveDevPassword()).toThrow(/CLOUD_AGENT_QUICK_LOGIN_PASSWORD/);
    process.env.CLOUD_AGENT_QUICK_LOGIN_PASSWORD = 'override-pass';
    expect(resolveDevPassword()).toBe('override-pass');
  });

  describe('quick-login workspace selection', () => {
    function ownerQuery(ids: string[]) {
      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        limit: vi.fn(async (count: number) => ({
          data: ids.slice(0, count).map(organization_id => ({ organization_id })),
          error: null,
        })),
      };
      return { from: vi.fn(() => query), query };
    }

    it('looks up only active owner memberships for the fixture user', async () => {
      const admin = ownerQuery(['org-apex']);
      await expect(getOwnerOrgId(admin, 'user-alex')).resolves.toBe('org-apex');
      expect(admin.from).toHaveBeenCalledWith('organization_members');
      expect(admin.query.eq.mock.calls).toEqual([
        ['user_id', 'user-alex'],
        ['role', 'owner'],
        ['status', 'active'],
      ]);
    });

    it('refuses to seed an arbitrary organization when the owner has two active workspaces', async () => {
      const admin = ownerQuery(['older-apex', 'current-apex']);
      await expect(getOwnerOrgId(admin, 'user-alex')).rejects.toThrow(/multiple active owner memberships/i);
    });

    it('reports a missing trigger-created workspace so the caller can retry', async () => {
      await expect(getOwnerOrgId(ownerQuery([]), 'user-alex')).rejects.toThrow(/no owner membership/i);
    });
  });

  it('removes Alex Apex personal-org flag once Apex becomes a shared workspace', async () => {
    const selectMaybeSingle = vi.fn().mockResolvedValue({
      data: { organization_id: 'org-apex' },
      error: null,
    });
    const selectEq = vi.fn(() => ({ maybeSingle: selectMaybeSingle }));
    const selectSelect = vi.fn(() => ({ eq: selectEq }));
    const deleteEqOrganization = vi.fn().mockResolvedValue({ error: null });
    const deleteEqUser = vi.fn(() => ({ eq: deleteEqOrganization }));
    const deleteDelete = vi.fn(() => ({ eq: deleteEqUser }));
    const from = vi.fn((table: string) => {
      if (table === 'personal_organizations') {
        return {
          select: selectSelect,
          delete: deleteDelete,
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });
    const admin = { from };

    const changed = await ensureWorkspaceOrgIsNotPersonal(
      admin,
      'user-alex',
      'org-apex',
    );

    expect(changed).toBe(true);
    expect(from).toHaveBeenCalledWith('personal_organizations');
    expect(selectSelect).toHaveBeenCalledWith('organization_id');
    expect(selectEq).toHaveBeenCalledWith('user_id', 'user-alex');
    expect(deleteEqUser).toHaveBeenCalledWith('user_id', 'user-alex');
    expect(deleteEqOrganization).toHaveBeenCalledWith('organization_id', 'org-apex');
  });

  it('parses legacy anon and service_role api keys', () => {
    const parsed = parseProjectApiKeys([
      { name: 'anon', api_key: 'anon-key-value' },
      { name: 'service_role', api_key: 'service-key-value' },
    ]);
    expect(parsed).toEqual({
      anonKey: 'anon-key-value',
      serviceRoleKey: 'service-key-value',
    });
    expect(
      resolveKeysFromPayload([
        { name: 'anon', api_key: 'anon-key-value' },
        { name: 'service_role', api_key: 'service-key-value' },
      ]),
    ).toEqual(parsed);
    expect(
      resolveKeysFromPayload({
        SUPABASE_ANON_KEY: 'anon-from-branch',
        SUPABASE_SERVICE_ROLE_KEY: 'service-from-branch',
      }),
    ).toEqual({
      anonKey: 'anon-from-branch',
      serviceRoleKey: 'service-from-branch',
    });
    expect(formatAnonKeyAssignment('anon-key-value')).toBe(
      "anon_key='anon-key-value'",
    );
    expect(formatAnonKeyAssignment('anon-key-value')).not.toMatch(/service/i);
  });

  it('refuses parent/production and spoofed hosts', () => {
    expect(() =>
      assertBranchSafeTarget({
        projectRef: PARENT_PROJECT_REF,
        apiUrl: 'https://ymxkzronkhwxzcdcbnwq.supabase.co',
      }),
    ).toThrow(/parent\/production/);

    expect(() =>
      assertBranchSafeTarget({
        projectRef: 'abcdefghijklmnop',
        apiUrl: 'https://supabase.equipqr.app',
      }),
    ).toThrow(/supabase\.equipqr\.app/);

    expect(() =>
      assertBranchSafeTarget({
        projectRef: 'abcdefghijklmnop',
        apiUrl: 'https://supabase.co.attacker.tld',
      }),
    ).toThrow(/does not match expected branch host/);

    expect(() =>
      assertBranchSafeTarget({
        projectRef: 'abcdefghijklmnop',
        apiUrl: 'https://evil.tld/localhost',
      }),
    ).toThrow(/does not match expected branch host/);
  });

  it('allows exact ephemeral supabase.co branch hosts and localhost', () => {
    expect(() =>
      assertBranchSafeTarget({
        projectRef: 'abcdefghijklmnop',
        apiUrl: 'https://abcdefghijklmnop.supabase.co',
      }),
    ).not.toThrow();
    expect(() =>
      assertBranchSafeTarget({
        projectRef: 'abcdefghijklmnop',
        apiUrl: 'http://localhost:54321',
      }),
    ).not.toThrow();
  });

  it('normalizes branch list shapes for lookup', () => {
    const branch = { name: 'agent-demo', project_ref: 'abcdefghijklmnop' };
    expect(normalizeBranchList([branch])).toEqual([branch]);
    expect(normalizeBranchList({ branches: [branch] })).toEqual([branch]);
    expect(normalizeBranchList({ data: [branch] })).toEqual([branch]);
    expect(findBranchByName({ data: [branch] }, 'agent-demo')?.project_ref).toBe(
      'abcdefghijklmnop',
    );
    expect(findBranchByName({ branches: [] }, 'missing')).toBeNull();
  });

  it('uses a cloud-agent equipment serial instead of local fixture UUIDs', () => {
    // Canonical local seed fixture IDs must not be reused (upsert overwrite risk).
    expect(CLOUD_AGENT_EQUIPMENT_SERIAL).not.toMatch(/880e8400|aa0e8400|dd0e8400/);
    expect(CLOUD_AGENT_METRO_EQUIPMENT_SERIAL).not.toMatch(/880e8400|aa0e8400|dd0e8400/);
  });

  it('extracts branch JSON despite ANSI spinner noise', () => {
    const noisy = [
      '\u001b[1G\u001b[J[ spinner noise',
      'Created preview branch:',
      '{',
      '  "name": "agent-demo",',
      '  "project_ref": "abcdefghijklmnop",',
      '  "status": "FUNCTIONS_DEPLOYED"',
      '}',
    ].join('\n');
    expect(extractCliJson(noisy).project_ref).toBe('abcdefghijklmnop');
  });
});
