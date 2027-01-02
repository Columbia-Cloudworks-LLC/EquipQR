import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BookOpen, CirclePlay, Search } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SUPPORT_DOCS_URL } from '@/lib/documentationUrl';
import { workflowVideos, findWorkflowVideo } from '@/lib/workflowVideos';

export default function WorkflowVideos() {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [failedClip, setFailedClip] = useState<string>();
  const mobile = useIsMobile();
  const article = params.get('guide');
  const current = findWorkflowVideo(article, mobile ? 'Mobile' : 'Desktop', params.get('clip'));
  const choices = current ? workflowVideos.filter(g => g.article === current.article) : [];
  const terms = query.trim().toLowerCase().split(/\s+/);
  const results = workflowVideos.filter(g => {
    const text = [g.title, g.device, g.article.replace(/[-/]/g, ' '), ...g.steps].join(' ').toLowerCase();
    return terms.every(term => text.includes(term));
  });

  function choose(guide?: typeof current) {
    const next = new URLSearchParams(params);
    if (guide) {
      next.set('guide', guide.article);
      next.set('clip', guide.id);
    } else {
      next.delete('guide');
      next.delete('clip');
    }
    setParams(next);
  }

  return (
    <section aria-labelledby="tutorial-heading" className="min-w-0 space-y-4 rounded-lg border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="tutorial-heading" className="flex items-center gap-2 text-xl font-semibold">
          <CirclePlay aria-hidden className="size-5 text-primary" /> Video tutorials
        </h2>
        {current && <Button variant="outline" size="sm" onClick={() => choose()}>All tutorials</Button>}
      </div>
      {current ? (
        <div className="space-y-3">
          <h3 className="text-lg font-semibold">{current.title}</h3>
          {choices.length > 1 && (
            <div role="group" aria-label="Related videos" className="flex flex-wrap gap-2">
              {choices.map(g => (
                <Button key={g.id} size="sm" className="h-auto min-h-10 whitespace-normal"
                  aria-pressed={g.id === current.id} variant={g.id === current.id ? 'default' : 'outline'}
                  onClick={() => choose(g)}>
                  {choices.some(item => item.title !== g.title) ? g.title + ' · ' + g.device : g.device}
                </Button>
              ))}
            </div>
          )}
          <p className="text-sm text-muted-foreground">{current.device} · {current.seconds} seconds · Captions on screen</p>
          <video key={current.id} controls muted playsInline onError={() => setFailedClip(current.id)}
            onLoadedData={() => setFailedClip(undefined)} preload="metadata" aria-label={current.title}
            src={current.src} className="max-h-[62vh] w-full rounded-md bg-black" />
          {failedClip === current.id && (
            <p role="alert">The video could not load. Follow the steps below or try again when connected.</p>
          )}
          <h4 className="font-medium">Follow the steps</h4>
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
            {current.steps.map((step, i) => <li key={i}>{step}</li>)}
          </ol>
          <a className="inline-flex items-center gap-2 text-sm font-medium text-primary underline"
            href={SUPPORT_DOCS_URL + '/how-to/' + current.article} target="_blank" rel="noopener noreferrer">
            <BookOpen className="size-4" aria-hidden /> Read the full guide
          </a>
        </div>
      ) : (
        <>
          {article && <p role="status">This link has no matching video. Search for a related task below.</p>}
          <div className="relative">
            <Search aria-hidden className="absolute left-3 top-3 size-4 text-muted-foreground" />
            <Input type="search" aria-label="Search video tutorials" placeholder="Search tasks like request PM, parts or job status"
              value={query} className="pl-9" onChange={event => setQuery(event.target.value)} />
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            {results.length ? results.length + (results.length === 1 ? ' video' : ' videos') : 'No videos found. Try equipment, team or work order.'}
          </p>
          <ul className="grid max-h-[50vh] gap-2 overflow-y-auto overscroll-contain p-1 md:grid-cols-2">
            {results.map(g => (
              <li key={g.id}>
                <button type="button" onClick={() => choose(g)}
                  className="flex h-full w-full items-center gap-3 rounded-md border p-3 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                  <CirclePlay className="size-5 shrink-0 text-primary" aria-hidden />
                  <span className="text-sm font-medium">{g.title}
                    <span className="block text-xs font-normal text-muted-foreground">{g.device} · {g.seconds} sec</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
