import { z } from 'zod';

export const organizationFormSchema = z.object({
  name: z.string().trim().min(1, 'Organization name is required').max(100, 'Name must be less than 100 characters'),
  backgroundColor: z.string().trim()
    .refine(value => !value || /^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(value), 'Enter a hex color such as #036 or #003366.')
    .refine(value => !/^#(?:fff|ffffff)$/i.test(value), 'White is reserved. Choose another color or select Use default.')
    .optional(),
  scan_location_collection_enabled: z.boolean().optional(),
});

export type OrganizationFormData = z.infer<typeof organizationFormSchema>;

