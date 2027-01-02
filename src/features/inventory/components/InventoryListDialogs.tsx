import { InventoryItemForm } from '@/features/inventory/components/InventoryItemForm';
import InventoryQRCodeDisplay from '@/features/inventory/components/InventoryQRCodeDisplay';
import { PartsAccessSheet } from '@/features/inventory/components/PartsAccessSheet';
import type { InventoryItem } from '@/features/inventory/types/inventory';

type InventoryListDialogsProps = {
  showForm: boolean;
  showManagersSheet: boolean;
  showQRCode: boolean;
  selectedQRCodeItem: InventoryItem | null;
  editingItem: InventoryItem | null;
  onCloseForm: () => void;
  onCloseQRCode: () => void;
  onManagersSheetOpenChange: (open: boolean) => void;
};

export function InventoryListDialogs({
  showForm,
  showManagersSheet,
  showQRCode,
  selectedQRCodeItem,
  editingItem,
  onCloseForm,
  onCloseQRCode,
  onManagersSheetOpenChange,
}: InventoryListDialogsProps) {
  return (
    <>
      {showForm && (
        <InventoryItemForm
          open={showForm}
          onClose={onCloseForm}
          editingItem={editingItem}
        />
      )}

      {selectedQRCodeItem && (
        <InventoryQRCodeDisplay
          open={showQRCode}
          onClose={onCloseQRCode}
          itemId={selectedQRCodeItem.id}
          itemName={selectedQRCodeItem.name}
          sku={selectedQRCodeItem.sku}
        />
      )}

      <PartsAccessSheet
        open={showManagersSheet}
        onOpenChange={onManagersSheetOpenChange}
      />

    </>
  );
}
