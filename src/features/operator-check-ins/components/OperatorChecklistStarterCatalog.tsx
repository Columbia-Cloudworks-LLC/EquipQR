import { useCallback, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, ClipboardList, Gauge, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useWhenPreferenceStorageAllowed } from '@/contexts/CookieConsentContext';
import { OPERATOR_CHECKLIST_STARTER_TEMPLATES } from '@/features/operator-check-ins/data/operatorChecklistStarterTemplates';
import {
  getStarterCatalogExpandedPreference,
  setStarterCatalogExpandedPreference,
} from '@/features/operator-check-ins/utils/operatorChecklistCatalogPreferences';

const STARTER_ICON_MAP: Record<string, ReactNode> = {
  Gauge: <Gauge className="h-5 w-5" aria-hidden />,
  Truck: <Truck className="h-5 w-5" aria-hidden />,
};

function resolveStarterIcon(iconKey: string): ReactNode {
  return STARTER_ICON_MAP[iconKey] ?? <ClipboardList className="h-5 w-5" aria-hidden />;
}

function resolveInitialExpanded(organizationId: string, hasExistingTemplates: boolean): boolean {
  const stored = getStarterCatalogExpandedPreference(organizationId);
  if (stored !== null) return stored;
  return !hasExistingTemplates;
}

interface OperatorChecklistStarterCatalogProps {
  organizationId: string;
  hasExistingTemplates: boolean;
  cloningStarterId: string | null;
  isCloning: boolean;
  onClone: (starterId: string) => void;
}

export function OperatorChecklistStarterCatalog({
  organizationId,
  hasExistingTemplates,
  cloningStarterId,
  isCloning,
  onClone,
}: OperatorChecklistStarterCatalogProps) {
  const [expanded, setExpanded] = useState(() =>
    resolveInitialExpanded(organizationId, hasExistingTemplates),
  );
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;

  const rehydrateOrFlushExpanded = useCallback(() => {
    const stored = getStarterCatalogExpandedPreference(organizationId);
    if (stored !== null) {
      setExpanded(stored);
      return;
    }
    setStarterCatalogExpandedPreference(organizationId, expandedRef.current);
  }, [organizationId]);
  useWhenPreferenceStorageAllowed(rehydrateOrFlushExpanded);

  function handleOpenChange(nextExpanded: boolean) {
    setExpanded(nextExpanded);
    setStarterCatalogExpandedPreference(organizationId, nextExpanded);
  }

  const starterCount = OPERATOR_CHECKLIST_STARTER_TEMPLATES.length;

  return (
    <Card>
      <Collapsible open={expanded} onOpenChange={handleOpenChange}>
        <CardHeader className="pb-3">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full items-start justify-between gap-3 rounded-md text-left transition-colors hover:bg-muted/50 -mx-2 px-2 py-1"
              aria-expanded={expanded}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">Starter Template Catalog</CardTitle>
                  <span className="text-sm text-muted-foreground">{starterCount} available</span>
                </div>
                <CardDescription>
                  Clone a checklist to customize the fields and inspection items.
                </CardDescription>
              </div>
              {expanded ? (
                <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              ) : (
                <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              )}
            </button>
          </CollapsibleTrigger>
        </CardHeader>

        <CollapsibleContent>
          <CardContent className="pt-0">
            <ul className="divide-y">
              {OPERATOR_CHECKLIST_STARTER_TEMPLATES.map((starter) => (
                <li key={starter.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
                  <span className="hidden text-muted-foreground sm:block" aria-hidden>
                    {resolveStarterIcon(starter.icon)}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3 className="font-semibold">{starter.name}</h3>
                    <p className="text-sm">{starter.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {starter.templateData.dataFields.length} data field{starter.templateData.dataFields.length === 1 ? '' : 's'},{' '}
                      {starter.templateData.checklistItems.length} checklist item{starter.templateData.checklistItems.length === 1 ? '' : 's'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full sm:w-auto"
                    disabled={isCloning}
                    onClick={() => onClone(starter.id)}
                  >
                    {cloningStarterId === starter.id ? 'Cloning…' : 'Clone template'}
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
