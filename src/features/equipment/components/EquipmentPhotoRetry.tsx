import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { uploadEquipmentNoteImage } from '@/features/equipment/services/equipmentNotesService';

export type PendingEquipmentPhotos = { noteId: string; files: File[] };

interface Props {
  equipmentId: string;
  organizationId: string;
  pending: PendingEquipmentPhotos;
  onChange: (value: PendingEquipmentPhotos | null) => void;
  refresh: () => void;
}

export function EquipmentPhotoRetry({ equipmentId, organizationId, pending, onChange, refresh }: Props) {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    const failed: File[] = [];
    for (const file of pending.files) {
      try {
        await uploadEquipmentNoteImage(equipmentId, pending.noteId, file, organizationId);
      } catch {
        failed.push(file);
      }
    }
    setBusy(false);
    onChange(failed.length ? { noteId: pending.noteId, files: failed } : null);
    refresh();
  };

  return (
    <div role="alert" className="space-y-2 rounded-lg border border-destructive p-3 text-sm">
      <p className="font-medium">Note saved. Some photos still need to upload.</p>
      <p className="wrap-anywhere">{pending.files.map(file => file.name).join(', ')}</p>
      <p>Stay on this tab to retry. Leaving it clears the unsent files from this page.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void retry()}>{busy ? 'Uploading…' : 'Retry photos'}</Button>
        <Button disabled={busy} variant="outline" onClick={() => onChange(null)}>Discard unsent photos</Button>
      </div>
    </div>
  );
}
