import { defaultForkliftChecklist } from './preventativeMaintenanceService';
import { pmChecklistTemplatesService, type PMTemplate } from './pmChecklistTemplatesService';

/** Only an order with no selected template can use the default checklist. */
export async function initialChecklist(organizationId: string, templateId?: string, cached?: PMTemplate) {
  if (!templateId) {
    return { checklistData: defaultForkliftChecklist, notes: 'PM checklist initialized with default forklift maintenance items.' };
  }
  const template = cached ?? await pmChecklistTemplatesService.getTemplate(templateId);
  if (!template || template.id !== templateId ||
    (template.organization_id !== null && template.organization_id !== organizationId) ||
    !Array.isArray(template.template_data) || !template.template_data.length ||
    template.template_data.some(item => !item?.id || !item.title)) {
    throw new Error('Selected maintenance checklist is unavailable');
  }
  return {
    checklistData: template.template_data.map(item => ({ ...item, condition: null, notes: '' })),
    notes: template.description || `PM checklist initialized from template: ${template.name}`,
  };
}
