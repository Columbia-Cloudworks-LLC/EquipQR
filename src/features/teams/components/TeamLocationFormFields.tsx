import React from 'react';
import { Label } from '@/components/ui/label';
import GooglePlacesAutocomplete, { type PlaceLocationData } from '@/components/ui/GooglePlacesAutocomplete';

export type TeamLocationFormFieldsProps = {
  locationAddress: string;
  onPlaceSelect: (data: PlaceLocationData) => void;
  onClear: () => void;
  isLoaded: boolean;
  locationLabel?: string;
};

export function TeamLocationFormFields({
  locationAddress,
  onPlaceSelect,
  onClear,
  isLoaded,
  locationLabel = 'Location',
}: TeamLocationFormFieldsProps) {
  const inputId = React.useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={inputId}>{locationLabel}</Label>
      <GooglePlacesAutocomplete
        inputId={inputId}
        ariaLabel={locationLabel}
        value={locationAddress}
        onPlaceSelect={onPlaceSelect}
        onClear={onClear}
        placeholder="Search for an address"
        isLoaded={isLoaded}
      />
    </div>
  );
}
