import { confirmSettingsNavigation } from '@/components/settings/useSettingsDraft';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowLeft, Building2, ClipboardList, Forklift, Package, Users } from 'lucide-react';
import { z } from 'zod';
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { useDebounced } from '@/hooks/useDebounced';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';

const kinds = ['equipment', 'part', 'work_order', 'customer', 'team'] as const;
import { searchMatchRank } from '@/utils/searchMatchRank';

const group = {
  equipment: { title: 'Equipment', icon: Forklift, path: 'equipment' },
  part: { title: 'Parts', icon: Package, path: 'inventory' },
  work_order: { title: 'Work orders', icon: ClipboardList, path: 'work-orders' },
  customer: { title: 'Customers', icon: Building2 },
  team: { title: 'Teams', icon: Users, path: 'teams' },
};
const hit = z.object({ kind: z.enum(kinds), id: z.string(), label: z.string(), detail: z.string() });
type Hit = z.infer<typeof hit>;

async function find(org: string, text: string, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('search_shop', { p_org: org, p_query: text }).abortSignal(signal);
  if (error) throw error;
  return z.array(hit).parse(data);
}

// Keep literal matches (a SKU can also start with WO-) alongside the
// number on the work order header or a printed worksheet.
async function searchPage(org: string, term: string, signal: AbortSignal) {
  const job = term.replace(/^WO-([a-f0-9]{8})$/i, '$1')
    .replace(/^([a-f0-9]{4})(?:\.\.\.|…)([a-f0-9]{4})$/i, '$1*$2');
  const rows = await find(org, term, signal);
  if (term !== job) {
    const extra = await find(org, job, signal);
    for (const row of extra) {
      if (row.kind === 'work_order' && !rows.some(r => r.kind === row.kind && r.id === row.id)) rows.push(row);
    }
  }
  return { rows, more: false };
}

const pageSize = 12;

// Customer records may not be linked to a team yet. Show the contact and
// only the related records this user can navigate to in the current shop.
async function related(org: string, id: string, offset: number, signal: AbortSignal) {
  const [teams, machines] = await Promise.all([
    supabase.from('teams').select('id,name').eq('organization_id', org).eq('customer_id', id)
      .order('name').order('id').range(offset, offset + pageSize).abortSignal(signal),
    supabase.from('equipment').select('id,name,serial_number').eq('organization_id', org).eq('customer_id', id)
      .order('name').order('id').range(offset, offset + pageSize).abortSignal(signal),
  ]);
  if (teams.error || machines.error) throw teams.error ?? machines.error;
  const rows: Hit[] = [
    ...teams.data.slice(0, pageSize).map(t => ({ kind: 'team' as const, id: t.id, label: t.name, detail: '' })),
    ...machines.data.slice(0, pageSize).map(e => ({ kind: 'equipment' as const, id: e.id, label: e.name, detail: e.serial_number ?? '' })),
  ];
  return { rows, more: teams.data.length > pageSize || machines.data.length > pageSize };
}

export default function SearchResults({ org, close }: { org: string; close: () => void }) {
  const [query, setQuery] = useState('');
  const [customer, setCustomer] = useState<Hit>();
  const input = useRef<HTMLInputElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  // The dialog shell can mount before this lazy-loaded panel.
  useEffect(() => {
    if (customer) back.current?.focus();
    else input.current?.focus();
  }, [customer]);
  const online = useBrowserOnline();
  const term = query.trim();
  const debounced = useDebounced(term, 240);
  const enough = term.replace(/[*\s]/g, '').length >= 2;
  const ready = enough && debounced === term;
  const result = useInfiniteQuery({
    queryKey: ['shop-search', org, customer?.id, debounced],
    initialPageParam: 0,
    queryFn: ({ signal, pageParam }) => customer
      ? related(org, customer.id, pageParam, signal)
      : searchPage(org, debounced, signal),
    getNextPageParam: (last, pages) => last.more ? pages.length * pageSize : undefined,
    enabled: online && ready,
    retry: false,
    gcTime: 0,
  });
  const rows = ready && online ? result.data?.pages.flatMap(page => page.rows) ?? [] : [];

  function select(row: Hit) {
    if (row.kind === 'customer') {
      setCustomer(row);
      return;
    }
    if (!confirmSettingsNavigation()) return;
    close();
    navigate('/dashboard/' + group[row.kind].path + '/' + row.id);
  }

  const hint = !online ? 'Reconnect to search your shop.'
    : !enough ? 'Enter at least two characters.'
    : !ready || result.isPending ? 'Searching…'
    : result.isError && !result.isFetchNextPageError ? 'Search could not load.'
    : !rows.length ? customer ? 'No linked teams or machines.' : 'No matches. Try a shorter number or a name.'
    : '';

  return (
    <Command shouldFilter={false} label="Shop search" className="min-w-0 rounded-none border-t">
      {customer ? (
        <div className="flex min-w-0 items-center gap-2 border-b p-3">
          <Button type="button" size="icon" variant="ghost" aria-label="Back to search"
            ref={back} onKeyDown={event => event.stopPropagation()} onClick={() => setCustomer(undefined)}><ArrowLeft /></Button>
          <div className="min-w-0 break-words text-sm">
            <p className="font-semibold">{customer.label}</p>
            <p className="text-muted-foreground">{customer.detail || 'No phone or email on file'}</p>
          </div>
        </div>
      ) : (
        <CommandInput ref={input} value={query} onValueChange={setQuery} maxLength={80}
          className="h-12 text-base" placeholder="Unit, serial, part, job, customer or team" />
      )}
      <CommandList className="max-h-[min(50dvh,27rem)]">
        {hint && <div role="status" className="p-6 text-center text-sm text-muted-foreground">
          {hint}
          {result.isError && ready && online && (
            <Button variant="link" type="button" onClick={() => void result.refetch()}>Retry</Button>
          )}
        </div>}
        {!customer && kinds.some(kind => rows.filter(r => r.kind === kind).length >= 6) && (
          <p className="px-3 py-2 text-xs text-muted-foreground">Showing top matches in each category. Type more to narrow the results.</p>
        )}
        {kinds.map(kind => {
          const matches = rows.filter(row => row.kind === kind);
            if (!customer && kind === 'equipment') {
              matches.sort((a, b) => searchMatchRank(term, a.label, a.detail) - searchMatchRank(term, b.label, b.detail));
            }
          if (!matches.length) return null;
          const { title, icon: Icon } = group[kind];
          return (
            <CommandGroup key={kind} heading={title}>
              {matches.map(row => (
                <CommandItem key={row.id} value={kind + row.id} onSelect={() => select(row)}
                  className="min-h-12 cursor-pointer gap-3 px-3 py-2">
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {row.kind === 'work_order' && `WO-${row.id.slice(0, 8).toUpperCase()} · `}{row.label}
                    </span>
                    {row.detail && <span className="block truncate text-xs text-muted-foreground">{row.detail}</span>}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          );
        })}
      </CommandList>
      {customer && online && result.hasNextPage && (
        <Button type="button" variant="ghost" disabled={result.isFetchingNextPage}
          onKeyDown={event => event.stopPropagation()} onClick={() => void result.fetchNextPage()}>
          {result.isFetchingNextPage ? 'Loading…' : result.isFetchNextPageError ? 'Retry loading more' : 'Show more linked records'}
        </Button>
      )}
    </Command>
  );
}
