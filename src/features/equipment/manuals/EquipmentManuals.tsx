import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Download, FileText, Loader2, Paperclip, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogDescription } from '@/components/ui/dialog';
import { attachPdf, categories, downloadPdf, listManuals, removeManuals, type Category, type Manual } from './manualFiles';

type Props = { org: string; equipment: string; manage?: boolean };

function Upload({ org, equipment, refresh }: Props & { refresh: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<Category>('manual');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function attach() {
    const file = input.current?.files?.[0];
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      await attachPdf(org, equipment, category, file);
      toast.success('PDF attached');
      if (input.current) input.current.value = '';
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not attach the PDF.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="min-w-0 space-y-3 border-t pt-4" onSubmit={event => { event.preventDefault(); void attach(); }}>
      <label className="block space-y-1 text-sm font-medium">
        Document type
        <select value={category} disabled={busy} onChange={event => setCategory(event.target.value as Category)}
          className="mt-1 block h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
          {Object.entries(categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <Input type="file" accept=".pdf,application/pdf" ref={input} required disabled={busy}
        aria-label="Choose equipment PDF" onChange={() => setError('')} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">PDF up to 25 MB</p>
        <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Paperclip />} Attach PDF</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  );
}

function FileRow({ file, manage, refresh }: { file: Manual; manage: boolean; refresh: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  async function run(remove: boolean) {
    setBusy(true);
    try {
      if (remove) {
        await removeManuals([file]);
        toast.success('PDF removed');
        refresh();
      } else await downloadPdf(file);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open this document.');
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }
  return (
    <li className="space-y-2 py-2">
      <div className="flex items-center gap-2">
        <FileText aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium break-words">{file.name}</p>
          <p className="text-xs text-muted-foreground">{file.category} · {Math.ceil(file.size / 1024).toLocaleString()} KB</p>
        </div>
        <Button type="button" variant="outline" size="icon" aria-label={'Download ' + file.name}
          disabled={busy} onClick={() => void run(false)}>
          {busy ? <Loader2 className="animate-spin" /> : <Download />}
        </Button>
        {manage && <Button type="button" size="icon" variant="ghost" aria-label={'Remove ' + file.name}
          disabled={busy} onClick={() => setConfirm(true)}><Trash2 /></Button>}
      </div>
      {confirm && <div className="space-y-2 rounded-md border p-3">
        <p className="text-sm">Permanently remove this PDF for everyone on this machine?</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setConfirm(false)}>Cancel</Button>
          <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void run(true)}>Remove PDF</Button>
        </div>
      </div>}
    </li>
  );
}

export function EquipmentManuals({ org, equipment, manage = false }: Props) {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const online = useBrowserOnline();
  const { data, isError, isPending, refetch } = useQuery({
    queryKey: ['equipment-manuals', user?.id, org, equipment],
    queryFn: () => listManuals(org, equipment),
    enabled: !!user && online,
    gcTime: 0,
    retry: false,
  });
  const refresh = () => { void refetch(); };
  if (!user || !online || (!manage && !data?.length && !isError)) return null;
  return (
    <div className="mt-3">
      <Button type="button" variant="outline" onClick={() => { setOpen(true); refresh(); }}>
        <BookOpen /> Manuals and documents{data?.length ? ' (' + data.length + ')' : ''}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[calc(100%-1.5rem)] min-w-0 p-4 sm:p-6">
          <DialogHeader className="min-w-0 pr-5 text-left">
            <DialogTitle>Manuals and documents</DialogTitle>
            <DialogDescription>
              Only shop admins and the assigned service crew can read these files.
              They stay with this shop when the tag is released.
              {manage && ' Use Private documents for titles, insurance and financing records.'}
            </DialogDescription>
          </DialogHeader>
          {isError ? <p role="alert" className="text-sm">Unable to load PDFs. <Button variant="link" onClick={refresh}>Retry</Button></p>
            : isPending ? <p role="status">Loading documents…</p>
            : data.length === 0 ? <p className="text-sm text-muted-foreground">No PDFs attached yet.</p>
            : <ul className="max-h-[40dvh] min-w-0 divide-y overflow-y-auto">
              {data.map(file => <FileRow key={file.path} file={file} manage={manage} refresh={refresh} />)}
            </ul>}
          {manage && <Upload org={org} equipment={equipment} refresh={refresh} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
