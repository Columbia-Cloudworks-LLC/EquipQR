import { inventoryLocation } from '../../utils/inventorySearch';
import React from 'react';
import { FileText, Image as ImageIcon, Package2, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import InlineEditField from '@/features/equipment/components/InlineEditField';
import ImageUploadWithNote from '@/components/common/ImageUploadWithNote';
import { getStockHealthPresentation } from '@/features/inventory/utils/stockHealth';
import { InventoryItemEffectiveLocationBlock } from '@/features/inventory/pages/components/InventoryItemEffectiveLocationBlock';
import type { InventoryStructuredLocationFields } from '@/features/inventory/utils/inventoryLocationUtils';
import type { SessionOrganization } from '@/types/session';
import { cn } from '@/lib/utils';
import type { InventoryItem, InventoryItemImage } from '@/features/inventory/types/inventory';

interface InventoryItemOverviewTabProps {
  item: InventoryItem;
  organization: SessionOrganization | null;
  canEdit: boolean;
  itemImages: InventoryItemImage[];
  onFieldUpdate: (
    field: 'name' | 'description' | 'sku' | 'external_id' | 'location',
    value: string
  ) => Promise<void>;
  onNumericFieldUpdate: (
    field: 'low_stock_threshold' | 'default_unit_cost',
    value: string
  ) => Promise<void>;
  onSaveStructuredLocation: (location: InventoryStructuredLocationFields) => Promise<void>;
  onDeleteImage: (image: InventoryItemImage) => Promise<void>;
  onUploadImages: (files: File[]) => Promise<void>;
  onDeleteItemRequest?: () => void;
}

const InventoryItemOverviewTab: React.FC<InventoryItemOverviewTabProps> = ({
  item,
  organization,
  canEdit,
  itemImages,
  onFieldUpdate,
  onNumericFieldUpdate,
  onSaveStructuredLocation,
  onDeleteImage,
  onUploadImages,
  onDeleteItemRequest,
}) => {
  const stockHealth = getStockHealthPresentation(item);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <FileText className="h-5 w-5" />
              Basic Information
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="part-name" className="text-sm font-medium text-muted-foreground">Name</Label>
              <div className="mt-0.5">
                <InlineEditField
                  fieldId="part-name"
                  confirmChanges
                  editAriaLabel="Edit name"
                  value={item.name || ''}
                  onSave={(value) => onFieldUpdate('name', value)}
                  canEdit={canEdit}
                  placeholder="Enter item name"
                  className="text-base"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="part-description" className="text-sm font-medium text-muted-foreground">Description</Label>
              <div className="mt-0.5">
                <InlineEditField
                  fieldId="part-description"
                  confirmChanges
                  editAriaLabel="Edit description"
                  value={item.description || ''}
                  onSave={(value) => onFieldUpdate('description', value)}
                  canEdit={canEdit}
                  type="textarea"
                  placeholder="Enter description"
                  className="text-base"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="part-sku" className="text-sm font-medium text-muted-foreground">SKU</Label>
              <div className="mt-0.5">
                <InlineEditField
                  fieldId="part-sku"
                  confirmChanges
                  editAriaLabel="Edit SKU"
                  value={item.sku || ''}
                  onSave={(value) => onFieldUpdate('sku', value)}
                  canEdit={canEdit}
                  placeholder="Enter SKU"
                  className="text-base font-mono"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="part-external-id" className="text-sm font-medium text-muted-foreground">External ID</Label>
              <div className="mt-0.5">
                <InlineEditField
                  fieldId="part-external-id"
                  confirmChanges
                  editAriaLabel="Edit external id"
                  value={item.external_id || ''}
                  onSave={(value) => onFieldUpdate('external_id', value)}
                  canEdit={canEdit}
                  placeholder="Enter external ID"
                  className="text-base font-mono"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              {Object.keys(item.shopBins ?? {}).length > 0 && (
                <p className="text-sm font-medium">Current shop bins · {inventoryLocation(item)}</p>
              )}
              <Label htmlFor="part-location" className="text-sm font-medium text-muted-foreground">Location Name</Label>
              <div className="mt-0.5">
                <InlineEditField
                  fieldId="part-location"
                  confirmChanges
                  editAriaLabel="Edit location name"
                  value={item.location || ''}
                  onSave={(value) => onFieldUpdate('location', value)}
                  canEdit={canEdit}
                  placeholder="Enter location name"
                  className="text-base"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Storage nickname for this part (for example Shelf A or Warehouse B - Ground Level).
                The physical address inherits from your organization unless you override it below.
              </p>
            </div>

            <InventoryItemEffectiveLocationBlock
              item={item}
              organization={organization}
              canEdit={canEdit}
              onSaveStructuredLocation={onSaveStructuredLocation}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <Package2 className="h-5 w-5" />
              Stock Information
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-1.5">
              {item.availableUnits != null && item.availableUnits !== item.quantity_on_hand && (
                <p className="text-lg font-semibold">{item.availableUnits} available</p>
              )}
              <Label className="text-muted-foreground">Quantity on Hand</Label>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <p className="text-2xl font-bold">{item.quantity_on_hand}</p>
                <Badge variant="outline" className={cn('rounded-full px-2 py-0.5 text-xs font-medium', stockHealth.className)}>
                  {stockHealth.label}
                </Badge>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="part-low-stock" className="text-muted-foreground">Low Stock Threshold</Label>
              <div className="mt-0.5">
                <InlineEditField
                  fieldId="part-low-stock"
                  confirmChanges
                  value={String(item.low_stock_threshold)}
                  onSave={(value) => onNumericFieldUpdate('low_stock_threshold', value)}
                  canEdit={canEdit}
                  type="number"
                  placeholder="Enter threshold"
                  className="text-base font-medium"
                  editAriaLabel="Edit low stock threshold"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="part-unit-cost" className="text-muted-foreground">Default Unit Cost</Label>
              <div className="mt-0.5">
                <InlineEditField
                  fieldId="part-unit-cost"
                  confirmChanges
                  value={item.default_unit_cost != null ? String(item.default_unit_cost) : ''}
                  onSave={(value) => onNumericFieldUpdate('default_unit_cost', value)}
                  canEdit={canEdit}
                  type="number"
                  placeholder="Enter unit cost"
                  className="text-base font-medium"
                  displayNode={
                    item.default_unit_cost != null
                      ? `$${Number(item.default_unit_cost).toFixed(2)}`
                      : undefined
                  }
                  editAriaLabel="Edit default unit cost"
                />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <ImageIcon className="h-5 w-5" />
            Images
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {itemImages.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {itemImages.map((img) => (
                <div key={img.id} className="relative group">
                  <div className="aspect-square bg-muted rounded-lg overflow-hidden">
                    <img
                      src={img.file_url}
                      alt={img.file_name}
                      className="w-full h-full object-cover"
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                  {canEdit && (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      aria-label={`Remove image ${img.file_name}`}
                      className="absolute -top-2 -right-2 h-6 w-6 rounded-full p-0 opacity-0 group-hover:opacity-100 transition-opacity"
                      onClick={() => onDeleteImage(img)}
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  )}
                  <p className="text-xs text-muted-foreground mt-1 truncate">{img.file_name}</p>
                </div>
              ))}
            </div>
          )}

          {item.image_url && itemImages.length === 0 && (
            <div>
              <img
                src={item.image_url}
                alt={item.name}
                className="max-w-full h-auto rounded-md"
                loading="lazy"
                decoding="async"
              />
              <p className="text-xs text-muted-foreground mt-2">Legacy image (URL-based)</p>
            </div>
          )}

          {canEdit && itemImages.length < 5 && (
            <ImageUploadWithNote
              onUpload={onUploadImages}
              maxFiles={5 - itemImages.length}
              disabled={false}
            />
          )}

          {!canEdit && itemImages.length === 0 && !item.image_url && (
            <p className="text-sm text-muted-foreground">No images uploaded</p>
          )}
        </CardContent>
      </Card>

      {canEdit && onDeleteItemRequest && (
        <div className="mt-8 space-y-4">
          <Separator />
          <Card className="border-destructive/80 bg-destructive/[0.06] dark:bg-destructive/10">
            <CardHeader>
              <CardTitle className="text-lg font-semibold tracking-tight text-destructive">
                Delete Item
              </CardTitle>
            </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Once you delete an inventory item, there is no going back. This action cannot be undone.
            </p>
            <Button
              variant="destructive"
              onClick={onDeleteItemRequest}
              className="w-full sm:w-auto"
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Delete Inventory Item
            </Button>
          </CardContent>
        </Card>
        </div>
      )}
    </div>
  );
};

export default InventoryItemOverviewTab;
