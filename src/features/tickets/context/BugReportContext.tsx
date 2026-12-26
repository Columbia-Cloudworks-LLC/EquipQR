import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useSimpleOrganizationSafe } from '@/hooks/useSimpleOrganization';
import SubmitTicketDialog from '../components/SubmitTicketDialog';
import { captureScreenshot } from '../utils/capture';
import { clearRecentErrors } from '../utils/consoleErrorBuffer';

interface BugReportContextValue {
  openBugReport: () => void;
}
const BugReportContext = createContext<BugReportContextValue | null>(null);

export const BugReportProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const scope = useAuth().user?.id + '/' + useSimpleOrganizationSafe()?.organizationId;
  const [draft, setDraft] = useState<{ scope: string; path: string; image: Promise<string | null> }>();
  const openBugReport = useCallback(() => {
    if (draft) return;
    const path = window.location.pathname;
    const image = captureScreenshot();
    setDraft({ scope, path, image });
  }, [draft, scope]);

  useEffect(() => {
    clearRecentErrors();
    setDraft(undefined);
  }, [scope]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        openBugReport();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openBugReport]);

  return (
    <BugReportContext.Provider value={{ openBugReport }}>
      {children}
      {draft?.scope === scope && (
        <SubmitTicketDialog
          open
          path={draft.path}
          image={draft.image}
          onOpenChange={(open) => {
            if (!open) setDraft(undefined);
          }}
        />
      )}
    </BugReportContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components -- hook is co-located with its provider by convention
export function useBugReport(): BugReportContextValue {
  const ctx = useContext(BugReportContext);
  if (!ctx) throw new Error('useBugReport must be used within a <BugReportProvider>');
  return ctx;
}
