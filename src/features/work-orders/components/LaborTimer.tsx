import { useEffect, useState } from 'react';
import { Pause, Play, Timer } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { LaborCostDialog } from './LaborCostDialog';
import { useLaborEntry } from '../hooks/useLaborEntry';
import type { useWorkTimer } from '../hooks/useWorkTimer';

type Props = { timer: ReturnType<typeof useWorkTimer>; workOrderId: string; editable: boolean; hidePrices?: boolean };

export function LaborTimer({ timer, workOrderId, editable, hidePrices = false }: Props) {
  const [failedRecovery, setFailedRecovery] = useState(false);
  const [discard, setDiscard] = useState(false);
  const entry = useLaborEntry(workOrderId, timer.reset, hidePrices);
  const { entryId, isRunning, pause } = timer;

  useEffect(() => {
    if (!editable && isRunning) pause();
  }, [editable, isRunning, pause]);

  return (
    <section aria-label="Labor timer" className="rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Timer
            className={isRunning ? 'size-5 text-success max-[360px]:hidden' : 'size-5 text-muted-foreground max-[360px]:hidden'}
            aria-hidden
          />
          <div>
            <h2 className="text-xs font-medium text-muted-foreground">
              Labor timer{isRunning ? ' · Running' : entryId ? ' · Paused' : ''}
            </h2>
            <span className="font-mono text-xl font-semibold tabular-nums">{timer.displayTime}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {discard ? (
            <>
              <span className="text-sm">Discard this time?</span>
              <Button size="sm" variant="outline" onClick={() => setDiscard(false)}>Keep</Button>
              <Button size="sm" variant="destructive" onClick={() => { timer.reset(); setDiscard(false); }}>Discard time</Button>
            </>
          ) : (
            <>
              {entryId && <Button size="sm" variant="ghost" onClick={() => { pause(); setDiscard(true); }}>Discard</Button>}
              {editable && (
                <>
                  <Button size="sm" variant="outline" onClick={isRunning ? pause : timer.start}>
                    {isRunning ? <Pause className="mr-1 h-4 w-4" /> : <Play className="mr-1 h-4 w-4" />}
                    {isRunning ? 'Pause timer' : entryId ? 'Resume timer' : 'Start timer'}
                  </Button>
                  {entryId && (
                    <Button size="sm" onClick={() => {
                      const stopped = pause();
                      if (stopped) entry.openForTimer(stopped.id, stopped.elapsedMs / 1000);
                    }}>Log labor</Button>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
      {editable && timer.canRecover && (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="link" size="sm" className="px-0">Recover previous timer</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Did you start this timer?</AlertDialogTitle>
              <AlertDialogDescription>
                An older timer on this device matches this work order. It has no technician name.
                Only recover it if it belongs to you. It will be paused so you can review the hours before logging labor.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Leave it</AlertDialogCancel>
              <AlertDialogAction onClick={() => setFailedRecovery(!timer.recover())}>I started this timer</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {failedRecovery && timer.canRecover && <p role="alert" className="text-sm text-destructive">
        Could not recover the timer. Check browser storage and try again.
      </p>}
      {entryId && <p className="mt-2 text-xs text-muted-foreground">
        {editable ? (hidePrices ? 'Review hours before closing this ticket.' : 'Review hours and rate before closing this ticket.') : 'This ticket is locked. Keep this time for your records or discard it.'}
        {timer.inMemory && ' This timer is only in this tab. Save before reloading.'}
      </p>}
      <LaborCostDialog
        hidePrices={hidePrices}
        open={editable && !!entryId && entry.laborDialogOpen}
        onOpenChange={open => {
          if (entry.savingLabor) return;
          entry.setLaborDialogOpen(open);
        }}
        laborHours={entry.laborHours} laborRate={entry.laborRate} laborNote={entry.laborNote}
        onLaborHoursChange={entry.setLaborHours} onLaborRateChange={entry.setLaborRate}
        onLaborNoteChange={entry.setLaborNote} onConfirm={entry.handleConfirmLabor}
        isPending={entry.savingLabor} elapsed={timer.displayTime}
      />
    </section>
  );
}
