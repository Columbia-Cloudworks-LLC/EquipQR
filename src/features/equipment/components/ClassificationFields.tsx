import { useId } from 'react';
import type { EquipmentClassification } from '../types/equipment';
import { kinds, uses } from '../utils/classification';

const selectClass = 'mt-1.5 block h-10 w-full rounded-md border border-input bg-background px-2 text-base sm:text-sm';

interface Props {
  value: EquipmentClassification;
  onChange: (next: EquipmentClassification) => void;
  disabled: boolean;
  useOnly?: boolean;
  hideLegend?: boolean;
}

export function ClassificationFields({ value, onChange, disabled, useOnly, hideLegend }: Props) {
  const id = useId();
  const { ownership_type: owner, asset_classification: use, equipment_kind: kind } = value;
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3 rounded-lg border p-4 text-sm">
      <legend className={hideLegend ? 'sr-only' : 'px-1 font-semibold'}>Ownership and classification</legend>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0 font-medium">Ownership and use
          <select className={selectClass} aria-describedby={id}
            value={owner === 'customer' ? 'customer' : use ?? ''}
            onChange={event => {
              const value = event.target.value;
              const selected = Object.keys(uses).find((key): key is keyof typeof uses => key === value);
              onChange({
                ownership_type: selected ? 'shop' : value === 'customer' ? 'customer' : null,
                asset_classification: selected ?? null,
                equipment_kind: kind,
              });
            }}>
            {!useOnly && <option value="">Unconfirmed</option>}
            {!useOnly && <option value="customer">Customer-owned</option>}
            <optgroup label="Shop-owned">
              {Object.entries(uses).map(([value, label]) => <option key={value} value={value}>Shop · {label}</option>)}
            </optgroup>
          </select>
        </label>
        <label className="min-w-0 font-medium">Equipment class
          <select className={selectClass} disabled={useOnly} value={kind ?? ''} onChange={event => {
            const selected = Object.keys(kinds).find((key): key is keyof typeof kinds => key === event.target.value);
            onChange({ ownership_type: owner, asset_classification: use, equipment_kind: selected ?? null });
          }}>
            <option value="">Unclassified</option>
            {Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      <p className="text-xs text-muted-foreground" id={id}>
        {useOnly ? 'Change the intended use here. Review the sale again after any change.' :
          'Changing ownership leaves the assigned team, billing customer and service status unchanged.'}
      </p>
    </fieldset>
  );
}
