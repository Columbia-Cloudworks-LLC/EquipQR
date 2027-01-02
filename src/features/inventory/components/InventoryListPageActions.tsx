import { Link } from 'react-router-dom';
import { Plus, Table2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

type InventoryListPageActionsProps = {
  canCreate: boolean;
  canManage: boolean;
  onOpenManagersSheet: () => void;
  onAddItem: () => void;
  onNavigateBulk: () => void;
};

export function InventoryListPageActions({
  canCreate,
  canManage,
  onOpenManagersSheet,
  onAddItem,
  onNavigateBulk,
}: InventoryListPageActionsProps) {
  return (
    <div className="flex items-center gap-2">
      <Button asChild variant="outline"><Link to="/dashboard/inventory/receiving">Receive parts</Link></Button>
      {canCreate && (
        <Button className="md:hidden" onClick={onAddItem} aria-label="Add inventory item">
          <Plus aria-hidden /> Add item
        </Button>
      )}
      {canManage && (
        <Button
          variant="outline"
          onClick={onOpenManagersSheet}
          className="hidden md:inline-flex"
        >
          <Users className="mr-2 h-4 w-4" />
          Parts Access
        </Button>
      )}

      {canCreate && (
        <div className="hidden md:inline-flex">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                Add Item
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onAddItem}>
                <Plus className="mr-2 h-4 w-4" />
                Add one part
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/dashboard/inventory/receiving">
                  <Table2 className="mr-2 h-4 w-4" />
                  Receive parts · scan, grid or CSV
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onNavigateBulk}>
                <Table2 className="mr-2 h-4 w-4" />
                Bulk edit existing items
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

    </div>
  );
}
