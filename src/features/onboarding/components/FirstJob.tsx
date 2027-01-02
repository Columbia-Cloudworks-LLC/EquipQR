import { DASHBOARD_MOBILE_SCAN_ENTRY_PATH } from '@/features/dashboard/constants/mobileDashboard';
import { LoadError } from '@/components/common/LoadError';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Circle, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';

interface Props {
  org: string;
  equipmentCount: number;
  order?: string;
}

async function firstMachine(org: string, signal: AbortSignal) {
  const [machine, scan] = await Promise.all([
    supabase.from('equipment').select('id').eq('organization_id', org).is('service_released_at', null)
      .order('created_at').limit(1).abortSignal(signal).maybeSingle(),
    supabase.from('scans').select('id,equipment!inner(organization_id)').eq('equipment.organization_id', org)
      .is('equipment.service_released_at', null)
      .limit(1).abortSignal(signal).maybeSingle(),
  ]);
  if (machine.error || scan.error) throw machine.error ?? scan.error;
  return { id: machine.data?.id, scanned: !!scan.data };
}

/** Only rendered for shop administrators before the first completed order. */
export function FirstJob({ org, equipmentCount, order }: Props) {
  const online = useBrowserOnline();
  const { data, isError, refetch } = useQuery({
    queryKey: ['first-job', org, equipmentCount],
    queryFn: ({ signal }) => firstMachine(org, signal),
    enabled: online && equipmentCount > 0,
    staleTime: 0,
  });
  if (online && equipmentCount > 0 && isError) return <LoadError label="shop setup" retry={refetch} />;
  if (!online || (equipmentCount > 0 && !data?.id)) return null;
  const machine = data?.id && '/dashboard/equipment/' + data.id;
  const steps = [
    { label: 'Add your first machine', done: equipmentCount > 0, href: '/dashboard/equipment?create=true' },
    { label: 'Scan a machine’s QR label', done: !!data?.scanned, href: machine && DASHBOARD_MOBILE_SCAN_ENTRY_PATH },
    { label: 'Close your first work order', done: false,
      href: order ? '/dashboard/work-orders/' + order : machine && machine + '?createWorkOrder=true' },
  ];
  const complete = steps.filter(step => step.done).length;
  return (
    <section aria-label="Shop setup" className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Get your shop started</h2>
        <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{complete} of 3</span>
      </div>
      <div className="flex gap-1" aria-hidden>
        {steps.map(step => (
          <div key={step.label} className={step.done ? 'h-1 flex-1 rounded bg-primary' : 'h-1 flex-1 rounded bg-muted'} />
        ))}
      </div>
      <ol className="grid gap-2 lg:grid-cols-3">
        {steps.map(step => (
          <li key={step.label}>
            {step.done || !step.href ? (
              <span className="flex min-h-11 items-center gap-2 px-2 py-2 text-sm text-muted-foreground">
                {step.done ? <CheckCircle2 aria-label="Complete" className="size-4 text-foreground" />
                  : <Circle className="size-4" aria-hidden />}
                {step.label}
              </span>
            ) : (
              <Link className="flex min-h-11 items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm font-medium hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring"
                to={step.href}>
                <Circle className="size-4" aria-hidden />
                {step.label}
                <ChevronRight className="ml-auto size-4" aria-hidden />
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
