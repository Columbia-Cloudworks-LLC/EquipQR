import { lazy, Suspense, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';

const SearchResults = lazy(() => import('./SearchResults'));

function SearchButton({ org, name }: { org: string; name: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.shiftKey || event.repeat) return;
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      if (!open && document.querySelector('[role="dialog"][data-state="open"],[role="alertdialog"]')) return;
      event.preventDefault();
      setOpen(current => !current);
    }
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [open]);

  return (
    <>
      <Button type="button" aria-label="Search shop, Ctrl / ⌘ K" aria-keyshortcuts="Control+k Meta+k"
        variant="outline" size="sm" className="shrink-0 border-transparent px-2 lg:border-input lg:px-3"
        onClick={() => setOpen(true)}>
        <Search aria-hidden />
        <span className="hidden lg:inline">Search shop</span>{' '}
        <kbd aria-hidden className="ml-3 hidden text-xs text-muted-foreground xl:inline">Ctrl / ⌘ K</kbd>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="lg" className="w-[calc(100%-1.5rem)] min-w-0 gap-0 overflow-x-hidden overflow-y-auto p-0">
          <div className="min-w-0 space-y-1 px-4 pt-4 pr-12 pb-3">
            <DialogTitle className="break-words">Search {name}</DialogTitle>
            <DialogDescription>Search all teams you can access. Use * between fragments, like 1R*750.</DialogDescription>
          </div>
          <Suspense fallback={<p role="status" className="p-5 text-sm">Opening search…</p>}>
            <SearchResults org={org} close={() => setOpen(false)} />
          </Suspense>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ShopSearch() {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  if (!currentOrganization || !user) return null;
  return <SearchButton key={user.id + currentOrganization.id} org={currentOrganization.id} name={currentOrganization.name} />;
}
