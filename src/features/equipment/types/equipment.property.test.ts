import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  createEquipmentValidationSchema, equipmentFormSchema, parseCustomAttributes,
} from '@/features/equipment/types/equipment';
import { check } from '@vitest-harness/properties/check';

const id = fc.uuid({ version: 4 });
const name = fc.string({ minLength: 1, maxLength: 45 });
const asset = {
  name: 'Loader', manufacturer: 'Acme', model: 'L', serial_number: '001',
  status: 'active', location: 'Depot', installation_date: '2025-01-01', notes: '',
};

describe('Equipment forms', () => {
  it('applies equipment team assignment rules to a member on the selected team', () =>
    check(fc.tuple(id, fc.constantFrom('viewer', 'manager', 'technician'), fc.boolean()),
      ([teamId, role, assigned]) => {
        const schema = createEquipmentValidationSchema({
          userRole: 'member', isOrgAdmin: false, teamMemberships: [{ teamId, role }],
        });
        const team = assigned ? teamId : undefined;
        expect(schema.safeParse({ ...asset, team_id: team }).success).toBe(assigned && role !== 'viewer');
        expect(schema.safeParse({ ...asset, team_id: 'other-' + teamId }).success).toBe(false);
      }));

  it('retains scalar equipment metadata and checks nonnegative meter readings', () =>
    check(fc.tuple(name, fc.integer({ min: -25, max: 300 }), fc.boolean()), ([tag, hours, active]) => {
      const attributes = { tag, active, hours, site: null };
      const result = equipmentFormSchema.safeParse({ ...asset, working_hours: hours, custom_attributes: attributes });
      expect(result.success).toBe(hours >= 0);
      if (result.success) expect(result.data.custom_attributes).toEqual(attributes);
      const nested = { ...attributes, details: { tag }, labels: [tag] };
      expect(parseCustomAttributes(nested)).toEqual(attributes);
      expect(equipmentFormSchema.safeParse({ ...asset, custom_attributes: nested }).success).toBe(false);
    }));
});
