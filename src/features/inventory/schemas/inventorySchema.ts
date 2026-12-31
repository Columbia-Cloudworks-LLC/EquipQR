import { z } from 'zod';
import type { UseFormReturn } from 'react-hook-form';

/**
 * Schema for a single compatibility rule (manufacturer/model pattern).
 *
 * - manufacturer: Required, non-empty string
 * - model: Optional; null or empty string means "Any Model"
 * - match_type: How `model` should be interpreted (defaults to 'exact')
 * - status: Verification lifecycle (defaults to 'unverified')
 * - notes: Optional free-text verification notes (empty string normalized to null)
 *
 * Must stay in parity with `PartCompatibilityRuleFormData`
 * (src/features/inventory/types/inventory.ts) and the payload emitted by
 * `CompatibilityRulesEditor.handleAddRule`. Zod strips unknown keys by default,
 * so any field used by the editor MUST be declared here or it will be silently
 * dropped on submit.
 */
export const compatibilityRuleSchema = z.object({
  manufacturer: z.string()
    .min(1, 'Manufacturer is required')
    .max(255, 'Manufacturer must be less than 255 characters'),
  model: z.string()
    .max(255, 'Model must be less than 255 characters')
    .nullable()
    .optional()
    .transform(val => val === '' ? null : val),  // Treat empty string as "Any Model"
  match_type: z.enum(['any', 'exact', 'prefix', 'wildcard']).default('exact'),
  status: z.enum(['unverified', 'verified', 'deprecated']).default('unverified'),
  notes: z.string()
    .max(500, 'Notes must be less than 500 characters')
    .nullable()
    .optional()
    .transform(val => (typeof val === 'string' && val.trim() === '' ? null : val))
});

const inventoryFields = z.object({
  name: z.string()
    .min(1, 'Name is required')
    .refine(value => Array.from(value).length <= 255, 'Use at most 255 characters for the name.'),
  description: z.string()
    .max(1000, 'Description must be less than 1000 characters')
    .optional()
    .nullable(),
  sku: z.string()
    .max(100, 'SKU must be less than 100 characters')
    .optional()
    .nullable(),
  external_id: z.string()
    .max(100, 'External ID must be less than 100 characters')
    .optional()
    .nullable(),
  quantity_on_hand: z.number()
    .int('Quantity must be an integer')
    .min(-10000, 'Quantity cannot be less than -10,000 (prevents data entry errors while allowing reasonable backorders)'),
  low_stock_threshold: z.number()
    .int('Low stock threshold must be an integer')
    .min(0, 'Low stock threshold cannot be negative')
    .default(5),
  location: z.string()
    .max(255, 'Location name must be less than 255 characters')
    .optional()
    .nullable(),
  location_address: z.string()
    .max(500, 'Storage address must be less than 500 characters')
    .optional()
    .nullable(),
  location_city: z.string()
    .max(255, 'City must be less than 255 characters')
    .optional()
    .nullable(),
  location_state: z.string()
    .max(255, 'State must be less than 255 characters')
    .optional()
    .nullable(),
  location_country: z.string()
    .max(255, 'Country must be less than 255 characters')
    .optional()
    .nullable(),
  location_lat: z.number().optional().nullable(),
  location_lng: z.number().optional().nullable(),
  default_unit_cost: z.number()
    .min(0, 'Unit cost cannot be negative')
    .max(999999.99, 'Unit cost seems too high')
    .optional()
    .nullable(),
  compatibleEquipmentIds: z.array(z.string().uuid()).default([]),
  // Compatibility rules (manufacturer/model patterns)
  compatibilityRules: z.array(compatibilityRuleSchema).default([]),
  // Alternate parts group assignment (optional)
  alternateGroupMode: z.enum(['none', 'existing', 'new']).default('none'),
  alternateGroupId: z.string().uuid().optional().nullable(),
  newAlternateGroupName: z.string()
    .max(200, 'Group name must be less than 200 characters')
    .optional()
    .nullable()
});

function validGroup(data: Partial<z.input<typeof inventoryFields>>) {
  if (data.alternateGroupMode === 'existing') return Boolean(data.alternateGroupId);
  if (data.alternateGroupMode === 'new') return Boolean(data.newAlternateGroupName?.trim());
  return true;
}
const groupError = {
  message: 'Please select an existing group or provide a name for the new group',
  path: ['alternateGroupId'],
};

export const inventoryItemFormSchema = inventoryFields.refine(validGroup, groupError);
export const inventoryItemUpdateSchema = inventoryFields.partial().refine(validGroup, groupError);

export type InventoryItemFormData = z.infer<typeof inventoryItemFormSchema>;

/**
 * Form input type. Zod `.default()` makes input and output differ, so the form
 * is typed with both (see `InventoryItemFormApi`) to match `zodResolver`.
 */
export type InventoryItemFormInput = z.input<typeof inventoryItemFormSchema>;

export type InventoryItemFormApi = UseFormReturn<
  InventoryItemFormInput,
  unknown,
  InventoryItemFormData
>;

