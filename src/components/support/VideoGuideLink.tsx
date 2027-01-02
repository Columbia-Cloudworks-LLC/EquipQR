import { CirclePlay, ExternalLink } from 'lucide-react';

interface VideoGuideLinkProps {
  article: string;
  children: string;
  className?: string;
}

// Keep the form or invitation in place while the user watches the guide.
// Never pass a private link, form token, query string or referrer to Support.
export function VideoGuideLink({ article, children, className = '' }: VideoGuideLinkProps) {
  return (
    <a
      href={'/support?guide=' + encodeURIComponent(article)}
      className={'inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary underline underline-offset-4 print:hidden ' + className}
      target="_blank"
      rel="noopener noreferrer"
    >
      <CirclePlay className="size-4 shrink-0" aria-hidden />
      {children}
      <ExternalLink className="size-3 shrink-0" aria-hidden />
      <span className="sr-only"> (video opens in a new tab)</span>
    </a>
  );
}
