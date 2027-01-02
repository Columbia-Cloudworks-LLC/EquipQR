
import React from 'react';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Trash2, Plus } from 'lucide-react';
import { useCustomAttributes, type CustomAttribute } from '@/hooks/useCustomAttributes';

interface CustomAttributesSectionProps {
  initialAttributes?: CustomAttribute[] | Record<string, string | number | boolean | null>;
  onChange: (attributes: CustomAttribute[]) => void;
  hasError?: boolean;
  embedded?: boolean;
}

const CustomAttributesSection: React.FC<CustomAttributesSectionProps> = ({
  initialAttributes = [],
  onChange,
  embedded = false,
  hasError = false
}) => {
  // Convert initialAttributes to the expected format if it's an object
  const normalizedInitialAttributes = React.useMemo(() => {
    if (Array.isArray(initialAttributes)) {
      return initialAttributes;
    }
    
    // Convert object format to array format
    if (initialAttributes && typeof initialAttributes === 'object') {
      return Object.entries(initialAttributes).map(([key, value]) => ({
        id: crypto.randomUUID(),
        key,
        value: String(value ?? '')
      }));
    }
    
    return [];
  }, [initialAttributes]);

  const unitId = React.useId();
  const [unitNumber, setUnitNumber] = React.useState(
    () => normalizedInitialAttributes.find(attr => attr.key === 'unit_number')?.value ?? ''
  );
  const {
    attributes,
    addAttribute,
    removeAttribute,
    updateAttribute,
    getCleanAttributes
  } = useCustomAttributes(normalizedInitialAttributes.filter(attr => attr.key !== 'unit_number'));

  React.useEffect(() => {
    const extra = getCleanAttributes();
    const unit = unitNumber.trim();
    onChange(unit ? [...extra, { id: unitId, key: 'unit_number', value: unit }] : extra);
  }, [attributes, onChange, getCleanAttributes, unitId, unitNumber]);

  const contents = (
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor={unitId}>Unit number or asset ID</Label>
          <Input id={unitId} placeholder="EX-014" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            value={unitNumber} onChange={event => setUnitNumber(event.target.value)} />
          <p className="text-sm text-muted-foreground">Search by the number on your existing tag. Use an EquipQR label to scan.</p>
        </div>
        <div className="flex items-center justify-between">
          {!embedded && (
            <h3 className="font-medium text-sm text-muted-foreground uppercase tracking-wide">
              Custom Attributes
            </h3>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addAttribute}
          >
            <Plus className="h-4 w-4 mr-1" />
            Add Attribute
          </Button>
        </div>

        {hasError && (
          <p className="text-sm text-destructive">
            Attribute names must be unique and not empty
          </p>
        )}

        <div className="space-y-3">
          {attributes.map((attribute) => (
            <div key={attribute.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:flex">
              <div className="min-w-0 flex-1">
                <Label htmlFor={`attr-key-${attribute.id}`} className="mb-1 block text-xs text-muted-foreground">
                  Name
                </Label>
                <Input
                  id={`attr-key-${attribute.id}`}
                  placeholder="Attribute name"
                  value={attribute.key}
                  onChange={(e) => updateAttribute(attribute.id, 'key', e.target.value)}
                />
              </div>
              <div className="min-w-0 flex-1">
                <Label htmlFor={`attr-value-${attribute.id}`} className="mb-1 block text-xs text-muted-foreground">
                  Value
                </Label>
                <Input
                  id={`attr-value-${attribute.id}`}
                  placeholder="Attribute value"
                  value={attribute.value}
                  onChange={(e) => updateAttribute(attribute.id, 'value', e.target.value)}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="col-start-2 row-start-1 row-span-2 self-center"
                onClick={() => removeAttribute(attribute.id)}
                disabled={attributes.length === 1}
                aria-label={`Delete attribute ${attribute.key || 'unnamed'}`}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      </div>
  );

  return embedded ? contents : (
    <Card>
      <CardContent className="pt-4">{contents}</CardContent>
    </Card>
  );
};

export default CustomAttributesSection;
