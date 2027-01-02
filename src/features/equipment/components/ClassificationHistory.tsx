import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { classificationLabel } from '../utils/classification';
import type { EquipmentClassification } from '../types/equipment';
import { ClassificationFields } from './ClassificationFields';

interface Props {
  machine: Tables<'equipment'>;
  org?: string;
  purchased?: boolean;
  save?: (data: EquipmentClassification) => Promise<unknown>;
}

export function ClassificationHistory({ machine, org, save, purchased }: Props) {
  const { formatDateTime } = useFormatTimestamp();
  const [draft, setDraft] = useState<EquipmentClassification>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function submit() {
    if (!save || !draft || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await save(draft);
      setDraft(undefined);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const history = useQuery({
    queryKey: ['equipment-classification', org, machine.id, machine.updated_at],
    enabled: open && !!org && org === machine.organization_id,
    queryFn: async () => {
      if (!org || org !== machine.organization_id) throw new Error('Equipment unavailable');
      const { data, error } = await supabase.from('equipment_classification_history')
        .select('id, ownership_type, asset_classification, equipment_kind, changed_at')
        .eq('organization_id', org).eq('equipment_id', machine.id)
        .order('changed_at', { ascending: false }).order('id', { ascending: false }).limit(50);
      if (error) throw error;
      return data;
    },
  });
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4 text-sm" aria-label="Ownership and classification">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <h3 className="font-semibold">Ownership and classification</h3>
          <p>{classificationLabel(machine)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {save && !draft && <Button type="button" variant="outline" size="sm" onClick={() => {
            setFailed(false);
            setDraft({ ownership_type: machine.ownership_type, asset_classification: machine.asset_classification,
              equipment_kind: machine.equipment_kind });
          }}>Edit classification</Button>}
          <Button type="button" variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            <History className="mr-2 size-4" />{open ? 'Hide changes' : 'View changes'}
          </Button>
        </div>
      </div>
      {purchased && <p className="text-xs text-muted-foreground">
        Acquisitions &amp; sales records ownership. The purchase locks the make, model, serial number and equipment class.
      </p>}
      {draft && save && (
        <>
          <ClassificationFields hideLegend useOnly={purchased} value={draft} onChange={setDraft} disabled={busy} />
          {failed && <p role="alert">Could not save classification. Check your connection and permissions.</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setDraft(undefined)}>Cancel</Button>
            <Button type="button" disabled={busy} onClick={() => void submit()}>Save classification</Button>
          </div>
        </>
      )}
      {open && (history.isError ? <Button variant="link" onClick={() => void history.refetch()}>Retry loading changes</Button>
        : history.isPending ? <p role="status">Loading history…</p>
        : !history.data.length ? <p>No classification changes recorded.</p>
        : <ol className="divide-y text-sm" aria-label="Latest 50 classification changes">
          {history.data.map(row => (
            <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span>{classificationLabel(row)}</span>
              <time className="text-muted-foreground" dateTime={row.changed_at}>{formatDateTime(row.changed_at)}</time>
            </li>
          ))}
        </ol>)}
    </section>
  );
}
