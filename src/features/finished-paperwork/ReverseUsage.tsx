import { useState } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Desk, Slip } from './contract';

interface ReverseProps {
  slip: Slip;
  desk: Desk;
  busy: boolean;
  close: () => void;
  confirm: (reason: string) => void;
}

export function ReverseUsage({ slip, desk, busy, close, confirm }: ReverseProps) {
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent data-clarity-mask="true" className="max-w-[calc(100vw-1rem)] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Reverse recorded stock usage?</DialogTitle>
          <DialogDescription>
            For {slip.paper.reference}, return all of the counts below to stock. The service stays recorded and
            billing stays on hold.
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-2 rounded-lg bg-muted p-3 text-sm">
          {slip.moves?.map((m) => {
            const item = desk.items.find((i) => i.id === m.itemId);
            const line = slip.paper.lines.find((l) => l.id === m.lineId);
            const unit = desk.settings.units.find((u) => u.itemId === m.itemId)?.countUnit;
            return (
              <li key={m.lineId} className="break-words">
                <strong>
                  Return {m.before - m.after} {unit}
                </strong>{' '}
                · {item?.sku || line?.description} · {item?.location || line?.source || 'Stock'}
              </li>
            );
          })}
        </ul>
        <p className="text-sm">
          A linked correction keeps the original history. Check all parts, edit the lines and review usage again
          before finishing.
        </p>
        <div>
          <label htmlFor="reverse-reason" className="text-sm font-medium">
            Reason for the correction
          </label>
          <Textarea
            id="reverse-reason"
            className="mt-1"
            required
            disabled={busy}
            maxLength={1000}
            value={reason}
            placeholder="What was entered incorrectly?"
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap-reverse justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={close}>
            Keep recorded usage
          </Button>
          <Button disabled={busy || !reason.trim()} onClick={() => confirm(reason.trim())}>
            {busy ? 'Working…' : 'Reverse stock usage'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
