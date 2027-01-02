import { toast } from 'sonner';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useQuery, useMutation, useQueryClient, useIsMutating } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useWhenPreferenceStorageAllowed } from '@/contexts/CookieConsentContext';
import { useAuth } from '@/hooks/useAuth';
import { logger } from '@/utils/logger';
import { dashboardPreferences } from '@/lib/queryKeys';
import { generateDefaultLayout, WIDGET_REGISTRY } from '@/features/dashboard/registry/widgetRegistry';
import {
  getPreferenceLocalStorage,
  setPreferenceLocalStorage,
} from '@/lib/cookieConsent';

/** localStorage key scoped to user + organization */
function storageKey(userId: string, orgId: string): string {
  return `equipqr_dashboard_layout_${userId}_${orgId}`;
}

interface StoredPreferences {
  activeWidgets: string[];
  updatedAt: string;
  pending?: boolean;
}

/** Safely read preferences from localStorage.
 *  Handles both the new slim format and the legacy format that included a `layouts` key.
 */
function readFromLocalStorage(userId: string, orgId: string): StoredPreferences | null {
  try {
    const raw = getPreferenceLocalStorage(storageKey(userId, orgId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    // Accept both new and legacy shapes — only activeWidgets is required.
    if (parsed && Array.isArray(parsed.activeWidgets) && typeof parsed.updatedAt === 'string') {
      if (!Number.isFinite(Date.parse(parsed.updatedAt))) return null;
      const valid = parsed.activeWidgets.filter((id): id is string => typeof id === 'string' && WIDGET_REGISTRY.has(id));
      if (!valid.length && parsed.activeWidgets.length) return null;
      return { activeWidgets: [...new Set(valid)], updatedAt: parsed.updatedAt, pending: parsed.pending === true };
    }
    return null;
  } catch {
    try { localStorage.removeItem(storageKey(userId, orgId)); } catch { /* noop */ }
    return null;
  }
}

/** Write preferences to localStorage */
function writeToLocalStorage(userId: string, orgId: string, prefs: StoredPreferences): void {
  try {
    setPreferenceLocalStorage(storageKey(userId, orgId), JSON.stringify(prefs));
  } catch {
    logger.error('Failed to write dashboard preferences to localStorage');
  }
}

interface UseDashboardLayoutResult {
  activeWidgets: string[];
  isLoading: boolean;
  syncPending: boolean;
  syncError: boolean;
  retrySync: () => void;
  retrySave?: () => void;
  updateWidgetOrder: (newOrder: string[]) => void;
  addWidget: (widgetId: string) => void;
  removeWidget: (widgetId: string) => void;
  resetToDefault: () => void;
}

/**
 * Hook managing dashboard widget list with two-tier persistence:
 * 1. localStorage for instant load (keyed to user+org)
 * 2. Supabase for cross-device durability, serialized per user and organization
 *
 * Layout is now purely an ordered list of widget IDs — no per-breakpoint
 * position/size data. CSS grid column spans are derived from the widget
 * registry's `columnSpan` at render time.
 */
export function useDashboardLayout(organizationId: string | undefined): UseDashboardLayoutResult {
  const { user } = useAuth();
  const userId = user?.id;
  const queryClient = useQueryClient();

  const [activeWidgets, setActiveWidgets] = useState<string[]>([]);
  const [initialized, setInitialized] = useState(false);
  const activeWidgetsRef = useRef(activeWidgets);
  activeWidgetsRef.current = activeWidgets;
  const lastEdit = useRef(0);
  const pendingEdit = useRef<string | null>(null);
  const [restoredPending, setRestoredPending] = useState(false);
  const preferenceKey = dashboardPreferences.byUserOrg(userId ?? '', organizationId ?? '');
  const saving = useIsMutating({ mutationKey: preferenceKey }) > 0;

  // Initialize from localStorage or defaults when org/user changes
  useEffect(() => {
    if (!userId || !organizationId) return;

    lastEdit.current = 0;
    pendingEdit.current = null;
    const stored = readFromLocalStorage(userId, organizationId);
    setRestoredPending(stored?.pending === true);
    if (stored) {
      setActiveWidgets(stored.activeWidgets);
    } else {
      const defaults = generateDefaultLayout();
      setActiveWidgets(defaults.activeWidgets);
    }
    setInitialized(true);
  }, [userId, organizationId]);

  const rehydrateOrFlushLocalLayout = useCallback(() => {
    if (!userId || !organizationId || !initialized) return;
    const stored = readFromLocalStorage(userId, organizationId);
    setRestoredPending(stored?.pending === true);
    if (stored) {
      setActiveWidgets(stored.activeWidgets);
      return;
    }
    // Defaults are not edits. Never timestamp them ahead of a saved layout.
    if (!lastEdit.current) return;
    writeToLocalStorage(userId, organizationId, {
      activeWidgets: activeWidgetsRef.current,
      updatedAt: new Date(lastEdit.current).toISOString(),
    });
  }, [userId, organizationId, initialized]);
  useWhenPreferenceStorageAllowed(rehydrateOrFlushLocalLayout);

  // Background fetch from Supabase to sync across devices
  const { data: supabasePrefs, isPending, isError, refetch } = useQuery({
    queryKey: preferenceKey,
    queryFn: async () => {
      if (!userId || !organizationId) return null;
      const { data, error } = await supabase
        .from('user_dashboard_preferences')
        .select('active_widgets, updated_at')
        .eq('user_id', userId)
        .eq('organization_id', organizationId)
        .maybeSingle();

      if (error) {
        logger.error('Failed to fetch dashboard preferences from Supabase', error);
        throw error;
      }
      return data;
    },
    enabled: !!userId && !!organizationId,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });

  // A write can outlive this page. Check its marker as soon as the shared
  // mutation completes, before rendering any retry alert. A first insert
  // can keep the exact local timestamp, so timestamp comparison cannot tell.
  const unsavedAfterRemount = useMemo(() => {
    if (!restoredPending || saving || !userId || !organizationId) return false;
    return readFromLocalStorage(userId, organizationId)?.pending === true;
  }, [restoredPending, saving, userId, organizationId]);

  // Merge: if Supabase version is newer, overwrite local
  useEffect(() => {
    if (!supabasePrefs || !userId || !organizationId || !initialized) return;

    const localPrefs = readFromLocalStorage(userId, organizationId);
    // Server timestamps reflect arrival order. A refetch from an earlier save
    // must never replace an in-flight or failed edit, even without storage.
    if (pendingEdit.current || localPrefs?.pending) return;
    const supaUpdatedAt = new Date(supabasePrefs.updated_at).getTime();
    const localUpdatedAt = localPrefs ? new Date(localPrefs.updatedAt).getTime() : 0;

    if (supaUpdatedAt > Math.max(localUpdatedAt, lastEdit.current) && Array.isArray(supabasePrefs.active_widgets)) {
      const supaWidgets = supabasePrefs.active_widgets;
      const validWidgets = [...new Set(supaWidgets.filter((id): id is string => typeof id === 'string' && WIDGET_REGISTRY.has(id)))];

      if (validWidgets.length > 0 || supaWidgets.length === 0) {
        setRestoredPending(false);
        setActiveWidgets(validWidgets);
        writeToLocalStorage(userId, organizationId, {
          activeWidgets: validWidgets,
          updatedAt: supabasePrefs.updated_at,
        });
      }
    }
  }, [supabasePrefs, userId, organizationId, initialized]);

  // Supabase upsert mutation
  const { mutate: saveLayout, isError: saveError, variables: lastSave } = useMutation({
    mutationKey: preferenceKey,
    scope: { id: `dashboard-layout-${userId}-${organizationId}` },
    mutationFn: async (prefs: {
      activeWidgets: string[];
      targetUserId: string;
      targetOrgId: string;
      updatedAt: string;
    }) => {
      const { error } = await supabase
        .from('user_dashboard_preferences')
        .upsert(
          {
            user_id: prefs.targetUserId,
            organization_id: prefs.targetOrgId,
            active_widgets: prefs.activeWidgets,
            updated_at: prefs.updatedAt,
          },
          { onConflict: 'user_id,organization_id' }
        );

      if (error) {
        logger.error('Failed to save dashboard preferences to Supabase', error);
        throw error;
      }

      return { targetUserId: prefs.targetUserId, targetOrgId: prefs.targetOrgId };
    },
    onError: () => toast.error('Dashboard layout could not be saved to your account. Try again.'),
    onSuccess: (result, saved) => {
      if (result) {
        const local = readFromLocalStorage(result.targetUserId, result.targetOrgId);
        // A later save may already be waiting behind this one.
        if (local?.pending && local.updatedAt !== saved.updatedAt) return;
        if (pendingEdit.current === saved.updatedAt) pendingEdit.current = null;
        if (local?.updatedAt === saved.updatedAt && local.pending) {
          writeToLocalStorage(result.targetUserId, result.targetOrgId, { ...local, pending: false });
        }
        queryClient.invalidateQueries({
          queryKey: dashboardPreferences.byUserOrg(result.targetUserId, result.targetOrgId),
        });
      }
    },
  });

  // Queue the write when the user saves so navigation cannot cancel it.
  const persist = useCallback(
    (widgets: string[]) => {
      if (!userId || !organizationId) return;
      setRestoredPending(false);
      lastEdit.current = Math.max(Date.now(), lastEdit.current + 1);
      const updatedAt = new Date(lastEdit.current).toISOString();
      pendingEdit.current = updatedAt;
      writeToLocalStorage(userId, organizationId, { activeWidgets: widgets, updatedAt, pending: true });
      saveLayout({ activeWidgets: widgets, targetUserId: userId, targetOrgId: organizationId, updatedAt });
    },
    [userId, organizationId, saveLayout]
  );

  const updateWidgetOrder = useCallback(
    (newOrder: string[]) => {
      setActiveWidgets(newOrder);
      persist(newOrder);
    },
    [persist]
  );

  const addWidget = useCallback(
    (widgetId: string) => {
      if (activeWidgets.includes(widgetId) || !WIDGET_REGISTRY.has(widgetId)) return;
      const newWidgets = [...activeWidgets, widgetId];
      setActiveWidgets(newWidgets);
      persist(newWidgets);
    },
    [activeWidgets, persist]
  );

  const removeWidget = useCallback(
    (widgetId: string) => {
      const newWidgets = activeWidgets.filter((id) => id !== widgetId);
      setActiveWidgets(newWidgets);
      persist(newWidgets);
    },
    [activeWidgets, persist]
  );

  const resetToDefault = useCallback(() => {
    const defaults = generateDefaultLayout();
    setActiveWidgets(defaults.activeWidgets);
    persist(defaults.activeWidgets);
  }, [persist]);

  return {
    activeWidgets,
    isLoading: !initialized,
    syncPending: isPending,
    syncError: isError,
    retrySync: refetch,
    retrySave: !isPending && !isError && !saving && (unsavedAfterRemount ||
      (saveError && lastSave?.targetUserId === userId && lastSave?.targetOrgId === organizationId))
      ? () => persist(activeWidgetsRef.current)
      : undefined,
    updateWidgetOrder,
    addWidget,
    removeWidget,
    resetToDefault,
  };
}
