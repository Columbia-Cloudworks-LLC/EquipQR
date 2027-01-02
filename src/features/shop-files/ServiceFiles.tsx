import { useState } from 'react';
import { FileDown, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import type { Chapter } from '@/features/equipment/passport/servicePassport';
import { filenameWithDate } from '@/utils/exportUtils';

interface Props {
  org: string;
  equipment: string;
  ticket?: string;
  checked?: boolean;
  prior?: Chapter[];
}

export function ServiceFiles({ org, equipment, ticket, checked, prior = [] }: Props) {
  const [busy, setBusy] = useState('');
  async function download(checklist: boolean) {
    const kind = !ticket ? 'service-history' : checklist ? 'pm-checklist' : 'work-order';
    setBusy(kind);
    try {
      const { data, error } = await supabase.rpc('service_file', {
        p_org: org, p_equipment: equipment, p_ticket: ticket,
      });
      if (error) throw error;
      const { servicePdf } = await import('./servicePdf');
      const file = servicePdf(kind, data, prior);
      file.save(filenameWithDate(kind + '-' + (ticket ?? equipment).slice(-8), 'pdf'));
    } catch {
      toast.error('Could not create the PDF. Check your connection and try again.');
    } finally {
      setBusy('');
    }
  }
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={!!busy} onClick={() => download(false)}>
        {busy && busy !== 'pm-checklist' ? <Loader2 className="animate-spin" /> : <FileDown />}
        {ticket ? 'Work order PDF' : 'Service history PDF'}
      </Button>
      {ticket && checked && (
        <Button type="button" variant="outline" disabled={!!busy} onClick={() => download(true)}>
          {busy === 'pm-checklist' ? <Loader2 className="animate-spin" /> : <FileDown />}
          PM checklist PDF
        </Button>
      )}
    </div>
  );
}
