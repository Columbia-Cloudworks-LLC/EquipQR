import { UNASSIGNED_TEAM_ID, type SelectedTeamId } from '@/contexts/selected-team-context';
import { logger } from '@/utils/logger';
import { supabase } from '@/integrations/supabase/client';

export class EquipmentTemplateService {
  /**
   * Assign a PM template to a single equipment record
   */
  static async assignTemplateToEquipment(equipmentId: string, templateId: string, organizationId: string, teamId: SelectedTeamId): Promise<void> {
    let update = supabase
      .from('equipment')
      .update({ default_pm_template_id: templateId })
      .eq('id', equipmentId)
      .eq('organization_id', organizationId);
    if (teamId === UNASSIGNED_TEAM_ID) update = update.is('team_id', null);
    else if (teamId) update = update.eq('team_id', teamId);
    const { error } = await update.select('id').single();

    if (error) {
      throw new Error(`Failed to assign template: ${error.message}`);
    }
  }

  /**
   * Bulk assign a PM template to multiple equipment records
   */
  static async bulkAssignTemplate(equipmentIds: string[], templateId: string, organizationId: string, teamId: SelectedTeamId): Promise<{ successCount: number; errorCount: number }> {
    let successCount = 0;
    let errorCount = 0;

    for (const equipmentId of equipmentIds) {
      try {
        await this.assignTemplateToEquipment(equipmentId, templateId, organizationId, teamId);
        successCount++;
      } catch (error) {
        logger.error(`Failed to assign template to equipment ${equipmentId}:`, error);
        errorCount++;
      }
    }

    return { successCount, errorCount };
  }

}