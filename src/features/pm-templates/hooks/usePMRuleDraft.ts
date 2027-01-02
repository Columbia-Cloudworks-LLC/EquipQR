import { useMemo, useState } from 'react';
import type { PMTemplateCompatibilityRuleFormData } from '@/features/pm-templates/types/pmTemplateCompatibility';

// A background refresh must not replace changes while a user is editing.
export function usePMRuleDraft(savedRules?: PMTemplateCompatibilityRuleFormData[]) {
  const [draft, setDraft] = useState<PMTemplateCompatibilityRuleFormData[] | null>(null);
  const editedRules = useMemo(() =>
    draft ?? (savedRules ?? []).map(({ manufacturer, model }) => ({ manufacturer, model })),
    [draft, savedRules],
  );
  return { draft, setDraft, editedRules };
}
