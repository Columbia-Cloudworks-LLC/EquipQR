import { ChevronDown, CirclePlay, ExternalLink } from 'lucide-react';
import { Link, matchRoutes, useLocation } from 'react-router-dom';
import { dashboardGuides, guideForSection } from './pageGuides';

const routes = Object.keys(dashboardGuides).map(path => ({ path }));

// Leave drafts in place on pages with inline editing. On list pages the
// normal browser Back action takes the user back to the list and filters.
const lists = new Set([
  '/', '/equipment', '/work-orders', '/teams', '/fleet-map', '/pm-templates',
  '/notifications', '/reports', '/inventory', '/part-lookup', '/alternate-groups', '/support',
]);

export function PageGuidance() {
  const { pathname, hash, search } = useLocation();
  const path = matchRoutes(routes, pathname, '/dashboard')?.[0]?.route.path;
  if (!path) return null;

  const guide = guideForSection(path, hash, search);
  const keepOpen = !lists.has(path);
  return (
    <details
      key={pathname + hash + (path === '/support' ? search : '')}
      className="group/guides shrink-0 border-b bg-muted/30 text-sm print:hidden"
    >
      <summary className="mx-auto flex min-h-11 max-w-7xl cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-4 lg:px-6 xl:px-8 [&::-webkit-details-marker]:hidden">
        <span className="text-pretty leading-5 text-muted-foreground">{guide.summary}</span>
        <span className="flex shrink-0 items-center gap-1.5 font-medium text-primary">
          <CirclePlay className="size-4" aria-hidden />
          Videos
          <ChevronDown className="size-4 group-open/guides:rotate-180" aria-hidden />
        </span>
      </summary>
      <nav
        aria-label="Video guides for this page"
        className="mx-auto grid max-w-7xl px-2 pb-2 sm:grid-cols-2 sm:px-3 lg:grid-cols-3 lg:px-5 xl:px-7"
      >
        {guide.tasks.map(([article, title]) => (
          <Link
            key={article}
            to={'/dashboard/support?guide=' + encodeURIComponent(article)}
            target={keepOpen ? '_blank' : undefined}
            rel="noopener noreferrer"
            className="flex min-h-11 items-center gap-2 rounded-md px-2 py-1 underline-offset-4 hover:bg-muted hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            <CirclePlay className="size-4 shrink-0 text-primary" aria-hidden />
            {title}
            {keepOpen && (
              <>
                <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                <span className="sr-only"> (opens in a new tab)</span>
              </>
            )}
          </Link>
        ))}
      </nav>
    </details>
  );
}
