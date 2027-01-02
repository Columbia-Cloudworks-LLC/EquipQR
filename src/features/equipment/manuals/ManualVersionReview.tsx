import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Preview } from '@/features/private-evidence/Preview';
import type { Document } from './libraryModel';
import { downloadPdf, readPdf } from './manualFiles';

type Props = {
  latest: Document['versions'][number];
  name: string;
  onReviewed: () => void;
};

// The editor keys this panel by PDF. A late read or render for a previous
// version must never unlock confirmation for the next one.
export function ManualVersionReview({latest,name,onReviewed}:Props) {
  const [file,setFile] = useState<Blob>();
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState('');
  const [ready,setReady] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  // Move focus only after the admin asks to review. The sticky warning can
  // otherwise expand below the visible part of a long mobile editor.
  useEffect(()=>{
    if (file) {
      panel.current?.focus({preventScroll:true});
      panel.current?.scrollIntoView?.({block:'center'});
    }
  },[file]);
  const markReady = useCallback(()=>setReady(true),[]);
  async function review() {
    setLoading(true);
    setError('');
    try {
      const pdf = await readPdf(latest.path);
      setFile(pdf.type==='application/pdf' ? pdf : pdf.slice(0,pdf.size,'application/pdf'));
    } catch { setError('Could not open the new PDF. Check your connection and try again.'); }
    finally { setLoading(false); }
  }

  return <div ref={panel} tabIndex={-1} role="region" aria-label={'Review manual v'+latest.version}
    className={file ? '' : 'sticky bottom-0 z-10 rounded-lg bg-background'}>
    <div className="space-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3">
      <div role="alert">
        <strong className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
          <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />A new version was published
        </strong>
        <p>Review v{latest.version} before saving. Your equipment selections are still here.</p>
      </div>
      {file ? <>
        <Preview file={file} ready={markReady} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={!ready} onClick={onReviewed}>I reviewed v{latest.version}</Button>
          <Button size="sm" variant="outline" onClick={()=>void downloadPdf({name,path:latest.path},file)
            .then(markReady).catch(()=>setError('Unable to download this PDF.'))}>Download PDF</Button>
        </div>
      </> : <Button size="sm" disabled={loading} onClick={()=>void review()}>
        {loading ? 'Opening PDF…' : 'Review new version'}
      </Button>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>
  </div>;
}
