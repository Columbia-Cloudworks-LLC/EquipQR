import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { DsrRequest } from '@/features/dsr/api/dsrApi';

interface DsrChecklistPanelProps {
  request: DsrRequest;
  pending: boolean;
  onRecord: (step: string, summary: string) => void;
}

export function checklistComplete(request: DsrRequest) {
  return (request.required_checklist_steps ?? []).every(step => {
    const item = request.checklist_progress?.[step];
    return item && typeof item === 'object' && 'completed_at' in item && typeof item.completed_at === 'string';
  });
}

export function DsrChecklistPanel({ request, pending, onRecord }: DsrChecklistPanelProps) {
  const [summaries, setSummaries] = useState<Record<string, string>>({});
  const requiredSteps = request.required_checklist_steps ?? [];
  const progress = (request.checklist_progress ?? {}) as Record<string, { completed_at?: string; actor_email?: string }>;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Checklist</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {request.status === 'processing' && !checklistComplete(request) && (
          <p className="text-sm text-muted-foreground">Record each step after doing the work. Saving a note does not change or delete customer data.</p>
        )}
        {requiredSteps.map((step) => {
          const info = progress[step];
          const label = step.replaceAll('_', ' ');
          const summary = summaries[step] ?? '';
          const done = Boolean(info?.completed_at);
          return (
            <div key={step} className="border-b py-2 last:border-b-0">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium capitalize">{label}</p>
                <span className={`text-xs ${done ? 'text-green-600' : 'text-muted-foreground'}`}>
                  {done ? 'Completed' : 'Pending'}
                </span>
              </div>
              {!done && request.status === 'processing' && step !== 'verify_identity' && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Input className="min-w-0 flex-1 basis-48" aria-label={`Summary for ${label}`}
                    placeholder="Describe the work completed" disabled={pending}
                    value={summary} onChange={event => setSummaries({ ...summaries, [step]: event.target.value })} />
                  <Button disabled={pending || !summary.trim()} onClick={() => onRecord(step, summary.trim())}>
                    Record step
                  </Button>
                </div>
              )}
              {done && (
                <p className="text-xs text-muted-foreground mt-1">
                  {info?.actor_email ?? 'admin'} at {new Date(info?.completed_at as string).toLocaleString()}
                </p>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
