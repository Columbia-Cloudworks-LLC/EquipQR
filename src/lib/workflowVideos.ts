import catalog from '../../docs/.vitepress/theme/walkthroughs.json';

// Vite emits hashed, same-origin URLs. Only the selected video is requested.
// Public help must work without a second sign-in to the docs deployment.
const media = import.meta.glob<string>('../../docs/public/walkthroughs/*/walkthrough.mp4', {
  eager: true, query: '?url', import: 'default',
});

export const workflowVideos = Object.entries(catalog).map(([id, guide]) => ({
  ...guide,
  id,
  src: media['../../docs/public/walkthroughs/' + id + '/walkthrough.mp4'],
}));

export function findWorkflowVideo(article: string | null, preferred: string, selected: string | null) {
  const matches = workflowVideos.filter(guide => guide.article === article);
  return matches.find(guide => guide.id === selected)
    ?? matches.find(guide => guide.device === preferred)
    ?? matches[0];
}
