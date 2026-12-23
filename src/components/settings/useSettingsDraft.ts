import { useEffect } from 'react';

// Use a form's actual dirtiness (including a reverted edit). Multiple open cards
// may own drafts. A closed card must never block a later organization change.
const drafts = new Set<symbol>();

export function useSettingsDraft(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const id = Symbol();
    drafts.add(id);
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      drafts.delete(id);
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty]);
}

export function confirmSettingsNavigation() {
  return drafts.size === 0 || window.confirm('Discard unsaved changes and continue?');
}
