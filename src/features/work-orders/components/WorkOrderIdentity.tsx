import { formatStatus } from '../utils/workOrderHelpers';

export interface WorkOrderIdentityProps {
  title?: string;
  equipmentName?: string | null;
  status?: string;
}

export function WorkOrderIdentity({ title, equipmentName, status }: WorkOrderIdentityProps) {
  if (!title) return null;
  return (
    <span className="block break-words text-sm text-foreground">
      <strong className="block">{title}</strong>
      <span className="font-normal text-muted-foreground">
        {[equipmentName || 'No equipment', status && formatStatus(status)].filter(Boolean).join(' · ')}
      </span>
    </span>
  );
}
