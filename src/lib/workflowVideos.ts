import catalog from '../../docs/.vitepress/theme/walkthroughs.json';

// Videos load on demand from the app origin, even when the separate docs
// deployment requires sign-in. Keep media out of the SPA and offline cache.
export const workflowVideos = Object.entries(catalog).map(([id, guide]) => ({
  ...guide,
  id,
  src: '/tutorial-media/' + id + '.mp4',
}));

export function findWorkflowVideo(article: string | null, preferred: string, selected: string | null) {
  const matches = workflowVideos.filter(guide => guide.article === article);
  return matches.find(guide => guide.id === selected)
    ?? matches.find(guide => guide.device === 'All devices')
    ?? matches.find(guide => guide.device === preferred)
    ?? matches[0];
}
