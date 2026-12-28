import { useEffect } from 'react';

// Use a form's actual dirtiness (including a reverted edit). Multiple open cards
// may own drafts. A closed card must never block a later organization change.
const drafts = new Set<symbol>();

// Listen above the settings frame so mobile navigation and portalled menus
// receive the same protection as the settings sidebar.
function confirmLink(event: MouseEvent) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || link.hasAttribute('download')) return;
  if (link.origin === window.location.origin && link.href !== window.location.href && !confirmSettingsNavigation()) {
    event.preventDefault();
    event.stopPropagation();
  }
}

export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const id = Symbol();
    drafts.add(id);
    if (drafts.size === 1) document.addEventListener('click', confirmLink, true);
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      drafts.delete(id);
      if (drafts.size === 0) document.removeEventListener('click', confirmLink, true);
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty]);
}

export const useSettingsDraft = useUnsavedChanges;

export function confirmSettingsNavigation() {
  return drafts.size === 0 || window.confirm('Discard unsaved changes and continue?');
}
