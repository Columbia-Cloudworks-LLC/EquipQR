/**
 * Shared team-create form value helpers.
 *
 * Lives in its own module so `TeamCreateFields.tsx` can stay
 * `react-refresh/only-export-components` clean.
 */

import type { PlaceLocationData } from '@/components/ui/GooglePlacesAutocomplete';

export interface TeamCreateFieldsValue {
  name: string;
  description: string;
  selectedCustomerId: string | null;
  showNewAccount: boolean;
  newAccountName: string;
  locationData: PlaceLocationData | null;
}

export const emptyTeamCreateFieldsValue = (): TeamCreateFieldsValue => ({
  name: '',
  description: '',
  selectedCustomerId: null,
  showNewAccount: false,
  newAccountName: '',
  locationData: null,
});

export function validateTeamCreateFields(value: TeamCreateFieldsValue) {
  if (!value.name.trim()) return { field: 'name', message: 'Team name is required' };
  if (value.showNewAccount && !value.newAccountName.trim()) {
    return { field: 'customer', message: 'Enter a customer name or cancel the new account.' };
  }
  return null;
}

export function buildTeamCreatePayload(
  organizationId: string,
  value: TeamCreateFieldsValue,
) {
  return {
    name: value.name.trim(),
    description: value.description.trim() || null,
    organization_id: organizationId,
    customer_id: value.showNewAccount ? null : value.selectedCustomerId,
    ...(value.locationData && {
      location_address: value.locationData.street || null,
      location_city: value.locationData.city || null,
      location_state: value.locationData.state || null,
      location_country: value.locationData.country || null,
      location_lat: value.locationData.lat,
      location_lng: value.locationData.lng,
    }),
  };
}
