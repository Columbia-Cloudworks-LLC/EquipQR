import { useRef, useState } from 'react';
import { FolderOpen, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fileTypes } from './api';
import { chooseFiles, loadPicker, pickerConfigured } from './googlePicker';
import type { Selection } from './intake';
import { validateFile } from './sources';

export function FileChoice({ multiple, reference, accept, onChoose, onPicker }: {
  multiple?: boolean; reference?: boolean; accept?: string; onChoose: (items: Selection[]) => void;
  onPicker?: (open: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error,setError] = useState('');
  const [state,setState] = useState<'initial'|'loading'|'ready'|'choosing'>('initial');
  function receive(items: Selection[]) {
    setError('');
    if (!items.length) return;
    if (items.length > 25) throw new Error('Choose up to 25 files at a time.');
    for (const item of items) if (item.file) validateFile(item.file,!!accept);
    onChoose(items);
  }
  async function pick() {
    setError('');
    try {
      if (state === 'initial') {
        setState('loading');
        await loadPicker();
        setState('ready');
        return;
      }
      setState('choosing');
      onPicker?.(true);
      receive(await chooseFiles(!!reference,!!multiple));
      setState('ready');
    } catch (e) {
      setState('initial');
      setError(e instanceof Error ? e.message : 'Could not open Google Drive.');
    } finally { onPicker?.(false); }
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {!reference && <>
        <input hidden ref={input} type="file" aria-label="Choose private files" multiple={multiple} accept={accept ?? fileTypes}
          onChange={e => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = '';
            try { receive(files.map(file => ({ file, name: file.name }))); }
            catch (reason) { setError(reason instanceof Error ? reason.message : 'Check the selected files.'); }
          }} />
        <Button variant="outline" type="button" onClick={() => input.current?.click()}><Upload />Upload from device</Button>
      </>}
      {pickerConfigured && <Button type="button" variant="outline" disabled={state === 'loading' || state === 'choosing'} onClick={() => void pick()}>
        <FolderOpen />{state === 'loading' ? 'Loading…' : state === 'ready' ? 'Choose from Google Drive' : 'Google Drive'}
      </Button>}
    </div>
    {!pickerConfigured && multiple && !reference && <p className="text-xs text-muted-foreground">Google Picker isn’t configured here. You can paste file links under Keep in Google Drive or use the Drive inbox.</p>}
    {!reference && <p className="text-xs text-muted-foreground">{accept ? 'JPEG or PNG' : 'PDF, JPEG or PNG'} up to 10 MB each.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
