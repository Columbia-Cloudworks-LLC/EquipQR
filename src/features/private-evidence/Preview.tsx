import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { originalBlob } from './api';
import type { Version } from './model';

export function Preview({ file, ready }: { file: Blob; ready?: () => void }) {
  const [image,setImage] = useState('');
  const [page,setPage] = useState(1);
  const [count,setCount] = useState(0);
  const [error,setError] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stale = false;
    if (file.type !== 'application/pdf') {
      const url = URL.createObjectURL(file);
      setImage(url);
      return () => URL.revokeObjectURL(url);
    }
    const canvas = document.createElement('canvas');
    void import('./readDocument').then(module => module.renderPage(file,page,canvas)).then(total => {
      const shown = ref.current;
      if (stale || !shown) return;
      shown.width = canvas.width;
      shown.height = canvas.height;
      shown.getContext('2d')?.drawImage(canvas,0,0);
      setCount(total);
      ready?.();
    }).catch(() => { if (!stale) setError(true); });
    return () => { stale = true; };
  },[file,page,ready]);
  if (error) return <p role="alert">Preview unavailable. Check the downloaded original before verifying.</p>;
  return <div className="space-y-2" data-clarity-mask="true">
    <div className="max-h-[42dvh] overflow-auto rounded-lg border bg-muted">
      {file.type === 'application/pdf' ? <>
        {!count && <span role="status">Opening PDF…</span>}
        <canvas className="mx-auto w-full" ref={ref} aria-label={'Page ' + page} />
      </> : image && <img className="mx-auto max-h-[40dvh] object-contain" src={image} alt="Original document"
        onLoad={ready} onError={() => setError(true)} />}
    </div>
    {count > 1 && <div className="flex items-center justify-center gap-3">
      <Button size="sm" variant="outline" type="button" disabled={page <= 1} onClick={() => setPage(page-1)}>Previous</Button>
      {page} / {count}
      <Button size="sm" variant="outline" type="button" disabled={page >= count} onClick={() => setPage(page+1)}>Next</Button>
    </div>}
  </div>;
}
export function VersionPreview({ org, id, version }: { org: string; id: string; version: Version }) {
  const [file,setFile] = useState<Blob>();
  const [state,setState] = useState('Preview');
  if (file) return <><Preview file={file} /><Button size="sm" variant="ghost" type="button" onClick={() => {
    setFile(undefined); setState('Preview');
  }}>Close preview</Button></>;
  return <Button size="sm" type="button" variant="outline" disabled={state === 'Loading…'} onClick={async () => {
    setState('Loading…');
    try { setFile(await originalBlob(org,id,version)); }
    catch { setState('Retry preview'); }
  }}>{state}</Button>;
}
