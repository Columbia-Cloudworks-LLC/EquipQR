import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

// Each queue owns one parameter. Browser Back restores the open page without
// changing the selected team, work order filters or the other queue.
export function useWorkQueuePage(kind: 'planning' | 'followUp' | 'billing' | 'payments', pageSize: number) {
  const [search, setSearch] = useSearchParams();
  const requested = Number(search.get(kind));
  const expanded = Number.isSafeInteger(requested) && requested > 0 && requested <= Number.MAX_SAFE_INTEGER / pageSize;
  const page = expanded ? requested : 1;
  const showPage = useCallback((target: number | null) => {
    const next = new URLSearchParams(search);
    if (target === null) next.delete(kind);
    else next.set(kind, String(target));
    setSearch(next, { replace: true, preventScrollReset: true });
  }, [kind, search, setSearch]);
  return { kind, pageSize, page, expanded, showPage };
}
