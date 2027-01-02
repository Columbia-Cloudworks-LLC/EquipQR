import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export type LaborCostDialogProps = {
  hidePrices?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  laborHours: string;
  laborRate: string;
  laborNote: string;
  onLaborHoursChange: (value: string) => void;
  onLaborRateChange: (value: string) => void;
  onLaborNoteChange: (value: string) => void;
  onConfirm: () => void | Promise<void>;
  isPending: boolean;
  elapsed?: string;
};

export function LaborCostDialog({
  open,
  onOpenChange,
  laborHours,
  hidePrices = false,
  laborRate,
  laborNote,
  onLaborHoursChange,
  onLaborRateChange,
  onLaborNoteChange,
  onConfirm,
  isPending,
  elapsed,
}: LaborCostDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add labor</DialogTitle>
          <DialogDescription>
            {hidePrices ? 'Review the hours worked and add an optional service note.' : elapsed
              ? `Timed ${elapsed}. Review decimal hours and rate before adding a labor charge. Enter hours manually for short sessions.`
              : 'Billable hours × hourly rate. Saved as a normal cost line (no inventory change).'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="labor-hours">Hours</Label>
            <Input
              id="labor-hours"
              type="text"
              inputMode="decimal"
              value={laborHours}
              onChange={(e) => onLaborHoursChange(e.target.value)}
              disabled={isPending}
            />
          </div>
          {!hidePrices && <div className="space-y-2">
            <Label htmlFor="labor-rate">Hourly rate (USD)</Label>
            <Input
              id="labor-rate"
              type="text"
              inputMode="decimal"
              value={laborRate}
              onChange={(e) => onLaborRateChange(e.target.value)}
              disabled={isPending}
            />
          </div>}
          <div className="space-y-2">
            <Label htmlFor="labor-note">Note (optional)</Label>
            <Input
              id="labor-note"
              value={laborNote}
              onChange={(e) => onLaborNoteChange(e.target.value)}
              placeholder="e.g. Emergency call-out"
              disabled={isPending}
            />
          </div>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void onConfirm()} disabled={isPending}>
            {isPending ? 'Saving…' : 'Save labor'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
