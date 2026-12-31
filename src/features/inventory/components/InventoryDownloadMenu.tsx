import React from 'react';
import { toast } from 'sonner';
import { ChevronDown } from 'lucide-react';
import { ExportFormatMenuItems } from '@/components/common/ExportFormatMenuItems';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { InventoryItem } from '@/features/inventory/types/inventory';
import {
  getAllExportHeaders,
  itemsToAllExportRows,
  itemsToJsonExport,
} from '@/features/inventory/utils/inventoryExportUtils';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { arrayToCsv, downloadCsv, downloadJson, filenameWithDate } from '@/utils/exportUtils';

interface InventoryDownloadMenuProps {
  canExport: boolean;
  items: InventoryItem[];
  scope?: import('../utils/inventoryScope').DownloadScope;
  selectedItems?: InventoryItem[];
}

const InventoryDownloadMenu: React.FC<InventoryDownloadMenuProps> = ({
  scope,
  canExport,
  items,
  selectedItems = [],
}) => {
  const { formatDate } = useFormatTimestamp();
  const [pending, setPending] = React.useState(false);
  const hasSelection = selectedItems.length > 0;

  if (!canExport) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-sm font-normal opacity-50 cursor-not-allowed"
            disabled
          >
            Download
            <ChevronDown className="h-3 w-3 text-muted-foreground" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          Export is available to parts managers, owners, and admins
        </TooltipContent>
      </Tooltip>
    );
  }

  async function exportMatches(format: 'csv' | 'json', pageOnly = false) {
    setPending(true);
    try {
      const data = scope && !pageOnly ? await scope.load() : items;
      const filename = filenameWithDate(pageOnly ? 'inventory-page' : 'inventory', format);
      if (format === 'csv') {
        downloadCsv(arrayToCsv(getAllExportHeaders(), itemsToAllExportRows(data, formatDate)), filename);
      } else downloadJson(itemsToJsonExport(data), filename);
    } catch {
      toast.error('Could not verify the complete inventory. Refresh and retry.');
    } finally {
      setPending(false);
    }
  }

  const handleExportSelectedCsv = () => {
    const rows = itemsToAllExportRows(selectedItems, formatDate);
    const csv = arrayToCsv(getAllExportHeaders(), rows);
    downloadCsv(csv, filenameWithDate('inventory-selected', 'csv'));
  };

  const handleExportSelectedJson = () => {
    downloadJson(itemsToJsonExport(selectedItems), filenameWithDate('inventory-selected', 'json'));
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 text-sm font-normal"
          disabled={pending || scope?.busy} aria-label="Download inventory"
        >
          Download
          <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">
          All matches ({scope?.total ?? items.length})
        </DropdownMenuLabel>
        <ExportFormatMenuItems
          onExportCsv={() => void exportMatches('csv')}
          onExportJson={() => void exportMatches('json')}
        />

        {scope && scope.total > items.length && <>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>This page ({items.length})</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => void exportMatches('csv', true)}>CSV (page)</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportMatches('json', true)}>JSON (page)</DropdownMenuItem>
        </>}
        {hasSelection && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">
              Export selected ({selectedItems.length})
            </DropdownMenuLabel>
            <DropdownMenuItem onSelect={handleExportSelectedCsv}>CSV (selected)</DropdownMenuItem>
            <DropdownMenuItem onSelect={handleExportSelectedJson}>JSON (selected)</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default InventoryDownloadMenu;
